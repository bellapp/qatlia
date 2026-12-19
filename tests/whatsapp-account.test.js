const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// A QatliA account per WhatsApp number (spec 2026-12-19-whatsapp-comptes,
// migration 032): found, reused, or made at the number's first sheet.

const account = loadTsModule('src/lib/whatsapp/account.ts');
const { accountsEnabled, resetAccountsCache, ensureWhatsappAccount, accountEmail, accountBalance, linkedAccount } = account;

const WA = '212600000001';
const has = (call, op, ...args) => call.ops.some(([o, a]) => o === op && args.every((arg, i) => JSON.stringify(a[i]) === JSON.stringify(arg)));

test('the bot account of a number has a technical email of its own', () => {
  assert.equal(accountEmail(WA), '212600000001@whatsapp.qatlia.ma');
  assert.equal(accountEmail('+212 600-000001'), '212600000001@whatsapp.qatlia.ma');
});

test('account mode is off while migration 032 is not applied', async () => {
  resetAccountsCache();
  const fake = createFakeSupabase();
  fake.state.tableErrors.whatsapp_accounts = { code: '42P01', message: 'relation does not exist' };
  assert.equal(await accountsEnabled(fake.client), false);
  resetAccountsCache();
  fake.state.tableErrors.whatsapp_accounts = { code: 'PGRST205', message: 'not in the schema cache' };
  assert.equal(await accountsEnabled(fake.client), false);
});

test('account mode is on once the table is there, and the answer is kept a minute', async () => {
  resetAccountsCache();
  const fake = createFakeSupabase();
  assert.equal(await accountsEnabled(fake.client, 0), true);
  assert.equal(await accountsEnabled(fake.client, 59_000), true);
  assert.equal(fake.state.fromCalls.length, 1);
  await accountsEnabled(fake.client, 61_000);
  assert.equal(fake.state.fromCalls.length, 2);
});

// The index of 019 is gone once 032 is applied: a passing error must never
// bring back the free-read rules (« الورقة الأولى ديالك تقرات » to a paying number).
test('another error keeps account mode on, and is not kept', async () => {
  resetAccountsCache();
  const fake = createFakeSupabase();
  fake.state.tableErrors.whatsapp_accounts = { code: '57014', message: 'statement timeout' };
  assert.equal(await accountsEnabled(fake.client, 0), true);
  await accountsEnabled(fake.client, 1_000);
  assert.equal(fake.state.fromCalls.length, 2);
});

// Migration 033: a link says whether the number confirmed it (« ربط CODE » + ✅).
test('linkedAccountRow: the account and whether the link was confirmed', async () => {
  const { linkedAccountRow } = account;
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_accounts = [{ user_id: 'u1', confirmed: true }];
  assert.deepEqual(await linkedAccountRow(fake.client, WA), { userId: 'u1', confirmed: true });
  fake.state.tables.whatsapp_accounts = [];
  assert.equal(await linkedAccountRow(fake.client, WA), null);

  // Before 033 the column is missing: not confirmed.
  const before = createFakeSupabase();
  before.state.tables.whatsapp_accounts = [{ user_id: 'u1' }];
  before.state.tableErrors.whatsapp_accounts = (call) =>
    call.ops.some(([op, args]) => op === 'select' && String(args[0]).includes('confirmed')) ? { code: '42703', message: 'column does not exist' } : null;
  assert.deepEqual(await linkedAccountRow(before.client, WA), { userId: 'u1', confirmed: false });
});

test('a number already linked keeps its account', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_accounts = [{ user_id: 'u-linked' }];
  assert.deepEqual(await ensureWhatsappAccount(fake.client, WA, 'Smal'), { userId: 'u-linked', created: false });
  assert.equal(fake.state.rpcCalls.length, 0);
});

test('a number that signed up from one of its links gets that account back, without 20 more credits', async () => {
  const fake = createFakeSupabase();
  let linked = null;
  fake.state.tables.whatsapp_accounts = (call) => {
    if (has(call, 'upsert')) {
      linked = call.ops.find(([op]) => op === 'upsert')[1][0].user_id;
      return null;
    }
    return linked ? [{ user_id: linked }] : [];
  };
  fake.state.rpcResult = (name) => (name === 'whatsapp_existing_user' ? { data: 'u-google', error: null } : { data: null, error: null });
  assert.deepEqual(await ensureWhatsappAccount(fake.client, WA, 'Smal'), { userId: 'u-google', created: false });
  assert.ok(!fake.state.rpcCalls.some((c) => c.name === 'auth.createUser'));
  assert.ok(fake.state.rpcCalls.some((c) => c.name === 'whatsapp_existing_user' && c.args.p_wa_id === WA));
});

