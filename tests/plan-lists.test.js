const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { effectivePrivileges, livePolicies, splitStatements, tablesWithRlsEnabled } = require('./helpers/sql-inspect');

// Plan lists (owner decision 2026-12-10, docs/adr/0003): one credit pays for a
// photographed cut list, or for TYPED_LISTS_PER_CREDIT lists typed by hand;
// the re-runs of a list are free for ANALYSIS_WINDOW_HOURS. Before, a credit
// opened that window on any list. Migration 031 keeps the open lists; only
// /api/optimize and /api/vision touch it, with the service role. No Postgres
// is reachable here: the SQL assertions are on the statements the database
// will receive.

const UUID = '11111111-2222-4333-8444-555555555555';
const LIST = '77777777-6666-4555-8444-333333333333';
const planList = () => loadTsModule('src/lib/billing/plan-list.ts');
const policy = () => loadTsModule('src/lib/billing/policy.ts');

// --- The sizes that make a list ---

test('a list is known by its sizes: each once, whatever the side, the quantity or the name', () => {
  const { pieceKeys } = planList();
  assert.deepEqual(
    pieceKeys([
      { name: 'Côté', width: 60, height: 40, quantity: 2 },
      { name: 'Autre nom', width: 40, height: 60, quantity: 9 },
      { width: '58.5', height: 120 },
    ]),
    ['40x60', '58.5x120']
  );
});

test('a measure is read as the atelier shows it: tenths of a centimetre, 10 when unusable', () => {
  const { pieceKeys } = planList();
  assert.deepEqual(pieceKeys([{ width: 120.04, height: 58.46 }]), ['58.5x120']);
  assert.deepEqual(pieceKeys([{ width: 'abc', height: -3 }, { width: null }]), ['10x10']);
  assert.deepEqual(pieceKeys('not a list'), []);
  assert.deepEqual(pieceKeys([null, 'x']), []);
});

// --- What the ledger answered ---

const ledger = (answer) => {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return typeof answer === 'function' ? answer(name) : { data: answer, error: null };
    },
  };
};

test('each ledger answer reads as what the run costs', async () => {
  const { coverPlanList } = planList();
  const cases = [
    [{ success: true, charged: 0, same_list: true }, { status: 'same_list' }],
    [{ success: true, charged: 0, list_id: LIST, lists_left: 3 }, { status: 'counted', listId: LIST, listsLeft: 3 }],
    [{ success: true, charged: 1, list_id: LIST, lists_left: 4, balance: 7 }, { status: 'charged', listId: LIST, listsLeft: 4, balance: 7 }],
    [{ success: false, error: 'NOT_COVERED' }, { status: 'not_covered' }],
    [{ success: false, error: 'INSUFFICIENT_CREDITS', balance: 0 }, { status: 'insufficient', balance: 0 }],
  ];
  for (const [answer, expected] of cases) {
    // eslint-disable-next-line no-await-in-loop
    assert.deepEqual(await coverPlanList(ledger(answer), UUID, ['40x60'], false), expected);
  }
});

test('anything else from the ledger reads as "not available", never as a free run', async () => {
  const { coverPlanList } = planList();
  const unusable = [
    null,
    'ok',
    { success: true },
    { success: true, charged: 1 },
    { success: true, charged: 5, lists_left: 4 },
    { success: true, charged: 0, lists_left: -1 },
    { success: false, error: 'PROFILE_NOT_FOUND' },
    { success: false, error: 'INVALID_LIST' },
  ];
  for (const answer of unusable) {
    // eslint-disable-next-line no-await-in-loop
    assert.equal(await coverPlanList(ledger(answer), UUID, ['40x60'], false), null, JSON.stringify(answer));
  }
  const missing = () => ({ data: null, error: { message: 'Could not find the function public.cover_plan_list' } });
  assert.equal(await coverPlanList(ledger(missing), UUID, ['40x60'], false), null);
  const throwing = { rpc: async () => { throw new Error('network'); } };
  assert.equal(await coverPlanList(throwing, UUID, ['40x60'], false), null);
});

test('a list with no size is not sent to the ledger', async () => {
  const { coverPlanList, notePhotoList } = planList();
  const admin = ledger({ success: true, charged: 0, same_list: true });
  assert.equal(await coverPlanList(admin, UUID, [], false), null);
  await notePhotoList(admin, UUID, null, []);
  assert.equal(admin.calls.length, 0);
});

