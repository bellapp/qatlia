const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// Linking a site account and a WhatsApp number (spec 2026-12-19-whatsapp-
// connexion §3): the signed-in account makes a one-time code, the number
// sends « ربط CODE », the bot shows which account (masked) and asks ✅ / ❌;
// only the ✅ of that number links, or merges its bot account (migration 033).

const {
  LINK_CODE_TTL_MS,
  LINK_ALPHABET,
  newLinkCode,
  createLinkCode,
  parseLinkRequest,
  maskEmail,
  askLinkConfirmation,
  answerLinkConfirmation,
} = loadTsModule('src/lib/whatsapp/link-account.ts');
const { LINK_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');

const WA = '212676181530';
const NOW = new Date('2026-12-19T20:00:00Z');
const has = (call, op, ...args) => call.ops.some(([o, a]) => o === op && args.every((arg, i) => JSON.stringify(a[i]) === JSON.stringify(arg)));

function setup({ codeRow = { code: 'ABC234', user_id: 'g1', wa_id: null, expires_at: new Date(NOW.getTime() + 60_000).toISOString(), used_at: null }, numberAccount = null, projects = [], rpc = { ok: true, result: 'linked' } } = {}) {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_link_codes = (call) => (has(call, 'select') ? (codeRow ? [codeRow] : []) : null);
  fake.state.tables.whatsapp_accounts = numberAccount ? [{ user_id: numberAccount }] : [];
  fake.state.tables.projects = projects;
  fake.state.authUser = { id: 'g1', email: 'bellout@gmail.com' };
  fake.state.rpcResult = (name) => (name === 'whatsapp_link_number' ? { data: rpc, error: null } : { data: null, error: null });
  const sent = [];
  const choices = [];
  const io = {
    deliver: async (text, kind) => {
      sent.push({ text, kind });
      return true;
    },
    deliverChoice: async (text, buttons) => {
      choices.push({ text, buttons });
      return true;
    },
  };
  return { fake, sent, choices, io };
}

test('codes: 6 characters easy to read, never 0 O 1 I L', () => {
  assert.equal(LINK_ALPHABET, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789');
  for (let i = 0; i < 200; i += 1) assert.match(newLinkCode(), /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
  assert.equal(newLinkCode(() => 0), 'AAAAAA');
  assert.equal(LINK_CODE_TTL_MS, 15 * 60 * 1000);
});

test('a code of the signed-in account, valid 15 minutes', async () => {
  const fake = createFakeSupabase();
  const code = await createLinkCode(fake.client, 'g1', NOW);
  const [row] = fake.ops('whatsapp_link_codes', 'insert')[0];
  assert.deepEqual(row, { code, user_id: 'g1', expires_at: new Date(NOW.getTime() + LINK_CODE_TTL_MS).toISOString() });
});

test('a duplicate code is drawn again', async () => {
  const fake = createFakeSupabase();
  let tries = 0;
  fake.state.tableErrors.whatsapp_link_codes = (call) => (call.ops.some(([op]) => op === 'insert') && (tries += 1) === 1 ? { code: '23505', message: 'duplicate' } : null);
  await createLinkCode(fake.client, 'g1', NOW);
  assert.equal(tries, 2);
});

test('« ربط CODE » is read, in any case and spacing; nothing else', () => {
  for (const [text, code] of [
    ['ربط ABC234', 'ABC234'],
    ['  ربط   abc234 ', 'ABC234'],
    ['link ABC234', 'ABC234'],
    ['Lier abc234', 'ABC234'],
  ]) assert.equal(parseLinkRequest(text), code, text);
  for (const text of [null, '', 'ربط', 'ربط ABC23', 'ربط ABC2345', 'ربط الحساب', 'ABC234', 'ربط ABO234']) assert.equal(parseLinkRequest(text), null, String(text));
});

test('the account is shown masked', () => {
  assert.equal(maskEmail('bellout@gmail.com'), 'b•••@gmail.com');
  assert.equal(maskEmail('a@x.ma'), 'a•••@x.ma');
  assert.equal(maskEmail('212676181530@whatsapp.qatlia.ma'), '+212 6•• ••• 530');
});

test('the code alone links nothing: the number is asked ✅ / ❌ with the account', async () => {
  const { fake, choices, io } = setup();
  assert.equal(await askLinkConfirmation({ db: fake.client, waId: WA, code: 'ABC234', lang: 'ar', now: NOW, ...io }), 'asked');
  assert.ok(!fake.state.rpcCalls.some((c) => c.name === 'whatsapp_link_number'));
  assert.deepEqual(fake.ops('whatsapp_link_codes', 'update')[0], [{ wa_id: WA }]);
  assert.deepEqual(choices, [
    { text: LINK_COPY.confirm('ar', 'b•••@gmail.com'), buttons: [{ id: 'link_yes', title: '✅ واخا' }, { id: 'link_no', title: '❌ لا' }] },
  ]);
});

test('a number with a bot account and projects is told they will be brought together', async () => {
  const { fake, choices, io } = setup({ numberAccount: 'b1', projects: [{ id: 'p1' }, { id: 'p2' }] });
  await askLinkConfirmation({ db: fake.client, waId: WA, code: 'ABC234', lang: 'fr', now: NOW, ...io });
  assert.equal(choices[0].text, LINK_COPY.confirmMerge('fr', 'b•••@gmail.com', 2));
  assert.deepEqual(choices[0].buttons.map((b) => b.title), ['✅ Oui', '❌ Non']);
});

test('an expired, used or other-number code: invalid, no buttons', async () => {
  for (const codeRow of [
    { code: 'ABC234', user_id: 'g1', wa_id: null, expires_at: new Date(NOW.getTime() - 1).toISOString(), used_at: null },
    { code: 'ABC234', user_id: 'g1', wa_id: null, expires_at: new Date(NOW.getTime() + 60_000).toISOString(), used_at: NOW.toISOString() },
    { code: 'ABC234', user_id: 'g1', wa_id: '212600000009', expires_at: new Date(NOW.getTime() + 60_000).toISOString(), used_at: null },
    null,
  ]) {
    const { fake, sent, choices, io } = setup({ codeRow });
    assert.equal(await askLinkConfirmation({ db: fake.client, waId: WA, code: 'ABC234', lang: 'fr', now: NOW, ...io }), 'invalid');
    assert.equal(choices.length, 0);
    assert.deepEqual(sent, [{ text: LINK_COPY.invalid.fr, kind: 'fixed' }]);
  }
});

test('before migration 033: unavailable, nothing said', async () => {
  const { fake, sent, io } = setup();
  fake.state.tableErrors.whatsapp_link_codes = { code: '42P01', message: 'relation does not exist' };
  assert.equal(await askLinkConfirmation({ db: fake.client, waId: WA, code: 'ABC234', lang: 'fr', now: NOW, ...io }), 'unavailable');
  assert.equal(sent.length, 0);
});

test('✅ links through the database, and says what happened', async () => {
  const pending = { code: 'ABC234', user_id: 'g1', wa_id: WA, expires_at: new Date(NOW.getTime() + 60_000).toISOString(), used_at: null };
  for (const [rpc, outcome, text] of [
    [{ ok: true, result: 'linked' }, 'linked', LINK_COPY.linked.ar],
    [{ ok: true, result: 'merged', projects: 2, credits: 0 }, 'merged', LINK_COPY.merged.ar],
    [{ ok: true, result: 'already' }, 'already', LINK_COPY.already.ar],
    [{ ok: false, error: 'OTHER_ACCOUNT' }, 'refused', LINK_COPY.otherAccount.ar],
    [{ ok: false, error: 'CODE_INVALID' }, 'invalid', LINK_COPY.invalid.ar],
    [{ ok: false, error: 'PROFILE_NOT_FOUND' }, 'failed', LINK_COPY.failed.ar],
  ]) {
    const { fake, sent, io } = setup({ codeRow: pending, rpc });
    assert.equal(await answerLinkConfirmation({ db: fake.client, waId: WA, yes: true, lang: 'ar', now: NOW, deliver: io.deliver }), outcome);
    assert.deepEqual(fake.state.rpcCalls.find((c) => c.name === 'whatsapp_link_number').args, { p_wa_id: WA, p_code: 'ABC234' });
    assert.deepEqual(sent, [{ text, kind: 'fixed' }]);
  }
});

test('❌ links nothing and frees the code', async () => {
  const pending = { code: 'ABC234', user_id: 'g1', wa_id: WA, expires_at: new Date(NOW.getTime() + 60_000).toISOString(), used_at: null };
  const { fake, sent, io } = setup({ codeRow: pending });
  assert.equal(await answerLinkConfirmation({ db: fake.client, waId: WA, yes: false, lang: 'fr', now: NOW, deliver: io.deliver }), 'cancelled');
  assert.ok(!fake.state.rpcCalls.some((c) => c.name === 'whatsapp_link_number'));
  assert.deepEqual(fake.ops('whatsapp_link_codes', 'update')[0], [{ wa_id: null }]);
  assert.deepEqual(sent, [{ text: LINK_COPY.cancelled.fr, kind: 'fixed' }]);
});

test('✅ with no code waiting for this number: invalid', async () => {
  const { fake, sent, io } = setup({ codeRow: null });
  assert.equal(await answerLinkConfirmation({ db: fake.client, waId: WA, yes: true, lang: 'fr', now: NOW, deliver: io.deliver }), 'invalid');
  assert.deepEqual(sent, [{ text: LINK_COPY.invalid.fr, kind: 'fixed' }]);
});

test('the linking copy, word for word', () => {
  assert.equal(LINK_COPY.confirm('ar', 'b•••@gmail.com'), '🔗 غادي نربط هاد الرقم مع الحساب b•••@gmail.com. واخا؟');
  assert.equal(LINK_COPY.confirm('fr', 'b•••@gmail.com'), '🔗 Je relie ce numéro au compte b•••@gmail.com. D’accord ?');
  assert.equal(LINK_COPY.confirmMerge('ar', 'b•••@gmail.com', 3), '🔗 هاد الرقم عندو حساب فيه 3 مشروع. غادي نجمعهم فالحساب b•••@gmail.com. واخا؟');
  assert.equal(LINK_COPY.confirmMerge('fr', 'b•••@gmail.com', 3), '🔗 Ce numéro a déjà un compte avec 3 projet(s). Je les réunis dans le compte b•••@gmail.com. D’accord ?');
  assert.equal(LINK_COPY.linked.ar, '✅ تربط الرقم مع الحساب ديالك.');
  assert.equal(LINK_COPY.merged.fr, '✅ Comptes réunis : vos projets sont dans votre compte.');
  assert.equal(LINK_COPY.already.ar, 'هاد الرقم مربوط ديجا مع هاد الحساب 👍');
  assert.equal(LINK_COPY.invalid.ar, 'هاد الكود ما بقاش صالح. طلب واحد جديد من الحساب ديالك فالموقع.');
  assert.equal(LINK_COPY.cancelled.fr, 'D’accord, rien n’a été relié.');
  assert.match(LINK_COPY.otherAccount.ar, /^هاد الرقم مربوط بحساب آخر\. كتب للمستشار ديالنا باش نعاونوك:\n👉 /);
  for (const group of [LINK_COPY.linked, LINK_COPY.merged, LINK_COPY.already, LINK_COPY.invalid, LINK_COPY.cancelled, LINK_COPY.otherAccount, LINK_COPY.failed]) {
    for (const text of Object.values(group)) assert.doesNotMatch(text, /دابا|سكاني|توبتيميزي|البوت|PDF/);
  }
});
