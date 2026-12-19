const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// The « Connexion » block of /account (spec 2026-12-19-whatsapp-connexion §3):
// the WhatsApp numbers of the account, a code to link one more, and never the
// removal of the last way to log in.

const { canRemoveNumber, isBotEmail, maskNumber } = loadTsModule('src/lib/account-logins.ts');

test('the last way to log in is never removed, nor the account’s own number', () => {
  assert.equal(canRemoveNumber({ numbers: 2, hasGoogle: false, hasRealEmail: false, ownNumber: false }), true);
  assert.equal(canRemoveNumber({ numbers: 1, hasGoogle: true, hasRealEmail: false, ownNumber: false }), true);
  assert.equal(canRemoveNumber({ numbers: 1, hasGoogle: false, hasRealEmail: true, ownNumber: false }), true);
  assert.equal(canRemoveNumber({ numbers: 1, hasGoogle: false, hasRealEmail: false, ownNumber: false }), false);
  // The number the bot made the account for comes back at its next sheet (its email): kept.
  assert.equal(canRemoveNumber({ numbers: 3, hasGoogle: true, hasRealEmail: false, ownNumber: true }), false);
});

test('a bot account’s technical address, and a number shown masked', () => {
  assert.equal(isBotEmail('212676181530@whatsapp.qatlia.ma'), true);
  assert.equal(isBotEmail('bellout@gmail.com'), false);
  assert.equal(isBotEmail(null), false);
  assert.equal(maskNumber('212676181530'), '+212 6•• ••• 530');
});

// --- /api/account/whatsapp ----------------------------------------------------

const state = {};
function reset() {
  Object.assign(state, { user: { id: 'g1', email: 'bellout@gmail.com', identities: [{ provider: 'google' }] }, fake: createFakeSupabase() });
}
reset();

stubModule('@/lib/supabase/server', {
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: state.user }, error: null }) } }),
});
stubModule('@/lib/admin/db', {
  getAdminDb: () => state.fake.client,
  isMissingMigration: (error) => ['42P01', 'PGRST205', '42703'].includes(error?.code),
});

const { GET, POST, DELETE, PATCH } = loadTsModule('src/app/api/account/whatsapp/route.ts');
const req = (method, body) =>
  new Request('https://qatlia.ma/api/account/whatsapp', { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });

test('without a session: 401', async () => {
  reset();
  state.user = null;
  for (const handler of [GET, POST, DELETE]) assert.equal((await handler(req('POST', { waId: '1' }))).status, 401);
});

test('GET: this account’s numbers, masked, and the numbers waiting for « Confirmer »; off before migration 033', async () => {
  reset();
  state.fake.state.tables.whatsapp_accounts = [{ wa_id: '212676181530' }, { wa_id: '212600000002' }];
  const soon = new Date(Date.now() + 60_000).toISOString();
  state.fake.state.tables.whatsapp_link_codes = [{ code: 'ABC234', wa_id: '212600000077', number_ok_at: new Date().toISOString(), expires_at: soon, used_at: null }];
  const res = await GET(req('GET'));
  assert.deepEqual(await res.json(), {
    enabled: true,
    numbers: [
      { waId: '212676181530', masked: '+212 6•• ••• 530' },
      { waId: '212600000002', masked: '+212 6•• ••• 002' },
    ],
    pending: [{ code: 'ABC234', masked: '+212 6•• ••• 077' }],
  });
  const lookup = state.fake.state.fromCalls.find((c) => c.table === 'whatsapp_accounts');
  assert.ok(lookup.ops.some(([op, args]) => op === 'eq' && args[0] === 'user_id' && args[1] === 'g1'));

  reset();
  state.fake.state.tableErrors.whatsapp_link_codes = { code: '42P01', message: 'missing' };
  assert.deepEqual(await (await GET(req('GET'))).json(), { enabled: false, numbers: [], pending: [] });
});

// Final review, 19/12: the account owner confirms on the site, after the number's ✅.
test('PATCH: the account confirms or refuses a number that tapped ✅', async () => {
  reset();
  const soon = new Date(Date.now() + 60_000).toISOString();
  state.fake.state.tables.whatsapp_link_codes = [{ code: 'ABC234', user_id: 'g1', wa_id: '212600000077', number_ok_at: new Date().toISOString(), expires_at: soon, used_at: null }];
  state.fake.state.rpcResult = (name) => (name === 'whatsapp_link_number' ? { data: { ok: true, result: 'merged', projects: 2 }, error: null } : { data: null, error: null });
  const res = await PATCH(req('PATCH', { code: 'abc234', accept: true }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { result: 'merged' });
  assert.deepEqual(state.fake.state.rpcCalls.find((c) => c.name === 'whatsapp_link_number').args, { p_wa_id: '212600000077', p_code: 'ABC234' });

  reset();
  state.fake.state.tables.whatsapp_link_codes = [{ code: 'ABC234', user_id: 'someone-else', wa_id: '212600000077', number_ok_at: new Date().toISOString(), expires_at: soon, used_at: null }];
  assert.deepEqual(await (await PATCH(req('PATCH', { code: 'ABC234', accept: true }))).json(), { result: 'invalid' });
  assert.ok(!state.fake.state.rpcCalls.some((c) => c.name === 'whatsapp_link_number'));

  state.user = null;
  assert.equal((await PATCH(req('PATCH', { code: 'ABC234', accept: true }))).status, 401);
});

test('POST: a code of this account, and the chat with « ربط CODE » written', async () => {
  reset();
  const res = await POST(req('POST'));
  const body = await res.json();
  assert.match(body.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
  assert.equal(body.href, `https://wa.me/212726263686?text=${encodeURIComponent(`ربط ${body.code}`)}`);
  const [row] = state.fake.ops('whatsapp_link_codes', 'insert')[0];
  assert.equal(row.user_id, 'g1');
});

test('DELETE: only this account’s number, never the last way to log in', async () => {
  reset();
  state.fake.state.tables.whatsapp_accounts = [{ wa_id: '212600000002' }, { wa_id: '212600000003' }];
  assert.equal((await DELETE(req('DELETE', { waId: '212600000009' }))).status, 404, 'another account’s number');
  assert.equal(state.fake.ops('whatsapp_accounts', 'delete').length, 0);

  const ok = await DELETE(req('DELETE', { waId: '212600000002' }));
  assert.equal(ok.status, 200);
  const del = state.fake.state.fromCalls.find((c) => c.ops.some(([op]) => op === 'delete'));
  assert.ok(del.ops.some(([op, args]) => op === 'eq' && args[0] === 'user_id' && args[1] === 'g1'));
  assert.ok(del.ops.some(([op, args]) => op === 'eq' && args[0] === 'wa_id' && args[1] === '212600000002'));

  reset();
  state.user = { id: 'b1', email: '212676181530@whatsapp.qatlia.ma', identities: [{ provider: 'email' }] };
  state.fake.state.tables.whatsapp_accounts = [{ wa_id: '212600000002' }];
  const last = await DELETE(req('DELETE', { waId: '212600000002' }));
  assert.equal(last.status, 409);
  assert.deepEqual(await last.json(), { error: 'LAST_LOGIN' });
});
