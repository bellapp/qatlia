const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');
const { stubModule, restoreStubs } = require('./helpers/stub-module');
const { splitStatements, effectivePrivileges, tablesWithRlsEnabled, parsePolicies } = require('./helpers/sql-inspect');
const fs = require('node:fs');
const path = require('node:path');

// The landing page's key figures (migration 026, public_stats()). The SQL was
// run on PGlite while written (stub Supabase tables, malformed options_json
// rows, client roles denied); these tests pin the text the database receives,
// the parse, the never-throw read and the rounded « + » display.
//
// Since migration 030 public_stats() returns a stored snapshot, computed once
// a day in the database: through the API the computation of 026 was cancelled
// by the 8 s statement timeout and the landing page hid its figures. 030 was
// run on PGlite too (026 then 030, same figures, second run a no-op).

const { roundDownForDisplay, formatStatForDisplay } = loadTsModule('src/lib/stats/display.ts');
const { AVERAGE_PANEL_PRICE_MAD, reusableOffcutValueMad } = loadTsModule('src/lib/whatsapp/photo-summary.ts');
const { INTL_LOCALES } = loadTsModule('src/i18n/index.ts');

// Shape captured from a PGlite run of public_stats().
const SAMPLE = {
  users: 347,
  plans: 1234,
  plan_saves: 2051,
  sheets_read: 85,
  offcuts: { count: 45678, reusable_m2: 3.02 },
  computed_at: '2026-12-01T22:27:46.67+00:00',
};

// ─── rounding and display ───────────────────────────────────────────────────

test('roundDownForDisplay : exact under 10, then floored, never more than the figure', () => {
  const cases = [
    [7, 7],
    [1, 1],
    [9, 9],
    [10, 10],
    [85, 80],
    [99, 90],
    [347, 340],
    [999, 990],
    [1234, 1200],
    [45678, 45000],
    [123456, 120000],
    [9.9, 9],
    [85.7, 80],
  ];
  for (const [n, expected] of cases) {
    assert.equal(roundDownForDisplay(n), expected, `${n}`);
    assert.ok(roundDownForDisplay(n) <= n);
  }
});

test('roundDownForDisplay : 0, a fraction under 1, a negative or a non-number gives null', () => {
  for (const n of [0, 0.4, -5, NaN, Infinity, -Infinity, '12', null, undefined]) {
    assert.equal(roundDownForDisplay(n), null, String(n));
  }
});

test('formatStatForDisplay : « + » and the thousands separator of each locale', () => {
  const group = (locale, n) => new Intl.NumberFormat(INTL_LOCALES[locale]).format(n);
  assert.equal(formatStatForDisplay(85, 'fr'), '+80');
  assert.equal(formatStatForDisplay(1234, 'fr'), `+${group('fr', 1200)}`);
  assert.equal(formatStatForDisplay(45678, 'en'), '+45,000');
  assert.equal(formatStatForDisplay(1234, 'en'), '+1,200');
  // French groups thousands with a (narrow) no-break space, never a comma.
  assert.match(formatStatForDisplay(1234, 'fr'), /^\+1[\s  ]200$/);
});

test('formatStatForDisplay : Arabic keeps Western digits and « +80 » in that order', () => {
  assert.equal(formatStatForDisplay(85, 'ar'), '⁦+80⁩');
  const big = formatStatForDisplay(1234, 'ar');
  assert.match(big, /^⁦\+1.?200⁩$/u);
  assert.doesNotMatch(big, /[٠-٩]/);
});

test('formatStatForDisplay : under 10 the exact number without « + », 0 hidden', () => {
  assert.equal(formatStatForDisplay(7, 'fr'), '7');
  assert.equal(formatStatForDisplay(7, 'ar'), '⁦7⁩');
  assert.equal(formatStatForDisplay(0, 'fr'), null);
  assert.equal(formatStatForDisplay(NaN, 'en'), null);
});

// ─── parse ──────────────────────────────────────────────────────────────────

function loadPublicStats() {
  // next/cache is only usable inside Next: a pass-through stands in for it.
  stubModule('next/cache', { unstable_cache: (fn) => fn });
  return loadTsModule('src/lib/stats/public-stats.ts');
}