test('recording a photo list and taking a list back never throw', async () => {
  const { notePhotoList, releasePlanList } = planList();
  const throwing = { rpc: async () => { throw new Error('network'); } };
  await notePhotoList(throwing, UUID, null, ['40x60']);
  await releasePlanList(throwing, UUID, LIST);

  const admin = ledger(null);
  await notePhotoList(admin, UUID, LIST, ['40x60']);
  await releasePlanList(admin, UUID, LIST);
  assert.deepEqual(admin.calls, [
    { name: 'note_photo_list', args: { p_user_id: UUID, p_scan_group: LIST, p_keys: ['40x60'] } },
    { name: 'release_plan_list', args: { p_user_id: UUID, p_list_id: LIST } },
  ]);
});

// --- What the artisan reads ---

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

test('the atelier shows the typed lists a credit still covers, from the server\'s answer', () => {
  const page = read('src/app/(site)/atelier/page.tsx');
  assert.match(page, /if \(typeof data\.typedListsLeft === 'number'\) setTypedListsLeft\(data\.typedListsLeft\);/);
  assert.match(page, /typedListsLeft !== null && \(\s*<p data-testid="typed-lists-left"[^>]*>\s*\{t\('atelier\.optimize\.typedListsLeft', \{ count: n\(typedListsLeft\) \}\)\}/);
});

test('the three languages state the typed-list rule with the policy\'s number, never a written one', () => {
  const { TYPED_LISTS_PER_CREDIT } = policy();
  for (const locale of ['fr', 'en', 'ar']) {
    const catalog = loadTsModule(`src/i18n/messages/${locale}.ts`)[locale];
    assert.match(catalog.atelier.optimize.typedListsLeft, /\{count\}/, locale);
    assert.match(catalog.creditsPage.policy, /\{typed\}/, locale);
    assert.ok(!catalog.creditsPage.policy.includes(String(TYPED_LISTS_PER_CREDIT)), `${locale}: the number comes from the policy`);
    assert.match(catalog.legal.terms.sections.s4.body, /\{typedLists\}/, locale);
  }
  assert.match(read('src/app/(site)/credits/page.tsx'), /t\('creditsPage\.policy', \{[^}]*typed: TYPED_LISTS_PER_CREDIT \}\)/);
  assert.equal(loadTsModule('src/lib/legal.ts').legalVars().typedLists, TYPED_LISTS_PER_CREDIT);
  const prompt = loadTsModule('src/lib/whatsapp/assistant.ts').buildSystemPrompt('answer');
  assert.ok(prompt.includes(`crédit couvre ${TYPED_LISTS_PER_CREDIT} listes`), 'the bot knows the rule');
});

// --- Migration 031 ---

const MIGRATION = 'supabase/migrations/031_plan_lists.sql';
const sql = fs.readFileSync(path.resolve(__dirname, '..', MIGRATION), 'utf8');
const statements = splitStatements(sql).map((statement) => statement.replace(/\s+/g, ' ').trim());

const TABLES = ['public.plan_lists', 'public.typed_list_allowances'];
const FUNCTIONS = [
  'public.plan_list_keys(TEXT[])',
  'public.plan_list_is_same(TEXT[], TEXT[])',
  'public.cover_plan_list(UUID, TEXT[], BOOLEAN)',
  'public.note_photo_list(UUID, UUID, TEXT[])',
  'public.release_plan_list(UUID, UUID)',
];
const DEFINER_FUNCTIONS = ['cover_plan_list', 'note_photo_list', 'release_plan_list'];

const functionBody = (name) =>
  statements.find((statement) => new RegExp(`^CREATE OR REPLACE FUNCTION public\\.${name}\\(`, 'i').test(statement));

test('both tables are created idempotently, owned by a profile', () => {
  for (const table of TABLES) {
    const create = statements.find((statement) => statement.toLowerCase().startsWith(`create table if not exists ${table} (`));
    assert.ok(create, `${table} must be created with CREATE TABLE IF NOT EXISTS`);
    assert.match(create, /\buser_id\s+UUID\s+(NOT NULL|PRIMARY KEY)\s+REFERENCES\s+public\.profiles\s*\(\s*id\s*\)\s+ON DELETE CASCADE/i);
  }
});

