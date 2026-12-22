const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');
const { renderAdminPage } = require('./helpers/render-admin-page');

// The « Débitages » page of the back office (owner request, 2026-12-22): the
// cutting jobs run between two moments, to the minute, in Casablanca time.

const { casablancaMinute, parseCasablancaMinute, parseDebitageRange, groupDebitages, getDebitages, RUN_LIMIT } =
  loadTsModule('src/lib/admin/debitages.ts');

const ROOT = path.join(__dirname, '..');
const NOW = new Date('2026-12-22T09:45:20.000Z'); // 10:45 in Casablanca

// ─── the range ──────────────────────────────────────────────────────────────

test('une heure saisie est celle de Casablanca, Ramadan compris', () => {
  assert.equal(parseCasablancaMinute('2026-12-22T10:30').toISOString(), '2026-12-22T09:30:00.000Z');
  // During Ramadan Morocco is at UTC+0.
  assert.equal(parseCasablancaMinute('2026-03-01T10:30').toISOString(), '2026-03-01T10:30:00.000Z');
  assert.equal(casablancaMinute(new Date('2026-12-21T23:30:00.000Z')), '2026-12-22T00:30');
  for (const value of ['2026-12-22T00:00', '2026-03-01T00:00', '2026-07-14T23:59']) {
    assert.equal(casablancaMinute(parseCasablancaMinute(value)), value);
  }
});

test('une date impossible ou mal écrite est refusée', () => {
  for (const value of ['', 'x', '2026-02-31T10:00', '2026-12-22T25:00', '2026-12-22T24:00', '2026-12-22', '22/12/2026 10:30']) {
    assert.equal(parseCasablancaMinute(value), null, value);
  }
});

test('la dernière minute est comprise en entier', () => {
  const { status, range } = parseDebitageRange({ du: '2026-12-22T10:30', au: '2026-12-22T11:30' }, NOW);
  assert.equal(status, 'ok');
  assert.equal(range.preset, null);
  assert.equal(range.from.toISOString(), '2026-12-22T09:30:00.000Z');
  assert.equal(range.until.toISOString(), '2026-12-22T10:31:00.000Z');
  // The same minute twice is a range of one minute.
  assert.equal(parseDebitageRange({ du: '2026-12-22T10:30', au: '2026-12-22T10:30' }, NOW).status, 'ok');
});

test('les plages rapides, et aujourd’hui par défaut', () => {
  const fields = (params) => {
    const { du, au, preset } = parseDebitageRange(params, NOW).range;
    return { du, au, preset };
  };
  const today = { du: '2026-12-22T00:00', au: '2026-12-22T10:45', preset: 'aujourdhui' };
  assert.deepEqual(fields({}), today);
  assert.deepEqual(fields({ p: 'n’importe quoi' }), today);
  assert.deepEqual(fields({ p: 'heure' }), { du: '2026-12-22T09:45', au: '2026-12-22T10:45', preset: 'heure' });
  assert.deepEqual(fields({ p: 'hier' }), { du: '2026-12-21T00:00', au: '2026-12-21T23:59', preset: 'hier' });
  // Just after midnight in Casablanca it is still the day before in UTC.
  assert.equal(parseDebitageRange({}, new Date('2026-12-21T23:10:00Z')).range.du, '2026-12-22T00:00');
});

test('une plage incomplète ou à l’envers est signalée, jamais remplacée', () => {
  assert.deepEqual(parseDebitageRange({ du: '2026-12-22T10:30' }, NOW), { status: 'invalid', du: '2026-12-22T10:30', au: '' });
  assert.deepEqual(parseDebitageRange({ du: '2026-12-22T11:30', au: '2026-12-22T10:30' }, NOW), {
    status: 'reversed',
    du: '2026-12-22T11:30',
    au: '2026-12-22T10:30',
  });
});

// ─── the jobs ───────────────────────────────────────────────────────────────