test('parsePublicStats accepte la forme renvoyée par public_stats', () => {
  const { parsePublicStats } = loadPublicStats();
  const s = parsePublicStats(SAMPLE);
  assert.deepEqual(s, {
    users: 347,
    plans: 1234,
    planSaves: 2051,
    sheetsRead: 85,
    reusableOffcuts: 45678,
    reusableOffcutM2: 3.02,
    reusableOffcutValueMad: Math.floor(reusableOffcutValueMad(3.02)),
    offcutValueBasis: { panelPriceMad: 800, panelHeightCm: 278, panelWidthCm: 208 },
    computedAt: SAMPLE.computed_at,
  });
  restoreStubs();
});

test('the offcut value uses the bot’s average panel price: one 278 × 208 panel is worth 800 DH', () => {
  const { parsePublicStats } = loadPublicStats();
  assert.equal(AVERAGE_PANEL_PRICE_MAD, 800);
  const onePanel = (278 * 208) / 10000;
  assert.equal(parsePublicStats({ ...SAMPLE, offcuts: { count: 3, reusable_m2: onePanel } }).reusableOffcutValueMad, 800);
  assert.equal(parsePublicStats({ ...SAMPLE, offcuts: { count: 0, reusable_m2: 0 } }).reusableOffcutValueMad, 0);
  restoreStubs();
});

test('parsePublicStats rejette une forme inattendue au lieu de lever', () => {
  const { parsePublicStats } = loadPublicStats();
  const bad = [
    null,
    [],
    'x',
    {},
    { ...SAMPLE, users: '347' },
    { ...SAMPLE, plans: -1 },
    { ...SAMPLE, offcuts: null },
    { ...SAMPLE, offcuts: { count: 1 } },
    { ...SAMPLE, offcuts: { count: 1, reusable_m2: 'abc' } },
    { ...SAMPLE, computed_at: undefined },
  ];
  for (const raw of bad) assert.equal(parsePublicStats(raw), null, JSON.stringify(raw));
  restoreStubs();
});

// ─── read ───────────────────────────────────────────────────────────────────

test('fetchPublicStats : appelle public_stats sans argument', async () => {
  const { fetchPublicStats } = loadPublicStats();
  const fake = createFakeSupabase();
  fake.state.rpcResult = () => ({ data: SAMPLE, error: null });
  const s = await fetchPublicStats(fake.client);
  assert.equal(s.plans, 1234);
  assert.deepEqual(fake.state.rpcCalls, [{ name: 'public_stats', args: undefined }]);
  restoreStubs();
});

test('fetchPublicStats : fonction absente, erreur ou forme illisible lèvent (jamais mis en cache)', async () => {
  const { fetchPublicStats } = loadPublicStats();
  const fake = createFakeSupabase();
  fake.state.rpcResult = () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
  await assert.rejects(fetchPublicStats(fake.client), (e) => e.kind === 'migration_missing');
  fake.state.rpcResult = () => ({ data: null, error: { code: '57014', message: 'timeout' } });
  await assert.rejects(fetchPublicStats(fake.client), (e) => e.kind === 'rpc');
  fake.state.rpcResult = () => ({ data: { nope: true }, error: null });
  await assert.rejects(fetchPublicStats(fake.client), (e) => e.kind === 'shape');
  restoreStubs();
});

function withEnv(values, fn) {
  const keys = Object.keys(values);
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) {
    if (values[k] === undefined) delete process.env[k];
    else process.env[k] = values[k];
  }
  return Promise.resolve(fn()).finally(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
}

const CONFIGURED = { NEXT_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };

test('getPublicStats : sans Supabase configuré (CI, build local) donne null sans appel', async () => {
  let cacheCalls = 0;
  stubModule('next/cache', { unstable_cache: (fn) => async () => { cacheCalls += 1; return fn(); } });
  const { getPublicStats } = loadTsModule('src/lib/stats/public-stats.ts');
  await withEnv({ NEXT_PUBLIC_SUPABASE_URL: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined }, async () => {
    assert.equal(await getPublicStats(), null);
  });
  assert.equal(cacheCalls, 0);
  restoreStubs();
});