test('no client role can read or write the open lists or the typed lists left', () => {
  for (const table of TABLES) {
    assert.ok(tablesWithRlsEnabled(sql).has(table), `RLS must be enabled on ${table}`);
    assert.equal(livePolicies(sql).filter((row) => row.table === table).length, 0, 'no policy: service role only');
    for (const role of ['anon', 'authenticated']) {
      assert.deepEqual(effectivePrivileges(sql, table, role), {}, `${role} must have no privilege on ${table}`);
    }
  }
});

test('the functions are replaceable and executable by the service role only', () => {
  for (const signature of FUNCTIONS) {
    const name = signature.slice('public.'.length, signature.indexOf('('));
    const body = functionBody(name);
    assert.ok(body, `${name} must be created with CREATE OR REPLACE`);
    assert.match(body, /SET search_path = public, pg_temp/i, `${name} must pin its search_path`);
    const escaped = signature.replace(/[().[\]]/g, '\\$&').replace(/\s+/g, '\\s*');
    assert.ok(
      statements.some((s) => new RegExp(`^REVOKE ALL ON FUNCTION ${escaped} FROM PUBLIC, anon, authenticated$`, 'i').test(s)),
      `${signature} must be revoked from client roles`
    );
    assert.ok(
      statements.some((s) => new RegExp(`^GRANT EXECUTE ON FUNCTION ${escaped} TO service_role$`, 'i').test(s)),
      `${signature} must be granted to service_role`
    );
  }
  for (const name of DEFINER_FUNCTIONS) {
    assert.match(functionBody(name), /SECURITY DEFINER/i, `${name} must run as definer`);
  }
});

test('the SQL numbers are the ones the policy states', () => {
  const { TYPED_LISTS_PER_CREDIT, ANALYSIS_WINDOW_HOURS, OPTIMIZE_CREDIT_COST } = policy();
  assert.equal(TYPED_LISTS_PER_CREDIT, 5);
  const left = TYPED_LISTS_PER_CREDIT - 1;

  assert.match(sql, new RegExp(`CHECK \\(lists_left BETWEEN 0 AND ${left}\\)`, 'i'));
  const cover = functionBody('cover_plan_list');
  assert.match(cover, new RegExp(`VALUES \\(p_user_id, ${left}\\) ON CONFLICT \\(user_id\\) DO UPDATE SET lists_left = ${left}\\b`, 'i'));
  assert.match(cover, new RegExp(`'lists_left', ${left}\\b`));
  assert.match(cover, new RegExp(`public\\.consume_credit\\(p_user_id, ${OPTIMIZE_CREDIT_COST}, 'optimize'\\)`));
  assert.match(functionBody('release_plan_list'), new RegExp(`LEAST\\(lists_left \\+ 1, ${left}\\)`, 'i'));

  for (const name of ['cover_plan_list', 'note_photo_list']) {
    assert.match(functionBody(name), new RegExp(`interval '${ANALYSIS_WINDOW_HOURS} hours'`, 'i'), `${name} must use the ${ANALYSIS_WINDOW_HOURS} h window`);
  }
});

test('a run is decided under the profile row lock, and only among the caller\'s own lists', () => {
  const cover = functionBody('cover_plan_list');
  const lock = cover.indexOf('FROM public.profiles WHERE id = p_user_id FOR UPDATE');
  assert.ok(lock > 0, 'the profile row is locked');
  for (const step of ['FROM public.plan_lists', 'UPDATE public.typed_list_allowances', 'public.consume_credit(']) {
    assert.ok(cover.indexOf(step) > lock, `${step} comes after the lock`);
  }
  assert.match(cover, /WHERE user_id = p_user_id AND public\.plan_list_is_same\(piece_keys, v_keys\)/);
  assert.match(cover, /WHERE user_id = p_user_id AND lists_left > 0/);
});

test('asked only if covered, a new list takes nothing: the answer comes before any typed list or credit', () => {
  const cover = functionBody('cover_plan_list');
  const refused = cover.indexOf("'NOT_COVERED'");
  assert.ok(refused > 0);
  assert.ok(refused < cover.indexOf('UPDATE public.typed_list_allowances'));
  assert.ok(refused < cover.indexOf('public.consume_credit('));
});

test('a same list is half of the sizes of the longer of the two', () => {
  const same = functionBody('plan_list_is_same');
  assert.match(same, /\* 2 >= GREATEST\(cardinality\(p_open\), cardinality\(p_run\)\)/);
});
