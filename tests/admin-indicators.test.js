const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');
const { splitStatements } = require('./helpers/sql-inspect');
const { renderAdminPage } = require('./helpers/render-admin-page');

// The « Indicateurs » page of the back office (owner request, 2026-12-08):
// sign-ups per day, cutting jobs per day and per client, activation,
// conversion per sign-up month, funnel per provenance. The SQL of migration
// 027 was run on PGlite while written (stub Supabase tables, seeded accounts,
// client roles denied); these tests pin the text the database receives, the
// parse and the figures the page derives.

const { parseIndicators, getIndicators, share, formatShare, jobsPerCutter, dailyTotals, sourceLabel } = loadTsModule(
  'src/lib/admin/indicators.ts'
);

// Shape captured from a PGlite run of admin_indicators().
const SAMPLE = {
  daily: [
    { day: '2026-12-06', signups: 1, reads: 1, jobs: 2, cutters: 2 },
    { day: '2026-12-07', signups: 0, reads: 0, jobs: 1, cutters: 1 },
    { day: '2026-12-08', signups: 0, reads: 0, jobs: 4, cutters: 2 },
  ],
  week: ['2026-12-06', '2026-12-07', '2026-12-08'],
  users: [
    { user_id: '00000000-0000-0000-0000-00000000000a', email: 'a@example.com', name: 'Atelier A', total: 4, days: [1, 1, 2] },
    { user_id: '00000000-0000-0000-0000-00000000000b', email: 'b@example.com', name: null, total: 2, days: [0, 0, 2] },
  ],
  activation: { signups: 3, read_24h: 1, read_ever: 1, plan_24h: 1, plan_ever: 2, paid: 1 },
  cohorts: [
    { month: '2026-10', complete: true, signups: 1, plan_7d: 0, paid_30d: 0 },
    { month: '2026-12', complete: false, signups: 3, plan_7d: 2, paid_30d: 1 },
  ],
  sources: [
    { source: '', signups_d30: 1, plan_d30: 0, paid_d30: 0, signups_total: 2, paid_total: 1 },
    { source: 'whatsapp', signups_d30: 1, plan_d30: 1, paid_d30: 1, signups_total: 2, paid_total: 2 },
  ],
};

// ─── parse ──────────────────────────────────────────────────────────────────

test('parseIndicators accepte la forme renvoyée par admin_indicators', () => {
  const i = parseIndicators(SAMPLE);
  assert.equal(i.daily.length, 3);
  // 027's shape: the figures of 028 are absent and read as null, not 0.
  assert.deepEqual(i.daily[2], { day: '2026-12-08', signups: 0, reads: 0, images: null, waImages: null, credits: null, jobs: 4, cutters: 2 });
  assert.deepEqual(i.week, SAMPLE.week);
  assert.deepEqual(i.users[0], {
    userId: '00000000-0000-0000-0000-00000000000a',
    email: 'a@example.com',
    name: 'Atelier A',
    total: 4,
    days: [1, 1, 2],
    // Before 029 a client's credits are unknown, never a false 0.
    credits: null,
    creditDays: null,
  });
  assert.deepEqual(i.activation, { signups: 3, read24h: 1, readEver: 1, plan24h: 1, planEver: 2, paid: 1 });
  assert.deepEqual(i.cohorts[1], { month: '2026-12', complete: false, signups: 3, plan7d: 2, paid30d: 1 });
  assert.deepEqual(i.sources[1], { source: 'whatsapp', signupsD30: 1, planD30: 1, paidD30: 1, signupsTotal: 2, paidTotal: 2 });
});

test('parseIndicators : une base vide donne des listes vides, pas une erreur', () => {
  const i = parseIndicators({
    ...SAMPLE,
    users: [],
    sources: [],
    activation: { signups: 0, read_24h: 0, read_ever: 0, plan_24h: 0, plan_ever: 0, paid: 0 },
  });
  assert.deepEqual(i.users, []);
  assert.deepEqual(i.sources, []);
});