test('getPublicStats : les chiffres en cache, un jour, sous le tag public-stats', async () => {
  const fake = createFakeSupabase();
  fake.state.rpcResult = () => ({ data: SAMPLE, error: null });
  const realDb = loadTsModule('src/lib/admin/db.ts');
  let cacheOptions = null;
  stubModule('next/cache', { unstable_cache: (fn, keys, options) => { cacheOptions = { keys, options }; return fn; } });
  stubModule('@/lib/admin/db', { getAdminDb: () => fake.client, isMissingMigration: realDb.isMissingMigration });
  const { getPublicStats, PUBLIC_STATS_TAG } = loadTsModule('src/lib/stats/public-stats.ts');
  await withEnv(CONFIGURED, async () => {
    const s = await getPublicStats();
    assert.equal(s.users, 347);
  });
  assert.deepEqual(cacheOptions.options, { revalidate: 86400, tags: [PUBLIC_STATS_TAG] });
  assert.equal(PUBLIC_STATS_TAG, 'public-stats');
  restoreStubs();
});

test('getPublicStats : migration absente ou erreur donne null, journalisé une fois', async () => {
  const fake = createFakeSupabase();
  const realDb = loadTsModule('src/lib/admin/db.ts');
  stubModule('next/cache', { unstable_cache: (fn) => fn });
  stubModule('@/lib/admin/db', { getAdminDb: () => fake.client, isMissingMigration: realDb.isMissingMigration });
  const { getPublicStats } = loadTsModule('src/lib/stats/public-stats.ts');
  const warn = console.warn;
  const error = console.error;
  const logs = [];
  console.warn = (...args) => logs.push(['warn', args.join(' ')]);
  console.error = (...args) => logs.push(['error', args.join(' ')]);
  try {
    await withEnv(CONFIGURED, async () => {
      fake.state.rpcResult = () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
      assert.equal(await getPublicStats(), null);
      assert.equal(await getPublicStats(), null);
      fake.state.rpcResult = () => ({ data: null, error: { code: '57014', message: 'timeout' } });
      assert.equal(await getPublicStats(), null);
      assert.equal(await getPublicStats(), null);
      // Outside Next, unstable_cache throws: still null.
      fake.state.rpcResult = () => { throw new Error('Invariant: incrementalCache missing'); };
      assert.equal(await getPublicStats(), null);
    });
  } finally {
    console.warn = warn;
    console.error = error;
  }
  assert.equal(logs.filter(([level]) => level === 'warn').length, 1);
  assert.equal(logs.filter(([level, text]) => level === 'error' && /\(rpc\)/.test(text)).length, 1);
  assert.equal(logs.filter(([level, text]) => level === 'error' && /\(unexpected\)/.test(text)).length, 1);
  restoreStubs();
});

// ─── migration text ─────────────────────────────────────────────────────────

const SQL_026 = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/026_public_stats.sql'), 'utf8');
const flat = (sql) => splitStatements(sql).map((s) => s.replace(/\s+/g, ' ').trim());

test('026 : une transaction, SECURITY DEFINER, search_path figé, service_role seul', () => {
  const statements = flat(SQL_026);
  assert.equal(statements[0].toUpperCase(), 'BEGIN');
  assert.equal(statements[statements.length - 1].toUpperCase(), 'COMMIT');
  const fn = statements.find((s) => /CREATE OR REPLACE FUNCTION public\.public_stats\(\)/i.test(s));
  assert.ok(fn);
  assert.match(fn, /SECURITY DEFINER/);
  assert.match(fn, /SET search_path = public, pg_temp/);
  assert.match(fn, /LANGUAGE sql/);
  assert.ok(statements.includes('REVOKE ALL ON FUNCTION public.public_stats() FROM PUBLIC, anon, authenticated'));
  assert.ok(statements.includes('GRANT EXECUTE ON FUNCTION public.public_stats() TO service_role'));
  assert.ok(!statements.some((s) => /^GRANT .*public_stats.* TO .*(anon|authenticated|public)/i.test(s)));
  assert.doesNotMatch(SQL_026, /FUNCTION public\.(add_credits|consume_credit|ensure_profile|handle_new_user|admin_kpis)\b/i);
  assert.doesNotMatch(SQL_026, /\b(CREATE|ALTER|DROP) TABLE\b/i);
});

