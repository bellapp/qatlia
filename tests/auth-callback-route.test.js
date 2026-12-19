const test = require('node:test');
const { mock } = test;
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// The OAuth return: a Google sign-up gets the source of the visit that led to
// it, like an email sign-up (src/lib/acquisition.ts), and the sign-in never
// depends on it.

const errorLog = mock.method(console, 'error', () => {});

const state = {};
function reset(overrides = {}) {
  errorLog.mock.resetCalls();
  Object.assign(state, {
    exchange: () => ({ data: { user: { created_at: new Date().toISOString(), user_metadata: {} } }, error: null }),
    updates: [],
    updateResult: () => ({ data: {}, error: null }),
    ...overrides,
  });
}
reset();

stubModule('@/lib/supabase/server', {
  createClient: () => ({
    auth: {
      exchangeCodeForSession: async () => state.exchange(),
      updateUser: async (attrs) => {
        state.updates.push(attrs);
        return state.updateResult();
      },
    },
  }),
});

const { GET } = loadTsModule('src/app/(site)/auth/callback/route.ts');
const { acquisitionCookie } = loadTsModule('src/lib/acquisition.ts');

const WHATSAPP_COOKIE = acquisitionCookie({ tags: { signup_source: 'whatsapp' }, at: Date.now() }, Date.now(), true).split(';')[0];
const callback = (cookie, country) =>
  new Request('https://qatlia.ma/auth/callback?code=abc&redirect=%2Fatelier', {
    headers: { ...(cookie ? { cookie } : {}), ...(country ? { 'x-vercel-ip-country': country } : {}) },
  });

test('a Google sign-up that followed a WhatsApp link records the source, then goes on to the page', async () => {
  reset();
  const res = await GET(callback(`theme=dark; ${WHATSAPP_COOKIE}`));
  assert.equal(res.status, 307);
  assert.equal(res.headers.get('location'), 'https://qatlia.ma/atelier');
  assert.deepEqual(state.updates, [{ data: { signup_source: 'whatsapp' } }]);
});

test('without a remembered visit, or for an older account, nothing is written', async () => {
  reset();
  await GET(callback(null));
  assert.equal(state.updates.length, 0);

  reset({
    exchange: () => ({ data: { user: { created_at: '2026-01-01T00:00:00Z', user_metadata: {} } }, error: null }),
  });
  await GET(callback(WHATSAPP_COOKIE));
  assert.equal(state.updates.length, 0);
});

test('a new account also gets the country it signed up from, in the same write', async () => {
  reset();
  await GET(callback(WHATSAPP_COOKIE, 'OM'));
  assert.deepEqual(state.updates, [{ data: { signup_source: 'whatsapp', signup_country: 'OM' } }]);

  // Untagged visit: the country alone.
  reset();
  await GET(callback(null, 'MA'));
  assert.deepEqual(state.updates, [{ data: { signup_country: 'MA' } }]);

  // An older account signing in from abroad is left alone.
  reset({
    exchange: () => ({
      data: { user: { created_at: '2026-01-01T00:00:00Z', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {} } },
      error: null,
    }),
  });
  const res = await GET(callback(null, 'FR'));
  assert.equal(res.headers.get('location'), 'https://qatlia.ma/atelier');
  assert.equal(state.updates.length, 0);
});

test('a failure to record the source never blocks the sign-in', async () => {
  for (const updateResult of [
    () => ({ data: null, error: { name: 'AuthApiError', message: 'boom' } }),
    () => {
      throw new Error('network');
    },
  ]) {
    reset({ updateResult });
    const res = await GET(callback(WHATSAPP_COOKIE));
    assert.equal(res.headers.get('location'), 'https://qatlia.ma/atelier');
    assert.equal(errorLog.mock.callCount(), 1);
  }
});

// « Ajouter Google » on /account with a Google account that already has its own
// QatliA account (spec 2026-12-19-whatsapp-connexion §3): back to /account, told so.
test('linking a Google that has its own account: back to the account page, told so', async () => {
  reset();
  const res = await GET(
    new Request('https://qatlia.ma/auth/callback?error=server_error&error_code=identity_already_exists&error_description=Identity+is+already+linked'),
  );
  assert.equal(res.headers.get('location'), 'https://qatlia.ma/account?google=taken');
});

test('a failed code exchange still goes back to the login page, untouched', async () => {
  reset({ exchange: () => ({ data: { user: null }, error: { message: 'bad code' } }) });
  const res = await GET(callback(WHATSAPP_COOKIE));
  assert.equal(res.headers.get('location'), 'https://qatlia.ma/auth/login?error=auth_failed');
  assert.equal(state.updates.length, 0);
});