const LIST = [{ name: 'Porte', width: 60, height: 40, quantity: 3 }, { name: 'Fond', width: 80, height: 40, quantity: 1 }];
const run = (id, created_at, overrides = {}) => ({
  id,
  user_id: 'a',
  name: 'Cuisine',
  material: 'mdf',
  sheet_width: 208,
  sheet_height: 278,
  created_at,
  pieces: LIST,
  sheetsUsed: 2,
  wastePercentage: 16.4,
  source: null,
  ...overrides,
});

test('une liste recalculée le même jour est un débitage, avec son dernier calcul', () => {
  const jobs = groupDebitages([run('r3', '2026-12-22T09:40:00Z'), run('r2', '2026-12-22T09:20:00Z'), run('r1', '2026-12-22T09:00:00Z')]);
  assert.deepEqual(jobs, [
    {
      projectId: 'r3',
      userId: 'a',
      name: 'Cuisine',
      lastRunAt: '2026-12-22T09:40:00Z',
      runs: 3,
      pieceCount: 4,
      sheetsUsed: 2,
      wastePercentage: 16.4,
      whatsapp: false,
    },
  ]);
});

test('une autre liste, un autre client ou un autre jour de Casablanca est un autre débitage', () => {
  const jobs = groupDebitages([
    run('other-list', '2026-12-22T09:00:00Z', { pieces: [LIST[0]] }),
    run('other-client', '2026-12-22T09:00:00Z', { user_id: 'b', source: 'whatsapp' }),
    run('after-midnight', '2026-12-21T23:10:00Z'), // 00:10 on the 22nd
    run('before-midnight', '2026-12-21T22:50:00Z'), // 23:50 on the 21st
  ]);
  assert.deepEqual(jobs.map((j) => [j.projectId, j.runs]), [['other-list', 1], ['other-client', 1], ['after-midnight', 1], ['before-midnight', 1]]);
  assert.equal(jobs[1].whatsapp, true);
});

test('un projet sans liste de pièces lisible compte pour lui-même', () => {
  const empty = { pieces: null, sheetsUsed: null, wastePercentage: null };
  const jobs = groupDebitages([run('x', '2026-12-22T09:00:00Z', empty), run('y', '2026-12-22T09:00:00Z', empty)]);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].pieceCount, 0);
  assert.equal(jobs[0].sheetsUsed, null);
});

// ─── the read ───────────────────────────────────────────────────────────────

const RANGE = parseDebitageRange({ du: '2026-12-22T10:30', au: '2026-12-22T11:30' }, NOW).range;

/** Answers each page of `rows` the way `.range(start, end)` would. */
const paged = (rows) => (call) => {
  const [start, end] = call.ops.find(([op]) => op === 'range')[1];
  return rows.slice(start, end + 1);
};

test('getDebitages lit la plage demandée, sans jamais charger les photos', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.projects = paged([run('r2', '2026-12-22T10:00:00Z'), run('r1', '2026-12-22T09:40:00Z')]);
  fake.state.tables.profiles = [{ id: 'a', email: 'a@example.com', full_name: 'Atelier A' }];
  const result = await getDebitages(fake.client, RANGE);
  assert.equal(result.status, 'ok');
  assert.equal(result.debitages.length, 1);
  assert.equal(result.runs, 2);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.clients, { a: { name: 'Atelier A', email: 'a@example.com' } });
  assert.deepEqual(fake.ops('projects', 'gte'), [['created_at', '2026-12-22T09:30:00.000Z']]);
  assert.deepEqual(fake.ops('projects', 'lt'), [['created_at', '2026-12-22T10:31:00.000Z']]);
  const columns = fake.ops('projects', 'select')[0][0].split(', ');
  assert.ok(!columns.includes('options_json'));
  assert.ok(columns.includes('options_json->pieces'));
  assert.deepEqual(fake.ops('profiles', 'in'), [['id', ['a']]]);
});

test('getDebitages : rien dans la plage, aucune recherche de clients', async () => {
  const fake = createFakeSupabase();
  const result = await getDebitages(fake.client, RANGE);
  assert.deepEqual(result, { status: 'ok', debitages: [], clients: {}, runs: 0, truncated: false });
  assert.deepEqual(fake.ops('profiles', 'in'), []);
});