test('parseIndicators rejette une forme inattendue au lieu de lever', () => {
  const bad = [
    null,
    [],
    'x',
    {},
    { ...SAMPLE, daily: 'non' },
    { ...SAMPLE, daily: [{ ...SAMPLE.daily[0], jobs: 'abc' }] },
    { ...SAMPLE, daily: [{ ...SAMPLE.daily[0], day: '08/12/2026' }] },
    { ...SAMPLE, daily: [{ ...SAMPLE.daily[0], signups: -1 }] },
    { ...SAMPLE, activation: { ...SAMPLE.activation, paid: undefined } },
    { ...SAMPLE, cohorts: [{ ...SAMPLE.cohorts[0], complete: 'oui' }] },
    // A client row with fewer figures than the header has days would shift every column.
    { ...SAMPLE, users: [{ ...SAMPLE.users[0], days: [1, 1] }] },
    { ...SAMPLE, users: [{ ...SAMPLE.users[0], user_id: '' }] },
  ];
  for (const raw of bad) assert.equal(parseIndicators(raw), null, JSON.stringify(raw));
});

// ─── derived figures ────────────────────────────────────────────────────────

test('share : rien à diviser donne null, jamais NaN ni Infinity', () => {
  assert.equal(share(1, 4), 0.25);
  assert.equal(share(0, 4), 0);
  assert.equal(share(3, 0), null);
  assert.equal(share(0, 0), null);
  assert.equal(share(NaN, 4), null);
});

test('formatShare : un pourcentage à la française, « — » sans chiffre', () => {
  assert.equal(formatShare(null), '—');
  assert.equal(formatShare(NaN), '—');
  assert.match(formatShare(0.25), /^25\s%$/u);
  assert.match(formatShare(1 / 3), /^33,3\s%$/u);
  assert.match(formatShare(0), /^0\s%$/u);
});

test('jobsPerCutter : débitages par client qui a débité ce jour-là', () => {
  assert.equal(jobsPerCutter({ jobs: 4, cutters: 2 }), 2);
  assert.equal(jobsPerCutter({ jobs: 3, cutters: 2 }), 1.5);
  assert.equal(jobsPerCutter({ jobs: 0, cutters: 0 }), null);
});

// 028's shape, captured from a PGlite run of 027 then 028.
const SAMPLE_028 = {
  ...SAMPLE,
  daily: [
    { day: '2026-12-06', signups: 1, reads: 1, images: 3, wa_images: 0, credits: 2, jobs: 2, cutters: 2 },
    { day: '2026-12-07', signups: 0, reads: 0, images: 0, wa_images: 1, credits: 0, jobs: 1, cutters: 1 },
    { day: '2026-12-08', signups: 0, reads: 2, images: 6, wa_images: 1, credits: 3, jobs: 4, cutters: 2 },
  ],
};

test('parseIndicators lit les images et les crédits par jour de la migration 028', () => {
  const i = parseIndicators(SAMPLE_028);
  assert.deepEqual(i.daily[2], { day: '2026-12-08', signups: 0, reads: 2, images: 6, waImages: 1, credits: 3, jobs: 4, cutters: 2 });
  assert.equal(parseIndicators({ ...SAMPLE_028, daily: [{ ...SAMPLE_028.daily[0], images: -1 }] }), null);
  assert.equal(parseIndicators({ ...SAMPLE_028, daily: [{ ...SAMPLE_028.daily[0], credits: 'abc' }] }), null);
});

// 029's shape: each client row carries its credits, captured from a PGlite run of 029.
const SAMPLE_029 = {
  ...SAMPLE_028,
  users: [
    { ...SAMPLE.users[0], credits: 5, credit_days: [1, 0, 4] },
    { ...SAMPLE.users[1], credits: 0, credit_days: [0, 0, 0] },
  ],
};

