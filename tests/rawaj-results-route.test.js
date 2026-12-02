const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// Rawaj (the agency) reads two counts per period for its client dashboard:
// accounts created and first payments. Only with its own secret, only counts.

const SECRET = 'r'.repeat(40);
let fake;
let db = true;

stubModule('@/lib/admin/db', {
  getAdminDb: () => (db ? fake.client : null),
  isMissingMigration: (e) => e && e.code === 'PGRST202',
});

const { GET } = loadTsModule('src/app/api/rawaj/results/route.ts');
const lib = loadTsModule('src/lib/rawaj/results.ts');

function reset(rpc = () => ({ data: { signups: 12, new_clients: 3 }, error: null })) {
  fake = createFakeSupabase();
  fake.state.rpcResult = rpc;
  db = true;
  process.env.RAWAJ_RESULTS_SECRET = SECRET;
}

const req = (query, auth = `Bearer ${SECRET}`) =>
  new Request(`https://qatlia.ma/api/rawaj/results${query}`, { headers: auth ? { authorization: auth } : {} });
const OK = '?from=2026-10-26&to=2026-11-25';

test('le bon secret : les deux nombres, rien d\'autre', async () => {
  reset();
  const res = await GET(req(OK));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { from: '2026-10-26', to: '2026-11-25', signups: 12, new_clients: 3 });
  assert.deepEqual(fake.state.rpcCalls, [{ name: 'rawaj_results', args: { p_from: '2026-10-26', p_to: '2026-11-25' } }]);
});

test('secret absent ou trop court : la route n\'existe pas', async () => {
  reset();
  delete process.env.RAWAJ_RESULTS_SECRET;
  assert.equal((await GET(req(OK))).status, 404);
  process.env.RAWAJ_RESULTS_SECRET = 'court';
  assert.equal((await GET(req(OK, 'Bearer court'))).status, 404);
  assert.equal(fake.state.rpcCalls.length, 0);
});

test('mauvais secret ou pas d\'en-tête : 401, aucune lecture', async () => {
  reset();
  assert.equal((await GET(req(OK, `Bearer ${SECRET}x`))).status, 401);
  assert.equal((await GET(req(OK, SECRET))).status, 401);
  assert.equal((await GET(req(OK, null))).status, 401);
  assert.equal(fake.state.rpcCalls.length, 0);
});

test('période invalide : 400', async () => {
  reset();
  for (const q of ['', '?from=2026-10-26', '?from=2026-02-30&to=2026-03-10', '?from=2026-11-25&to=2026-10-26',
    '?from=2026-01-01&to=2026-12-31', '?from=26/10/2026&to=2026-11-25']) {
    assert.equal((await GET(req(q))).status, 400, q);
  }
  assert.equal(fake.state.rpcCalls.length, 0);
});

test('migration pas appliquée : 503 ; base non configurée : 503', async () => {
  reset(() => ({ data: null, error: { code: 'PGRST202', message: 'missing' } }));
  const res = await GET(req(OK));
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: 'MIGRATION_MISSING' });
  reset();
  db = false;
  assert.equal((await GET(req(OK))).status, 503);
});

test('réponse de la base illisible : 500, jamais un faux zéro', async () => {
  reset(() => ({ data: { signups: 4 }, error: null }));
  assert.equal((await GET(req(OK))).status, 500);
  reset(() => ({ data: { signups: -1, new_clients: 2 }, error: null }));
  assert.equal((await GET(req(OK))).status, 500);
});

test('parseRange : jours réels, inclus, au plus 62 jours', () => {
  const p = (q) => lib.parseRange(new URLSearchParams(q));
  assert.deepEqual(p('from=2026-11-26&to=2026-12-25'), { from: '2026-11-26', to: '2026-12-25' });
  assert.deepEqual(p('from=2026-12-02&to=2026-12-02'), { from: '2026-12-02', to: '2026-12-02' });
  assert.notEqual(p('from=2026-01-01&to=2026-03-03'), null); // 62 days
  assert.equal(p('from=2026-01-01&to=2026-03-04'), null); // 63 days
});
