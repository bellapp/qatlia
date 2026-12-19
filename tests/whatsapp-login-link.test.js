const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// The login link the bot sends (spec 2026-12-19-whatsapp-connexion §1): a
// one-time Supabase magic-link token for the account of the number, sent as a
// button; never in a log nor in the stored message; three an hour at most.

const state = {};
function reset() {
  Object.assign(state, { linkButtons: [], texts: [], linkResult: 'wamid.L', count: 0, recorded: [] });
}
reset();

stubModule('@/lib/whatsapp/send', {
  sendLinkButton: async (config, to, body, link) => {
    state.linkButtons.push({ to, body, link });
    return state.linkResult;
  },
  sendText: async (config, to, body) => {
    state.texts.push({ to, body });
    return 'wamid.T';
  },
  sendButtons: async () => 'wamid.B',
  sendPlanCard: async () => 'wamid.C',
});
stubModule('@/lib/whatsapp/store', {
  SEND_FAILED_KIND: 'send_failed',
  PANEL_NOTED_KIND: 'panel_noted',
  countBotMessages: async (db, waId, kind, since) => {
    state.countCall = { waId, kind, since };
    return state.count;
  },
  recordOutbound: async (db, row) => {
    state.recorded.push(row);
    return true;
  },
});

const { isLoginRequest, loginUrl, sendLoginLink, LOGIN_LINK_KIND, LOGIN_LINKS_PER_HOUR } = loadTsModule('src/lib/whatsapp/login-link.ts');
const { LOGIN_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');

const WA = '212600000001';
const NOW = new Date('2026-12-19T18:00:00Z');
const CONFIG = { accessToken: 't', phoneNumberId: 'p', graphVersion: 'v23.0', ycloud: null };

function linkedFake(email = '212600000001@whatsapp.qatlia.ma') {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_accounts = [{ user_id: 'u1' }];
  fake.state.authUser = { id: 'u1', email };
  return fake;
}
const run = (fake, lang = 'ar') => sendLoginLink({ db: fake.client, config: CONFIG, waId: WA, profileName: 'Smal', lang, now: NOW });

test('isLoginRequest: the button and the short words, nothing longer', () => {
  for (const text of ['login', 'دخول', ' الدخول ', 'Connexion!', 'se connecter', 'حسابي 🔑', 'LOGIN']) assert.equal(isLoginRequest(text), true, text);
  for (const text of [null, '', 'بغيت ندخل للتطبيق', 'connexion internet lente', '1', 'دخول الحساب ديالي فين']) {
    assert.equal(isLoginRequest(text), false, String(text));
  }
});

test('the link points to the button page of the site, in the language of the chat', () => {
  assert.equal(loginUrl('a b/c', 'fr'), 'https://qatlia.ma/auth/whatsapp?t=a%20b%2Fc&l=fr');
  assert.equal(LOGIN_LINK_KIND, 'login_link');
  assert.equal(LOGIN_LINKS_PER_HOUR, 3);
});

test('a link for the account of this number, sent as a button', async () => {
  reset();
  const fake = linkedFake();
  assert.equal(await run(fake), 'sent');
  const generate = fake.state.rpcCalls.find((c) => c.name === 'auth.generateLink');
  assert.deepEqual(generate.args, { type: 'magiclink', email: '212600000001@whatsapp.qatlia.ma' });
  assert.deepEqual(state.linkButtons, [
    { to: WA, body: LOGIN_COPY.link.ar, link: { text: LOGIN_COPY.linkButton.ar, url: 'https://qatlia.ma/auth/whatsapp?t=hash-1&l=ar' } },
  ]);
  assert.equal(state.countCall.kind, 'login_link');
  assert.equal(NOW.getTime() - state.countCall.since.getTime(), 60 * 60 * 1000, 'over the last hour');
});

test('the stored body has no token, nor any log line', async () => {
  reset();
  const logs = test.mock.method(console, 'log', () => {});
  const errors = test.mock.method(console, 'error', () => {});
  try {
    await run(linkedFake());
    assert.deepEqual(state.recorded, [{ waId: WA, wamid: 'wamid.L', direction: 'bot', kind: 'login_link', body: LOGIN_COPY.link.ar }]);
    const said = [...logs.mock.calls, ...errors.mock.calls].map((c) => c.arguments.join(' ')).join('\n');
    assert.doesNotMatch(said, /hash-1/);
    assert.doesNotMatch(JSON.stringify(state.recorded), /hash-1/);
  } finally {
    logs.mock.restore();
    errors.mock.restore();
  }
});

test('a number without an account gets one first', async () => {
  reset();
  const fake = createFakeSupabase();
  let linked = null;
  fake.state.tables.whatsapp_accounts = (call) => {
    if (call.ops.some(([op]) => op === 'upsert')) {
      linked = 'u-new';
      return null;
    }
    return linked ? [{ user_id: linked }] : [];
  };
  fake.state.createdUser = { id: 'u-new' };
  fake.state.authUser = { id: 'u-new', email: '212600000001@whatsapp.qatlia.ma' };
  assert.equal(await run(fake), 'sent');
  assert.ok(fake.state.rpcCalls.some((c) => c.name === 'auth.createUser'));
  assert.equal(state.linkButtons.length, 1);
});

test('a fourth link within the hour: no new token', async () => {
  reset();
  state.count = 3;
  const fake = linkedFake();
  assert.equal(await run(fake, 'fr'), 'limited');
  assert.ok(!fake.state.rpcCalls.some((c) => c.name === 'auth.generateLink'));
  assert.deepEqual(state.texts.map((t) => t.body), [LOGIN_COPY.tooMany.fr]);
  assert.equal(state.linkButtons.length, 0);
});

test('Supabase cannot make the link: the short failure text', async () => {
  for (const breakIt of [
    (fake) => (fake.state.generateLinkError = { message: 'boom' }),
    (fake) => (fake.state.generatedLink = { properties: {}, user: null }),
    (fake) => (fake.state.authUser = { id: 'u1', email: null }),
  ]) {
    reset();
    const fake = linkedFake();
    breakIt(fake);
    const errors = test.mock.method(console, 'error', () => {});
    try {
      assert.equal(await run(fake), 'failed');
    } finally {
      errors.mock.restore();
    }
    assert.deepEqual(state.texts.map((t) => t.body), [LOGIN_COPY.failed.ar]);
    assert.equal(state.linkButtons.length, 0);
  }
});

test('a link button that cannot go out: recorded as a failed send, without the token', async () => {
  reset();
  state.linkResult = null;
  assert.equal(await run(linkedFake()), 'failed');
  assert.equal(state.recorded[0].kind, 'send_failed');
  assert.doesNotMatch(JSON.stringify(state.recorded), /hash-1/);
});