test('parseIndicators lit les crédits consommés par client de la migration 029', () => {
  const i = parseIndicators(SAMPLE_029);
  assert.equal(i.users[0].credits, 5);
  assert.deepEqual(i.users[0].creditDays, [1, 0, 4]);
  assert.equal(i.users[1].credits, 0);
  // A row of credits that does not line up with the days would shift every column.
  assert.equal(parseIndicators({ ...SAMPLE_029, users: [{ ...SAMPLE_029.users[0], credit_days: [1, 4] }] }), null);
  assert.equal(parseIndicators({ ...SAMPLE_029, users: [{ ...SAMPLE_029.users[0], credits: -1 }] }), null);
  assert.equal(parseIndicators({ ...SAMPLE_029, users: [{ ...SAMPLE_029.users[0], credit_days: [1, 'x', 4] }] }), null);
});

test('dailyTotals additionne inscrits, analyses, images, crédits et débitages', () => {
  assert.deepEqual(dailyTotals(parseIndicators(SAMPLE_028).daily), {
    signups: 1,
    reads: 3,
    jobs: 7,
    images: 9,
    waImages: 2,
    credits: 5,
  });
  // Before 028 the new figures have no total, never a false 0.
  assert.deepEqual(dailyTotals(parseIndicators(SAMPLE).daily), {
    signups: 1,
    reads: 1,
    jobs: 7,
    images: null,
    waImages: null,
    credits: null,
  });
  assert.deepEqual(dailyTotals([]), { signups: 0, reads: 0, jobs: 0, images: 0, waImages: 0, credits: 0 });
});

test('sourceLabel : un compte sans étiquette est « Sans provenance », une source inconnue garde son nom', () => {
  assert.equal(sourceLabel(''), 'Sans provenance');
  assert.equal(sourceLabel('whatsapp'), 'WhatsApp');
  // Accounts the bot opens itself (spec 2026-12-19-whatsapp-comptes), apart from the site's sign-ups.
  assert.equal(sourceLabel('whatsapp_bot'), 'Compte créé par le bot WhatsApp');
  assert.equal(sourceLabel('google'), 'Google');
  assert.equal(sourceLabel('salon-casa'), 'salon-casa');
  assert.equal(sourceLabel('constructor'), 'constructor');
});

// ─── read ───────────────────────────────────────────────────────────────────

test('getIndicators : fonction absente donne migration_missing', async () => {
  const fake = createFakeSupabase();
  fake.state.rpcResult = () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
  assert.deepEqual(await getIndicators(fake.client), { status: 'migration_missing' });
});

test('getIndicators : erreur ou réponse illisible donne error', async () => {
  const fake = createFakeSupabase();
  const error = console.error;
  console.error = () => {};
  try {
    fake.state.rpcResult = () => ({ data: null, error: { code: '57014', message: 'timeout' } });
    assert.deepEqual(await getIndicators(fake.client), { status: 'error' });
    fake.state.rpcResult = () => ({ data: { nope: true }, error: null });
    assert.deepEqual(await getIndicators(fake.client), { status: 'error' });
  } finally {
    console.error = error;
  }
});

test('getIndicators : appelle admin_indicators sans argument', async () => {
  const fake = createFakeSupabase();
  fake.state.rpcResult = () => ({ data: SAMPLE, error: null });
  const r = await getIndicators(fake.client);
  assert.equal(r.status, 'ok');
  assert.deepEqual(fake.state.rpcCalls, [{ name: 'admin_indicators', args: undefined }]);
});

// ─── migration text ─────────────────────────────────────────────────────────

const ROOT = path.join(__dirname, '..');
const SQL_027 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/027_admin_indicators.sql'), 'utf8');
const flat = (sql) => splitStatements(sql).map((s) => s.replace(/\s+/g, ' ').trim());
const fn027 = () => flat(SQL_027).find((s) => /CREATE OR REPLACE FUNCTION public\.admin_indicators\(\)/i.test(s));

