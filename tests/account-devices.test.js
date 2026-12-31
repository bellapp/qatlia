const test = require('node:test');
const { mock } = test;
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');
const { effectivePrivileges, livePolicies, splitStatements, tablesWithRlsEnabled } = require('./helpers/sql-inspect');

// Accounts opened on the same device (owner, 31/12/2026; migration 034): noted
// for the back office, without touching a credit. The SQL was also run on
// PGlite while it was written.

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

const { DEVICE_COOKIE_MAX_AGE_S, DEVICE_REPORT_KEY, createDeviceReporter, deviceCookie, readDeviceCookie } =
  loadTsModule('src/lib/device.ts');

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DEVICE = '11111111-1111-4111-8111-111111111111';

// --- Cookie --------------------------------------------------------------------

test('the device cookie is written for the server only, and read back', () => {
  const cookie = deviceCookie(DEVICE, true);
  assert.match(cookie, /; HttpOnly; SameSite=Lax; Secure$/);
  assert.doesNotMatch(deviceCookie(DEVICE, false), /Secure/);
  assert.equal(readDeviceCookie(`theme=dark; ${cookie.split(';')[0]}`), DEVICE);
  for (const header of [null, '', 'theme=dark', 'qatlia-device=', 'qatlia-device=abc', `other-qatlia-device=${DEVICE}`]) {
    assert.equal(readDeviceCookie(header), null, String(header));
  }
});

// --- Reporter ------------------------------------------------------------------

const NOW = Date.parse('2026-12-31T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function memoryStorage() {
  const values = new Map();
  return { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), values };
}

test('an account is reported once a day; nobody signed in sends nothing', async () => {
  const storage = memoryStorage();
  let sent = 0;
  let now = NOW;
  const make = () => createDeviceReporter(async () => ((sent += 1), true), () => storage, () => now);

  await make()(null);
  assert.equal(sent, 0);

  const report = make();
  await Promise.all([report(USER_A), report(USER_A)]);
  await report(USER_A);
  await make()(USER_A); // The next page.
  assert.equal(sent, 1);

  now += DAY;
  await make()(USER_A);
  assert.equal(sent, 2);
});

test('a second account opened without reloading the page is reported too', async () => {
  const sent = [];
  let open = USER_A;
  const report = createDeviceReporter(async () => (sent.push(open), true), memoryStorage, () => NOW);
  await report(USER_A);
  await report(null);
  open = USER_B;
  await report(USER_B);
  assert.deepEqual(sent, [USER_A, USER_B]);
});

test('an account that opens while another is being reported is reported next', async () => {
  const storage = memoryStorage();
  let release;
  let calls = 0;
  const report = createDeviceReporter(
    () => {
      calls += 1;
      return calls === 1 ? new Promise((resolve) => (release = () => resolve(true))) : Promise.resolve(true);
    },
    () => storage,
    () => NOW,
  );
  const first = report(USER_A);
  const second = report(USER_B);
  release();
  await Promise.all([first, second]);
  assert.equal(calls, 2);
  assert.match(storage.values.get(DEVICE_REPORT_KEY), new RegExp(`^${USER_B}:`));
});

test('a refused or failed report is tried again later, not in a loop', async () => {
  const storage = memoryStorage();
  const answers = [async () => false, async () => { throw new Error('offline'); }, async () => true];
  let calls = 0;
  const report = createDeviceReporter(() => answers[calls++](), () => storage, () => NOW);
  await report(USER_A);
  assert.equal(calls, 1);
  assert.equal(storage.values.size, 0);
  await report(USER_A);
  await report(USER_A);
  await report(USER_A);
  assert.equal(calls, 3);
});

test('a blocked storage does not stop the report', async () => {
  let calls = 0;
  const report = createDeviceReporter(async () => ((calls += 1), true), () => { throw new Error('blocked'); }, () => NOW);
  await report(USER_A);
  await report(USER_A);
  assert.equal(calls, 1);
});

// --- Route ---------------------------------------------------------------------

function loadRoute({ user = { id: USER_A }, rpcResult = () => ({ data: null, error: null }), configured = true } = {}) {
  const fake = createFakeSupabase();
  fake.state.rpcResult = rpcResult;
  const { isMissingMigration } = loadTsModule('src/lib/admin/db.ts');
  stubModule('@/lib/supabase/server', { createClient: () => ({ auth: { getUser: async () => ({ data: { user } }) } }) });
  stubModule('@/lib/admin/db', { getAdminDb: () => (configured ? fake.client : null), isMissingMigration });
  return { route: loadTsModule('src/app/api/device/route.ts'), calls: fake.state.rpcCalls };
}

const post = (cookie) =>
  new Request('https://qatlia.ma/api/device', { method: 'POST', headers: cookie ? { cookie } : {}, body: JSON.stringify({ userId: USER_B }) });

test('route: no session is 401, records nothing and sets no cookie', async (t) => {
  t.after(restoreStubs);
  const { route, calls } = loadRoute({ user: null });
  const res = await route.POST(post(`qatlia-device=${DEVICE}`));
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
  assert.equal(res.headers.get('set-cookie'), null);
});

test('route: the session decides the account, the cookie the device, renewed for 13 months', async (t) => {
  t.after(restoreStubs);
  const { route, calls } = loadRoute();
  const res = await route.POST(post(`qatlia-device=${DEVICE}`));
  assert.equal(res.status, 200);
  assert.deepEqual(calls, [{ name: 'record_account_device', args: { p_user_id: USER_A, p_device_id: DEVICE } }]);
  assert.equal(res.headers.get('set-cookie'), deviceCookie(DEVICE, true));
  assert.ok(res.headers.get('set-cookie').includes(`Max-Age=${DEVICE_COOKIE_MAX_AGE_S}`));
});