test('a new number gets a new account, marked as made by WhatsApp', async () => {
  const fake = createFakeSupabase();
  let linked = null;
  fake.state.tables.whatsapp_accounts = (call) => {
    if (has(call, 'upsert')) {
      linked = call.ops.find(([op]) => op === 'upsert')[1][0].user_id;
      return null;
    }
    return linked ? [{ user_id: linked }] : [];
  };
  fake.state.createdUser = { id: 'u-new' };
  assert.deepEqual(await ensureWhatsappAccount(fake.client, WA, 'Smal'), { userId: 'u-new', created: true });
  const create = fake.state.rpcCalls.find((c) => c.name === 'auth.createUser').args;
  assert.equal(create.email, '212600000001@whatsapp.qatlia.ma');
  assert.equal(create.email_confirm, true);
  assert.deepEqual(create.user_metadata, {
    full_name: 'Smal',
    whatsapp_number: WA,
    // Apart from the site's sign-ups from a /w/ link (signup_source 'whatsapp') in the indicators.
    signup_source: 'whatsapp_bot',
    signup_medium: 'bot_account',
    signup_country: 'MA',
  });
});

test('a number outside Morocco: no country written, no name when WhatsApp gave none', async () => {
  const fake = createFakeSupabase();
  let linked = null;
  fake.state.tables.whatsapp_accounts = (call) => {
    if (has(call, 'upsert')) {
      linked = 'u-new';
      return null;
    }
    return linked ? [{ user_id: linked }] : [];
  };
  fake.state.createdUser = { id: 'u-new' };
  await ensureWhatsappAccount(fake.client, '966500000001', null);
  const create = fake.state.rpcCalls.find((c) => c.name === 'auth.createUser').args;
  assert.deepEqual(create.user_metadata, { whatsapp_number: '966500000001', signup_source: 'whatsapp_bot', signup_medium: 'bot_account' });
});

// Two messages of one number at once: the second create finds the email taken.
test('an account made meanwhile by another message is the one used', async () => {
  const fake = createFakeSupabase();
  let lookups = 0;
  fake.state.tables.whatsapp_accounts = (call) => (has(call, 'upsert') ? null : lookups++ === 0 ? [] : [{ user_id: 'u-other' }]);
  fake.state.rpcResult = (name) => {
    if (name !== 'whatsapp_existing_user') return { data: null, error: null };
    return { data: fake.state.rpcCalls.some((c) => c.name === 'auth.createUser') ? 'u-other' : null, error: null };
  };
  fake.state.createUserError = { code: 'email_exists', message: 'A user with this email address has already been registered' };
  assert.deepEqual(await ensureWhatsappAccount(fake.client, WA, null), { userId: 'u-other', created: false });
});

test('the link in the table wins over the account this call made', async () => {
  const fake = createFakeSupabase();
  let lookups = 0;
  fake.state.tables.whatsapp_accounts = (call) => (has(call, 'upsert') ? null : lookups++ === 0 ? [] : [{ user_id: 'u-first' }]);
  fake.state.createdUser = { id: 'u-second' };
  assert.deepEqual(await ensureWhatsappAccount(fake.client, WA, null), { userId: 'u-first', created: false });
});

test('an account that cannot be made throws', async () => {
  const fake = createFakeSupabase();
  fake.state.createUserError = { code: 'unexpected_failure', message: 'boom' };
  await assert.rejects(() => ensureWhatsappAccount(fake.client, WA, null));
});

test('the balance is the profile credits; the link alone is read without making anything', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.profiles = [{ credits: 19 }];
  assert.equal(await accountBalance(fake.client, 'u1'), 19);
  fake.state.tables.whatsapp_accounts = [];
  assert.equal(await linkedAccount(fake.client, WA), null);
  fake.state.tableErrors.profiles = { code: 'XX000', message: 'boom' };
  await assert.rejects(() => accountBalance(fake.client, 'u1'));
});