test('027 : une transaction, SECURITY DEFINER, search_path figé, service_role seul', () => {
  const statements = flat(SQL_027);
  assert.equal(statements[0].toUpperCase(), 'BEGIN');
  assert.equal(statements[statements.length - 1].toUpperCase(), 'COMMIT');
  const fn = fn027();
  assert.ok(fn);
  assert.match(fn, /SECURITY DEFINER/);
  assert.match(fn, /SET search_path = public, pg_temp/);
  assert.match(fn, /LANGUAGE sql/);
  assert.match(fn, /STABLE/);
  assert.ok(statements.includes('REVOKE ALL ON FUNCTION public.admin_indicators() FROM PUBLIC, anon, authenticated'));
  assert.ok(statements.includes('GRANT EXECUTE ON FUNCTION public.admin_indicators() TO service_role'));
  assert.ok(!statements.some((s) => /^GRANT .*admin_indicators.* TO .*(anon|authenticated|public)/i.test(s)));
});

test('027 : lecture seule, aucune autre fonction ni table touchée', () => {
  assert.doesNotMatch(SQL_027, /FUNCTION public\.(add_credits|consume_credit|ensure_profile|handle_new_user|admin_kpis|public_stats)\b/i);
  assert.doesNotMatch(SQL_027, /\b(CREATE|ALTER|DROP) (TABLE|INDEX)\b/i);
  assert.doesNotMatch(fn027(), /\b(INSERT INTO|UPDATE|DELETE FROM)\b/i);
});

test('027 : un paiement est celui que compte admin_kpis, sans les achats remboursés', () => {
  const fn = fn027();
  assert.match(fn, /LIKE 'manual:%' OR t\.stripe_payment_id LIKE 'creem:%' OR t\.stripe_payment_id LIKE 'cs:%'/);
  assert.match(fn, /r\.stripe_payment_id = 'purchase_refund:' \|\| t\.stripe_payment_id/);
});

test('027 : jours de Casablanca, un débitage relancé le même jour compte une fois', () => {
  const fn = fn027();
  assert.match(fn, /\(p\.created_at AT TIME ZONE 'Africa\/Casablanca'\)::date AS day/);
  assert.match(fn, /md5\(\(p\.options_json -> 'pieces'\)::text\)/);
  assert.match(fn, /SELECT DISTINCT p\.user_id/);
  assert.match(fn, /t\.type = 'usage' AND t\.reason = 'vision'/);
  assert.match(fn, /raw_user_meta_data ->> 'signup_source'/);
});

test('027 : les fenêtres annoncées par la page', () => {
  const fn = fn027();
  assert.match(fn, /generate_series\(b\.today - 13, b\.today, interval '1 day'\)/, '14 jours');
  assert.match(fn, /generate_series\(b\.today - 6, b\.today, interval '1 day'\)/, '7 jours');
  assert.match(fn, /LIMIT 25/);
  assert.match(fn, /f\.read_at < f\.created_at \+ interval '24 hours'/);
  assert.match(fn, /f\.plan_at < f\.created_at \+ interval '7 days'/);
  assert.match(fn, /f\.paid_at < f\.created_at \+ interval '30 days'/);
  assert.match(fn, /'complete', mo\.ends_at \+ interval '30 days' <= now\(\)/);
});

const SQL_028 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/028_admin_indicators_images.sql'), 'utf8');
const fn028 = () => flat(SQL_028).find((s) => /CREATE OR REPLACE FUNCTION public\.admin_indicators\(\)/i.test(s));

test('028 : même fonction, mêmes droits, lecture seule', () => {
  const statements = flat(SQL_028);
  assert.equal(statements[0].toUpperCase(), 'BEGIN');
  assert.equal(statements[statements.length - 1].toUpperCase(), 'COMMIT');
  const fn = fn028();
  assert.match(fn, /SECURITY DEFINER/);
  assert.match(fn, /SET search_path = public, pg_temp/);
  assert.ok(statements.includes('REVOKE ALL ON FUNCTION public.admin_indicators() FROM PUBLIC, anon, authenticated'));
  assert.ok(statements.includes('GRANT EXECUTE ON FUNCTION public.admin_indicators() TO service_role'));
  assert.doesNotMatch(SQL_028, /\b(CREATE|ALTER|DROP) (TABLE|INDEX)\b/i);
  assert.doesNotMatch(fn, /\b(INSERT INTO|UPDATE|DELETE FROM)\b/i);
});