test('route: a browser without a valid mark gets a new one, the one that was recorded', async (t) => {
  t.after(restoreStubs);
  for (const cookie of [null, 'qatlia-device=not-a-uuid']) {
    const { route, calls } = loadRoute();
    const res = await route.POST(post(cookie));
    assert.equal(readDeviceCookie(res.headers.get('set-cookie').split(';')[0]), calls[0].args.p_device_id);
  }
});

test('route: before migration 034, or on a database error, 503 and no cookie', async (t) => {
  t.after(restoreStubs);
  const log = mock.method(console, 'error', () => {});
  t.after(() => log.mock.restore());

  let { route } = loadRoute({ rpcResult: () => ({ data: null, error: { code: 'PGRST202', message: 'no function' } }) });
  let res = await route.POST(post());
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal(log.mock.callCount(), 0, 'a migration still to apply is not an error');

  ({ route } = loadRoute({ rpcResult: () => ({ data: null, error: { code: 'XX000', message: 'boom' } }) }));
  res = await route.POST(post());
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal(log.mock.callCount(), 1);

  ({ route } = loadRoute({ configured: false }));
  assert.equal((await route.POST(post())).status, 503);
});

// --- Back office ---------------------------------------------------------------

test('admin: the accounts sharing a device are grouped by client, with a label', async () => {
  const { getSharedDevices, sharedDeviceLabel } = loadTsModule('src/lib/admin/devices.ts');
  const { client, state } = createFakeSupabase();
  const row = (other_id, other_email) => ({
    user_id: USER_A, other_id, other_email, other_name: null, other_signed_up_at: '2026-12-07T12:07:00Z', other_seen_at: '2026-12-23T12:58:00Z',
  });
  state.rpcResult = () => ({ data: [row(USER_B, 'b@x.ma'), row(DEVICE, 'c@x.ma')], error: null });
  const result = await getSharedDevices(client, [USER_A, USER_B]);
  assert.deepEqual(state.rpcCalls, [{ name: 'admin_shared_devices', args: { p_user_ids: [USER_A, USER_B] } }]);
  assert.equal(result.status, 'ok');
  const accounts = result.byUser.get(USER_A);
  assert.deepEqual(accounts.map((a) => a.id), [USER_B, DEVICE]);
  assert.equal(sharedDeviceLabel(accounts), 'Même appareil que b@x.ma et 1 autre');
  assert.equal(sharedDeviceLabel(accounts.slice(0, 1)), 'Même appareil que b@x.ma');
  assert.equal(sharedDeviceLabel(result.byUser.get(USER_B)), null);
});

test('admin: a missing migration or a failure is told apart from « none », and never throws', async (t) => {
  const log = mock.method(console, 'error', () => {});
  t.after(() => log.mock.restore());
  const { getSharedDevices } = loadTsModule('src/lib/admin/devices.ts');
  const { client, state } = createFakeSupabase();
  state.rpcResult = () => ({ data: null, error: { code: 'PGRST202', message: 'x' } });
  assert.equal((await getSharedDevices(client, [USER_A])).status, 'unavailable');
  state.rpcResult = () => ({ data: null, error: { code: 'XX000', message: 'x' } });
  assert.equal((await getSharedDevices(client, [USER_A])).status, 'error');
  state.rpcCalls.length = 0;
  assert.equal((await getSharedDevices(client, [])).status, 'ok');
  assert.equal(state.rpcCalls.length, 0);
});

// --- SQL -----------------------------------------------------------------------

const SQL = read('supabase/migrations/034_account_devices.sql');
const TABLE = 'public.account_devices';

test('034: closed to the client roles, functions for the service role only', () => {
  assert.ok(tablesWithRlsEnabled(SQL).has(TABLE));
  assert.equal(livePolicies(SQL).filter((p) => p.table === TABLE).length, 0);
  for (const role of ['anon', 'authenticated']) assert.deepEqual(effectivePrivileges(SQL, TABLE, role), {});
  const statements = splitStatements(SQL).map((s) => s.replace(/\s+/g, ' ').trim());
  for (const signature of ['record_account_device(UUID, UUID)', 'admin_shared_devices(UUID[])']) {
    assert.ok(statements.includes(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC, anon, authenticated`), signature);
    assert.ok(statements.includes(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role`), signature);
  }
});

test('034: no credit is touched, a merged account is no alert, rows go with the account', () => {
  assert.doesNotMatch(SQL, /credit_transactions|add_credits|consume_credit|handle_new_user|\bcredits\s*=/i);
  assert.match(SQL, /\? 'merged_into'/);
  assert.match(SQL, /REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
  assert.match(SQL, /interval '13 months'/);
});

// --- Privacy policy ------------------------------------------------------------

const POLICY = { fr: ['comptes multiples', '13 mois'], en: ['multiple accounts', '13 months'], ar: ['الحسابات المتعددة', '13 شهراً'] };
for (const [locale, words] of Object.entries(POLICY)) {
  test(`${locale}: the privacy policy says it: data collected, cookie, how long`, () => {
    const source = read(`src/i18n/messages/legal/${locale}.ts`);
    for (const word of words) assert.equal(source.split(word).length - 1, 2, word);
  });
}