test('getDebitages lit toutes les pages et dit quand il s’arrête avant la fin', async () => {
  const rows = (count) => Array.from({ length: count }, (_, i) => run(`r${i}`, '2026-12-22T10:00:00Z', { pieces: [{ width: i + 1, height: 10 }] }));
  const read = async (count) => {
    const fake = createFakeSupabase();
    fake.state.tables.projects = paged(rows(count));
    const { debitages, truncated } = await getDebitages(fake.client, RANGE);
    return [debitages.length, truncated];
  };
  assert.deepEqual(await read(1200), [1200, false]);
  assert.deepEqual(await read(RUN_LIMIT), [RUN_LIMIT, false]);
  assert.deepEqual(await read(RUN_LIMIT + 1), [RUN_LIMIT, true]);
});

test('getDebitages : une erreur de lecture est une erreur, des noms absents non', async () => {
  const fake = createFakeSupabase();
  const error = console.error;
  console.error = () => {};
  try {
    fake.state.tables.projects = paged([run('r1', '2026-12-22T10:00:00Z')]);
    fake.state.tableErrors.profiles = { message: 'timeout' };
    const result = await getDebitages(fake.client, RANGE);
    assert.equal(result.debitages.length, 1);
    assert.deepEqual(result.clients, {});
    fake.state.tableErrors.projects = { message: 'timeout' };
    assert.deepEqual(await getDebitages(fake.client, RANGE), { status: 'error' });
  } finally {
    console.error = error;
  }
});

// ─── the page ───────────────────────────────────────────────────────────────

test('la page montre les débitages de la plage, le plus récent en premier', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.projects = paged([
    run('r1', '2026-12-22T09:31:00Z'),
    run('r3', '2026-12-22T10:29:00Z', { user_id: 'b', source: 'whatsapp', name: 'WhatsApp 22/12 11:29', pieces: [LIST[1]] }),
  ]);
  fake.state.tables.profiles = [{ id: 'a', email: 'a@example.com', full_name: 'Atelier A' }];
  const { html, tables } = await renderAdminPage('debitages/page.tsx', fake.client, { searchParams: { du: '2026-12-22T10:30', au: '2026-12-22T11:30' } });
  assert.match(html, /value="2026-12-22T10:30"/);
  assert.match(html, /value="2026-12-22T11:30"/);
  assert.equal(tables.length, 1);
  for (const row of tables[0].rows) {
    assert.equal(row.cells.length, tables[0].columns.length);
    assert.equal(row.sort.length, tables[0].columns.length);
  }
  // Casablanca hours, newest first, each opening its project; a client without a profile shows its id.
  assert.match(tables[0].html, /22\/12\/2026 11:29.*22\/12\/2026 10:31/);
  assert.match(tables[0].html, /href="\/admin\/clients\/a\/projets\/r1"/);
  assert.match(tables[0].html, /href="\/admin\/clients\/b"[^>]*>b</);
});

test('la page ne lit rien pour une plage à l’envers, et le dit', async () => {
  const fake = createFakeSupabase();
  const { html, tables } = await renderAdminPage('debitages/page.tsx', fake.client, { searchParams: { du: '2026-12-22T11:30', au: '2026-12-22T10:30' } });
  assert.match(html, /La fin est avant le début/);
  assert.match(html, /value="2026-12-22T11:30"/);
  assert.equal(tables.length, 0);
  assert.equal(fake.state.fromCalls.length, 0);
});

test('la page Débitages est réservée à l’admin et figure dans le menu', () => {
  const page = fs.readFileSync(path.join(ROOT, 'src/app/(site)/admin/(secure)/debitages/page.tsx'), 'utf8');
  assert.match(page, /await requireAdminPage\('\/admin\/debitages'\)/);
  assert.match(page, /export const dynamic = 'force-dynamic'/);
  assert.equal(page.match(/type="datetime-local"/g).length, 1);
  const nav = fs.readFileSync(path.join(ROOT, 'src/app/(site)/admin/(secure)/AdminNav.tsx'), 'utf8');
  assert.match(nav, /href: '\/admin\/debitages', label: 'Débitages'/);
});