test('028 : images comptées comme sheets_read de public_stats, crédits comme admin_kpis', () => {
  const fn = fn028();
  assert.match(fn, /'images', \( SELECT COALESCE\(sum\(g\.reads_used\), 0\) FROM public\.scan_groups g/);
  assert.match(fn, /COALESCE\(\(SELECT min\(g\.created_at\) FROM public\.scan_groups g\), 'infinity'::timestamptz\)/);
  assert.match(fn, /'wa_images', \( SELECT count\(\*\) FROM public\.whatsapp_photo_reads w WHERE w\.status = 'ok'/);
  assert.match(fn, /'credits', \( SELECT COALESCE\(-sum\(t\.amount\), 0\) FROM public\.credit_transactions t WHERE t\.type = 'usage'/);
});

test('028 reprend 027 à l’identique hors des trois chiffres ajoutés', () => {
  const without = (fn) =>
    fn
      .replace(/'images', \(.*?\), 'wa_images', \(.*?\), 'credits', \(.*?d\.day \), /, '')
      .replace(/ -- [^']*?(?= AND)/g, '');
  assert.equal(without(fn028()), without(fn027()));
});

const SQL_029 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/029_admin_indicators_user_credits.sql'), 'utf8');
const fn029 = () => flat(SQL_029).find((s) => /CREATE OR REPLACE FUNCTION public\.admin_indicators\(\)/i.test(s));

test('029 : même fonction, mêmes droits, lecture seule', () => {
  const statements = flat(SQL_029);
  assert.equal(statements[0].toUpperCase(), 'BEGIN');
  assert.equal(statements[statements.length - 1].toUpperCase(), 'COMMIT');
  const fn = fn029();
  assert.match(fn, /SECURITY DEFINER/);
  assert.match(fn, /SET search_path = public, pg_temp/);
  assert.ok(statements.includes('REVOKE ALL ON FUNCTION public.admin_indicators() FROM PUBLIC, anon, authenticated'));
  assert.ok(statements.includes('GRANT EXECUTE ON FUNCTION public.admin_indicators() TO service_role'));
  assert.doesNotMatch(SQL_029, /\b(CREATE|ALTER|DROP) (TABLE|INDEX)\b/i);
  assert.doesNotMatch(fn, /\b(INSERT INTO|UPDATE|DELETE FROM)\b/i);
});

test('029 : les crédits d’un client sont ses lignes usage, comme les crédits par jour', () => {
  const fn = fn029();
  assert.match(fn, /-sum\(t\.amount\) AS credits FROM public\.credit_transactions t, b WHERE t\.type = 'usage'/);
  assert.match(fn, /AND t\.user_id IN \(SELECT bz\.user_id FROM busiest bz\)/);
  assert.match(fn, /'credits', \( SELECT COALESCE\(sum\(uc\.credits\), 0\) FROM user_credit_days uc, b WHERE uc\.user_id = bz\.user_id AND uc\.day >= b\.today - 6 \)/);
  assert.match(fn, /'credit_days', \( SELECT jsonb_agg\( COALESCE\(\(SELECT uc\.credits FROM user_credit_days uc WHERE uc\.user_id = bz\.user_id AND uc\.day = w\.day\), 0\) ORDER BY w\.day \) FROM week w \)/);
});

test('029 reprend 028 à l’identique hors des crédits par client', () => {
  const without029 = fn029()
    .replace(/ -- Credits used per busiest client.*?\), months AS/, ' months AS')
    .replace(/, 'credits', \( SELECT COALESCE\(sum\(uc\.credits\).*?FROM week w \)(?= \) ORDER BY bz\.total)/, '');
  assert.equal(without029, fn028());
});

// ─── page ───────────────────────────────────────────────────────────────────

test('le back office s’affiche de gauche à droite, même quand le site est en arabe', () => {
  const layout = fs.readFileSync(path.join(ROOT, 'src/app/(site)/admin/(secure)/layout.tsx'), 'utf8');
  assert.match(layout, /<div dir="ltr" lang="fr" className="min-h-screen/);
});

test('la colonne des analyses dit ce qu’elle compte, à côté des images et des crédits', () => {
  const page = fs.readFileSync(path.join(ROOT, 'src/app/(site)/admin/(secure)/indicateurs/page.tsx'), 'utf8');
  assert.doesNotMatch(page, /Photos lues/);
  assert.match(page, /label: 'Analyses photo', align: 'end' \},\s*\{ label: 'Images lues', align: 'end' \},\s*\{ label: 'Crédits consommés', align: 'end' \}/);
  assert.match(page, /dash\(row\.reads\),\s*<Images key="images" site=\{row\.images\} whatsapp=\{row\.waImages\} \/>,\s*dash\(row\.credits\),/);
});

test('le tableau par client montre les crédits du jour en gris et le total des 7 jours', () => {
  const page = fs.readFileSync(path.join(ROOT, 'src/app/(site)/admin/(secure)/indicateurs/page.tsx'), 'utf8');
  assert.match(page, /<DayCredits credits=\{user\.creditDays\?\.\[index\] \?\? null\} \/>/);
  assert.match(page, /\{ label: 'Crédits 7 j', align: 'end' \}/);
  assert.match(page, /\{dash\(user\.credits\)\}/);
  assert.match(page, /empty="Aucun débitage sur les 7 derniers jours\."/);
});

test('tous les tableaux des pages Indicateurs et Vue d’ensemble se trient', () => {
  for (const [file, count] of [['indicateurs/page.tsx', 4], ['page.tsx', 1]]) {
    const page = fs.readFileSync(path.join(ROOT, 'src/app/(site)/admin/(secure)', file), 'utf8');
    assert.doesNotMatch(page, /<table/, file);
    assert.equal(page.match(/<SortableTable/g).length, count, file);
  }
});

test('les pages rendent autant de cellules et de clés de tri que de colonnes, total en dernier', async () => {
  const fake = createFakeSupabase();
  fake.state.rpcResult = () => ({ data: SAMPLE_029, error: null });
  const { tables } = await renderAdminPage('indicateurs/page.tsx', fake.client);
  assert.equal(tables.length, 4);
  for (const { columns, rows, footer } of tables) {
    assert.equal(new Set(columns.map((c) => c.label)).size, columns.length, 'un libellé par colonne');
    for (const row of rows) {
      assert.equal(row.cells.length, columns.length);
      assert.equal(row.sort.length, columns.length);
    }
    if (footer) assert.equal(footer.length, columns.length);
  }
  const [daily, clients, cohorts] = tables;
  // Newest first, as before the sort existed; today's row keeps its background.
  const { html } = daily;
  assert.ok(html.indexOf('08/12') < html.indexOf('07/12') && html.indexOf('07/12') < html.indexOf('06/12'));
  assert.match(html, /<tr class="bg-white\/\[0\.03\]"><td[^>]*><span>mar\. 08\/12/);
  assert.match(html, /<\/tbody><tfoot>.*Total 14 j/);
  assert.match(html, /aria-sort="descending"/);
  // Images: the site's and WhatsApp's together.
  assert.deepEqual(daily.rows.map((row) => row.sort[3]), [3, 1, 7]);
  assert.deepEqual(clients.rows[0].sort, ['Atelier A', 1, 1, 2, 4, 4, 5]);
  assert.deepEqual(cohorts.rows[1].sort, ['2026-12', 3, 2, 1]);
});

test('la page Indicateurs est réservée à l’admin et figure dans le menu', () => {
  const page = fs.readFileSync(path.join(ROOT, 'src/app/(site)/admin/(secure)/indicateurs/page.tsx'), 'utf8');
  assert.match(page, /await requireAdminPage\('\/admin\/indicateurs'\)/);
  assert.match(page, /export const dynamic = 'force-dynamic'/);
  assert.match(page, /<MigrationBanner migration="027" \/>/);
  const nav = fs.readFileSync(path.join(ROOT, 'src/app/(site)/admin/(secure)/AdminNav.tsx'), 'utf8');
  assert.match(nav, /href: '\/admin\/indicateurs', label: 'Indicateurs'/);
});