test('026 : les sources des chiffres, jamais image_extractions', () => {
  const fn = flat(SQL_026).find((s) => /FUNCTION public\.public_stats/i.test(s));
  assert.match(fn, /FROM auth\.users/);
  assert.match(fn, /sum\(g\.reads_used\)/);
  assert.match(fn, /t\.type = 'usage' AND t\.reason = 'vision'/);
  assert.match(fn, /COALESCE\(\(SELECT min\(g\.created_at\) FROM public\.scan_groups g\), 'infinity'::timestamptz\)/);
  assert.match(fn, /whatsapp_photo_reads w WHERE w\.status = 'ok'/);
  assert.doesNotMatch(fn, /image_extractions/i);
});

test('026 : un travail relancé compte une fois, ses chutes sur son dernier plan', () => {
  const fn = flat(SQL_026).find((s) => /FUNCTION public\.public_stats/i.test(s));
  assert.match(fn, /md5\(\(p\.options_json -> 'pieces'\)::text\)/);
  assert.match(fn, /DISTINCT ON \(s\.job_key\)/);
  assert.match(fn, /ORDER BY s\.job_key, s\.created_at DESC/);
});

test('026 : chutes réutilisables par panneau, plafonnées à la surface libre, sans les barres 1D', () => {
  const fn = flat(SQL_026).find((s) => /FUNCTION public\.public_stats/i.test(s));
  assert.match(fn, /o\.value -> 'isReusable' = 'true'::jsonb/);
  assert.match(fn, /LEAST\(oc\.area_cm2, free\.cm2\)/);
  assert.match(fn, /COALESCE\(j\.result ->> 'cutMode', '2d'\) <> '1d'/);
  // Every array walk is guarded: a non-array never reaches jsonb_array_elements.
  const walks = fn.match(/jsonb_array_elements\(/g) || [];
  const guarded = fn.match(/jsonb_array_elements\( CASE WHEN/g) || [];
  assert.equal(walks.length, 2);
  assert.equal(guarded.length, 2);
});

// ─── migration 030: the stored snapshot ─────────────────────────────────────

const SQL_030 = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/030_public_stats_snapshot.sql'), 'utf8');
const SNAPSHOT_TABLE = 'public.public_stats_snapshot';
const functionOf = (sql, name) =>
  flat(sql).find((s) => new RegExp(`^CREATE OR REPLACE FUNCTION public\\.${name}\\(\\)`, 'i').test(s));
const bodyOf = (fn) => /\$\$(.*)\$\$/s.exec(fn)[1].trim();

test('030 : une transaction, rejouable', () => {
  const statements = flat(SQL_030);
  assert.equal(statements[0].toUpperCase(), 'BEGIN');
  assert.equal(statements[statements.length - 1].toUpperCase(), 'COMMIT');
  assert.ok(statements.some((s) => s.startsWith(`CREATE TABLE IF NOT EXISTS ${SNAPSHOT_TABLE}`)));
  assert.ok(statements.includes('CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog'));
  // Nothing is created without « OR REPLACE » / « IF NOT EXISTS », nothing is dropped.
  assert.ok(!statements.some((s) => /^CREATE (FUNCTION|TABLE (?!IF NOT EXISTS))/i.test(s)));
  assert.ok(!statements.some((s) => /^DROP\b/i.test(s)));
  assert.doesNotMatch(SQL_030, /FUNCTION public\.(add_credits|consume_credit|ensure_profile|handle_new_user|admin_kpis)\b/i);
});

test('030 : public_stats() lit la ligne stockée, sans rien recalculer', () => {
  const fn = functionOf(SQL_030, 'public_stats');
  assert.ok(fn);
  assert.match(fn, /RETURNS JSONB/);
  assert.match(fn, /LANGUAGE sql STABLE SECURITY DEFINER/);
  assert.match(fn, /SET search_path = public, pg_temp/);
  assert.equal(bodyOf(fn), 'SELECT s.stats FROM public.public_stats_snapshot s WHERE s.id;');
  // Same grants as 026: the app's service role, no client role.
  const statements = flat(SQL_030);
  assert.ok(statements.includes('REVOKE ALL ON FUNCTION public.public_stats() FROM PUBLIC, anon, authenticated'));
  assert.ok(statements.includes('GRANT EXECUTE ON FUNCTION public.public_stats() TO service_role'));
});

test('030 : le calcul de 026 est repris tel quel dans public_stats_compute()', () => {
  const compute = functionOf(SQL_030, 'public_stats_compute');
  assert.ok(compute);
  assert.match(compute, /LANGUAGE sql STABLE SECURITY DEFINER/);
  assert.match(compute, /SET search_path = public, pg_temp/);
  assert.equal(bodyOf(compute), bodyOf(functionOf(SQL_026, 'public_stats')));
});

test('030 : public_stats_refresh() stocke le calcul dans la ligne unique', () => {
  const statements = flat(SQL_030);
  const table = statements.find((s) => s.startsWith(`CREATE TABLE IF NOT EXISTS ${SNAPSHOT_TABLE}`));
  // One row at most: the key is a boolean that can only be TRUE.
  assert.match(table, /id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK \(id\)/);
  assert.match(table, /stats JSONB NOT NULL/);
  const refresh = functionOf(SQL_030, 'public_stats_refresh');
  assert.ok(refresh);
  assert.match(refresh, /LANGUAGE sql VOLATILE SECURITY DEFINER/);
  assert.match(refresh, /SET search_path = public, pg_temp/);
  assert.match(refresh, /INSERT INTO public\.public_stats_snapshot AS s \(id, stats, refreshed_at\)/);
  assert.match(refresh, /VALUES \(TRUE, public\.public_stats_compute\(\), now\(\)\)/);
  assert.match(refresh, /ON CONFLICT \(id\) DO UPDATE SET stats = EXCLUDED\.stats, refreshed_at = EXCLUDED\.refreshed_at/);
});

test('030 : ni la table, ni le calcul, ni le rafraîchissement pour un rôle de l’API', () => {
  assert.ok(tablesWithRlsEnabled(SQL_030).has(SNAPSHOT_TABLE));
  assert.deepEqual(parsePolicies(SQL_030), []);
  for (const role of ['anon', 'authenticated', 'service_role', 'public']) {
    assert.deepEqual(effectivePrivileges(SQL_030, SNAPSHOT_TABLE, role), {}, role);
  }
  const statements = flat(SQL_030);
  for (const name of ['public_stats_compute', 'public_stats_refresh']) {
    assert.ok(
      statements.includes(`REVOKE ALL ON FUNCTION public.${name}() FROM PUBLIC, anon, authenticated, service_role`),
      name,
    );
  }
  // The only grant on a function of this migration is public_stats() to the service role.
  assert.deepEqual(
    statements.filter((s) => /^GRANT .* ON FUNCTION/i.test(s)),
    ['GRANT EXECUTE ON FUNCTION public.public_stats() TO service_role'],
  );
});

test('030 : rempli à l’application, puis rafraîchi une fois par jour par pg_cron', () => {
  const statements = flat(SQL_030);
  const created = statements.findIndex((s) => /^CREATE OR REPLACE FUNCTION public\.public_stats_refresh\(\)/i.test(s));
  const filled = statements.indexOf('SELECT public.public_stats_refresh()');
  const scheduled = statements.indexOf(
    "SELECT cron.schedule('public-stats-refresh', '15 3 * * *', 'SELECT public.public_stats_refresh()')",
  );
  assert.ok(created !== -1 && filled > created, 'the snapshot is filled by the migration');
  assert.ok(scheduled > created, 'the daily job is scheduled by the migration');
  // One job, by name: applying the migration again replaces it.
  assert.equal(statements.filter((s) => /cron\.schedule\(/.test(s)).length, 1);
});
