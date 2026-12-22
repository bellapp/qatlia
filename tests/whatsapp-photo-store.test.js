const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// The photo reads table (migration 019): one successful read per WhatsApp
// number, a cap on failures and on the day's reads, links that expire.
// The fake records filters without applying them: each test seeds what each
// query should find, told apart by the operations it recorded.

const store = loadTsModule('src/lib/whatsapp/photo-store.ts');
const { reservePhotoRead, completePhotoRead, failPhotoRead, openPhotoDraft, newPhotoCode } = store;

const WA = '212600000001';
const NOW = new Date('2026-11-19T12:00:00Z');
const MIN = 60 * 1000;
const TABLE = 'whatsapp_photo_reads';
/** Account mode (spec 2026-12-19-whatsapp-comptes), see below. */
const ACCOUNT = { account: { profileName: 'Smal' } };

const has = (call, op, ...args) => call.ops.some(([o, a]) => o === op && args.every((arg, i) => JSON.stringify(a[i]) === JSON.stringify(arg)));

/** Seeds the four reservation queries: current read, failures, day's reads, insert. */
function seed(fake, { current = [], failures = [], today = [], inserted = { id: 'r1' } } = {}) {
  fake.state.tables[TABLE] = (call) => {
    if (has(call, 'insert')) return inserted;
    if (has(call, 'update')) return null;
    if (has(call, 'in', 'status', ['reading', 'ok'])) return current;
    if (has(call, 'eq', 'status', 'failed')) return failures;
    return today;
  };
}
const ids = (n) => Array.from({ length: n }, (_, i) => ({ id: `x${i}` }));
/** The updates other than the purge of expired reads every reservation runs. */
const PURGE = { pieces: null, sheet: null, summary: null };
const updates = (fake) => fake.ops(TABLE, 'update').map(([row]) => row).filter((row) => JSON.stringify(row) !== JSON.stringify(PURGE));
const purges = (fake) => fake.state.fromCalls.filter((c) => has(c, 'update', PURGE));
const inserts = (fake) => fake.ops(TABLE, 'insert').map(([row]) => row);

test('a first photo is reserved as a reading row', async () => {
  const fake = createFakeSupabase();
  seed(fake);
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'reserved', id: 'r1' });
  assert.deepEqual(inserts(fake), [{ wa_id: WA, status: 'reading' }]);
});

test('a cap of 0 turns the feature off without a query', async () => {
  const fake = createFakeSupabase();
  seed(fake);
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 0), { status: 'daily_cap' });
  assert.equal(fake.state.fromCalls.length, 0);
});

test('a number already served gets its code back, or null once expired', async () => {
  const fake = createFakeSupabase();
  seed(fake, { current: [{ id: 'r0', status: 'ok', code: 'abcdefghjk', expires_at: new Date(NOW.getTime() + MIN).toISOString(), created_at: NOW.toISOString() }] });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'already', code: 'abcdefghjk' });
  seed(fake, { current: [{ id: 'r0', status: 'ok', code: 'abcdefghjk', expires_at: new Date(NOW.getTime() - MIN).toISOString(), created_at: NOW.toISOString() }] });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'already', code: null });
  assert.equal(inserts(fake).length, 0);
});

// رضوان, 08/12/2026: he typed « 18 باب 77/65 », got his plan, then sent a
// photo and was told « الورقة الأولى ديالك تقرات »: he had sent no sheet.
test('a number served from typed measurements: the reservation says so', async () => {
  const fake = createFakeSupabase();
  const valid = new Date(NOW.getTime() + MIN).toISOString();
  seed(fake, { current: [{ id: 'r0', status: 'ok', code: 'abcdefghjk', expires_at: valid, created_at: NOW.toISOString(), summary: { pieceCount: 18, typed: true } }] });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'already', code: 'abcdefghjk', typed: true });
  seed(fake, { current: [{ id: 'r0', status: 'ok', code: 'abcdefghjk', expires_at: valid, created_at: NOW.toISOString(), summary: { pieceCount: 18 } }] });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'already', code: 'abcdefghjk' });
});

test('a read running for less than 2 minutes : busy', async () => {
  const fake = createFakeSupabase();
  seed(fake, { current: [{ id: 'r0', status: 'reading', code: null, expires_at: null, created_at: new Date(NOW.getTime() - MIN).toISOString() }] });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'busy' });
  assert.equal(inserts(fake).length, 0);
});

test('a read stuck for more than 2 minutes is marked failed, and a new one reserved', async () => {
  const fake = createFakeSupabase();
  seed(fake, { current: [{ id: 'r0', status: 'reading', code: null, expires_at: null, created_at: new Date(NOW.getTime() - 3 * MIN).toISOString() }] });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'reserved', id: 'r1' });
  assert.deepEqual(updates(fake), [{ status: 'failed' }]);
});

test('3 failures in 24 hours : too_many_failures, nothing inserted', async () => {
  const fake = createFakeSupabase();
  seed(fake, { failures: ids(3) });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'too_many_failures' });
  assert.equal(inserts(fake).length, 0);
  seed(fake, { failures: ids(2) });
  assert.equal((await reservePhotoRead(fake.client, WA, NOW, 300)).status, 'reserved');
});

// The owner, 05/12/2026: a drawing is answered « type your pieces here ». A
// carpenter with 3 drawings of his caissons must not then find his typed list
// refused as « too many failures ». A typed list calls no model: the failed
// photos of the day never stop it (20/12/2026: the photos refused are told to
// type their measurements).
test('a typed list is never blocked by the failed photos of the day', async () => {
  for (const options of [{ typed: true }, { ...ACCOUNT, typed: true }]) {
    const fake = createFakeSupabase();
    (options.account ? seedAccount : seed)(fake, { failures: ids(3) });
    assert.equal((await reservePhotoRead(fake.client, WA, NOW, 300, options)).status, 'reserved');
  }
});

// mohammed, 20/12/2026: three drawings of his dressing at 15:20, answered
// « type the pieces »; at 20:41 the photo of his real sheet was never read
// (« too many failures »), and the one at 20:43 got no answer at all.
test('drawings and furniture photos answered « type the pieces » never shut the photo read', async () => {
  const day = [
    { id: 'x0', notAList: 'drawing' },
    { id: 'x1', notAList: 'drawing' },
    { id: 'x2', notAList: 'furniture' },
    { id: 'x3', notAList: null },
  ];
  for (const options of [{}, ACCOUNT]) {
    const fake = createFakeSupabase();
    (options.account ? seedAccount : seed)(fake, { failures: day });
    assert.equal((await reservePhotoRead(fake.client, WA, NOW, 300, options)).status, 'reserved');
    const failuresCall = fake.state.fromCalls.find((c) => has(c, 'eq', 'status', 'failed'));
    assert.ok(has(failuresCall, 'select', 'id, created_at, notAList:summary->details->>notAList'), 'reads when and why each read failed');
    assert.ok(has(failuresCall, 'limit', store.MAX_FAILED_READS_WITH_DRAWINGS_PER_DAY));
  }
});

test('3 sheets unreadable or other images still shut the photo read for the day', async () => {
  const other = [{ id: 'x0', notAList: 'other' }, { id: 'x1', notAList: null }, { id: 'x2', notAList: 'other' }];
  for (const options of [{}, ACCOUNT]) {
    const fake = createFakeSupabase();
    (options.account ? seedAccount : seed)(fake, { failures: other });
    assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300, options), { status: 'too_many_failures' });
  }
});

// Each drawing still costs a read and a look at the picture: a ceiling stays.
test('8 failed reads of any kind in 24 hours shut the photo read', async () => {
  assert.equal(store.MAX_FAILED_READS_WITH_DRAWINGS_PER_DAY, 8);
  const drawings = Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, notAList: 'drawing' }));
  for (const options of [{}, ACCOUNT]) {
    const fake = createFakeSupabase();
    (options.account ? seedAccount : seed)(fake, { failures: drawings });
    assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300, options), { status: 'too_many_failures' });
    (options.account ? seedAccount : seed)(fake, { failures: drawings.slice(1) });
    assert.equal((await reservePhotoRead(fake.client, WA, NOW, 300, options)).status, 'reserved');
  }
});

test('the day has reached the cap : daily_cap', async () => {
  const fake = createFakeSupabase();
  seed(fake, { today: ids(5) });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 5), { status: 'daily_cap' });
  seed(fake, { today: ids(4) });
  assert.equal((await reservePhotoRead(fake.client, WA, NOW, 5)).status, 'reserved');
});

test('a concurrent read wins the insert (unique violation) : busy', async () => {
  const fake = createFakeSupabase();
  seed(fake);
  fake.state.tableErrors[TABLE] = (call) => (has(call, 'insert') ? { code: '23505', message: 'duplicate' } : null);
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'busy' });
});

test('migration 019 missing : unavailable, never the 016 error', async () => {
  for (const code of ['PGRST205', '42P01']) {
    const fake = createFakeSupabase();
    fake.state.tableErrors[TABLE] = { code, message: 'missing' };
    assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300), { status: 'unavailable' });
  }
});

test('another database error is thrown', async () => {
  const fake = createFakeSupabase();
  fake.state.tableErrors[TABLE] = { code: 'XX000', message: 'down' };
  await assert.rejects(() => reservePhotoRead(fake.client, WA, NOW, 300));
});

test('completing writes ok, the code, the result and a 24-hour expiry', async () => {
  const fake = createFakeSupabase();
  const summary = { pieceCount: 2, lineCount: 1, sheetsUsed: 1, wastePercent: 90, sheet: { height: 278, width: 208 }, unplaced: 0 };
  const pieces = [{ name: '', height: 50, width: 40, quantity: 2 }];
  await completePhotoRead(fake.client, 'r1', { code: 'abcdefghjk', pieces, sheet: null, summary, now: NOW });
  assert.deepEqual(updates(fake), [
    {
      status: 'ok',
      code: 'abcdefghjk',
      pieces,
      sheet: null,
      summary,
      expires_at: new Date(NOW.getTime() + 24 * 60 * MIN).toISOString(),
    },
  ]);
  assert.ok(has(fake.state.fromCalls[0], 'eq', 'id', 'r1'));
});

test('failing marks the row failed', async () => {
  const fake = createFakeSupabase();
  await failPhotoRead(fake.client, 'r1');
  assert.deepEqual(updates(fake), [{ status: 'failed' }]);
  assert.ok(has(fake.state.fromCalls[0], 'eq', 'id', 'r1'));
});

// The platform logs are kept only for minutes: why a read failed stays with its row.
test('failing with details keeps them with the reason, for debugging', async () => {
  const fake = createFakeSupabase();
  const details = { attempt: 'again', mediaId: 'M1', read: { category: 'timeout', model: 'google/gemini-3.8-flash', ms: 150000 } };
  await failPhotoRead(fake.client, 'r1', { reason: 'read timeout', ms: 151000, details });
  assert.deepEqual(updates(fake), [{ status: 'failed', summary: { failure: 'read timeout', ms: 151000, details } }]);
});

test('failing with a reason keeps the reason and the time taken', async () => {
  const fake = createFakeSupabase();
  await failPhotoRead(fake.client, 'r1', { reason: 'read error 0', ms: 41000 });
  assert.deepEqual(updates(fake), [{ status: 'failed', summary: { failure: 'read error 0', ms: 41000 } }]);
});

const row = (over = {}) => ({
  id: 'r1',
  pieces: [{ name: '', height: 50, width: 40, quantity: 2 }],
  summary: { sheet: { height: 278, width: 208 } },
  expires_at: new Date(NOW.getTime() + MIN).toISOString(),
  opened_at: null,
  ...over,
});

test('opening a valid link returns the pieces and the panel used, and marks the first opening', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = (call) => (has(call, 'update') ? null : row());
  assert.deepEqual(await openPhotoDraft(fake.client, 'abcdefghjk', NOW), {
    pieces: [{ name: '', height: 50, width: 40, quantity: 2 }],
    sheet: { height: 278, width: 208 },
  });
  assert.deepEqual(updates(fake), [{ opened_at: NOW.toISOString() }]);
});

test('a second opening does not touch opened_at', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = (call) => (has(call, 'update') ? null : row({ opened_at: NOW.toISOString() }));
  await openPhotoDraft(fake.client, 'abcdefghjk', NOW);
  assert.equal(updates(fake).length, 0);
});

test('an expired link : expired, and its content is purged', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = (call) => (has(call, 'update') ? null : row({ expires_at: new Date(NOW.getTime() - MIN).toISOString() }));
  assert.equal(await openPhotoDraft(fake.client, 'abcdefghjk', NOW), 'expired');
  assert.deepEqual(fake.ops(TABLE, 'update').map(([r]) => r), [PURGE]);
  fake.state.tables[TABLE] = (call) => (has(call, 'update') ? null : row({ pieces: null, summary: null }));
  assert.equal(await openPhotoDraft(fake.client, 'abcdefghjk', NOW), 'expired');
});

test('an unknown code, or a missing table : null', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = null;
  assert.equal(await openPhotoDraft(fake.client, 'abcdefghjk', NOW), null);
  fake.state.tableErrors[TABLE] = { code: 'PGRST205', message: 'missing' };
  assert.equal(await openPhotoDraft(fake.client, 'abcdefghjk', NOW), null);
});

test('codes are 10 characters of the unambiguous alphabet, and do not repeat', () => {
  const codes = new Set();
  for (let i = 0; i < 1000; i += 1) {
    const code = newPhotoCode();
    assert.match(code, /^[a-km-z2-9]{10}$/);
    assert.ok(!/[lo01]/.test(code));
    codes.add(code);
  }
  assert.equal(codes.size, 1000);
});

test('every reservation purges the content of expired reads, so it does not outlive its 24 hours', async () => {
  const fake = createFakeSupabase();
  seed(fake);
  await reservePhotoRead(fake.client, WA, NOW, 300);
  const [purge] = purges(fake);
  assert.ok(purge, 'a purge update');
  assert.ok(has(purge, 'lt', 'expires_at', NOW.toISOString()));
  assert.ok(has(purge, 'not', 'pieces', 'is', null));
});

test('a failing purge does not block the reservation', async () => {
  const fake = createFakeSupabase();
  seed(fake);
  fake.state.tableErrors[TABLE] = (call) => (has(call, 'update', PURGE) ? { code: 'XX000', message: 'down' } : null);
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await reservePhotoRead(fake.client, WA, NOW, 300)).status, 'reserved');
  } finally {
    console.error = original;
  }
});

test('opening without markOpened (a link preview) leaves opened_at alone', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = (call) => (has(call, 'update') ? null : row());
  const draft = await openPhotoDraft(fake.client, 'abcdefghjk', NOW, { markOpened: false });
  assert.equal(draft.pieces.length, 1);
  assert.equal(updates(fake).length, 0);
});

test('the 24-hour boundary: a link a minute before its end opens, a minute after it is expired', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = (call) => (has(call, 'update') ? null : row({ expires_at: new Date(NOW.getTime() + MIN).toISOString() }));
  assert.notEqual(await openPhotoDraft(fake.client, 'abcdefghjk', NOW), 'expired');
  fake.state.tables[TABLE] = (call) => (has(call, 'update') ? null : row({ expires_at: new Date(NOW.getTime() - MIN).toISOString() }));
  assert.equal(await openPhotoDraft(fake.client, 'abcdefghjk', NOW), 'expired');
  assert.equal(loadTsModule('src/lib/whatsapp/photo-store.ts').PHOTO_READ_TTL_HOURS, 24);
});

// The assistant is told of the sheet a number sent (anas, 21/11/2026): the
// latest read that went through, its piece count, and its code while valid.
test('latestPhotoRead gives the last read sheet of a number: pieces, and the code while the link is valid', async () => {
  const { latestPhotoRead } = store;
  const fake = createFakeSupabase();
  const row = { code: 'abcdefghjk', expires_at: new Date(NOW.getTime() + MIN).toISOString(), summary: { pieceCount: 44 } };
  fake.state.tables[TABLE] = [row];
  assert.deepEqual(await latestPhotoRead(fake.client, WA, NOW), { pieceCount: 44, code: 'abcdefghjk' });
  const call = fake.state.fromCalls[0];
  assert.ok(has(call, 'eq', 'wa_id', WA));
  assert.ok(has(call, 'eq', 'status', 'ok'));

  fake.state.tables[TABLE] = [{ ...row, expires_at: new Date(NOW.getTime() - MIN).toISOString() }];
  assert.deepEqual(await latestPhotoRead(fake.client, WA, NOW), { pieceCount: 44, code: null });

  fake.state.tables[TABLE] = [];
  assert.equal(await latestPhotoRead(fake.client, WA, NOW), null);
});

// cc (11/12/2026) asked how many metres of edge banding his 81 pieces take.
test('latestPhotoRead gives the edge banding of the read in metres, quantities counted; unknown once the pieces are purged', async () => {
  const { latestPhotoRead, edgeLengthM } = store;
  const pieces = [
    // 2 × (60 + 60) = 240 cm along the height.
    { name: '', height: 60, width: 40, quantity: 2, edges: { left: true, right: true } },
    // 1 × 80 cm along the width, top only.
    { name: '', height: 50, width: 80, quantity: 1, edges: { top: true } },
    { name: '', height: 30, width: 30, quantity: 5 },
  ];
  assert.equal(edgeLengthM(pieces), 3.2);
  const fake = createFakeSupabase();
  const row = { code: 'abcdefghjk', expires_at: new Date(NOW.getTime() + MIN).toISOString(), summary: { pieceCount: 8 }, pieces };
  fake.state.tables[TABLE] = [row];
  assert.deepEqual(await latestPhotoRead(fake.client, WA, NOW), { pieceCount: 8, code: 'abcdefghjk', edgeMeters: 3.2 });
  fake.state.tables[TABLE] = [{ ...row, pieces: null }];
  assert.deepEqual(await latestPhotoRead(fake.client, WA, NOW), { pieceCount: 8, code: 'abcdefghjk' });
});

// « Pdf » typed (الرزاق, 21/12/2026): the read whose plan is sent, expired or
// not (sendPlanPdf says so when it is).
test('latestReadId: the id of the last read sheet of a number, null when none', async () => {
  const { latestReadId } = store;
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = [{ id: 'r7' }];
  assert.equal(await latestReadId(fake.client, WA), 'r7');
  const call = fake.state.fromCalls[0];
  assert.ok(has(call, 'eq', 'wa_id', WA));
  assert.ok(has(call, 'eq', 'status', 'ok'));
  assert.ok(has(call, 'order', 'created_at', { ascending: false }));

  fake.state.tables[TABLE] = [];
  assert.equal(await latestReadId(fake.client, WA), null);
});

// 23/11/2026: a voice note sent while the photo was being read was answered
// « take your sheet in photo », one second after the plan went out. The
// webhook asks whether a read of this number is running before answering.
test('photoReadRunning: a reading row of this number younger than 2 minutes', async () => {
  const { photoReadRunning } = store;
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = [{ id: 'r0' }];
  assert.equal(await photoReadRunning(fake.client, WA, NOW), true);
  const call = fake.state.fromCalls[0];
  assert.ok(has(call, 'eq', 'wa_id', WA));
  assert.ok(has(call, 'eq', 'status', 'reading'));
  assert.ok(has(call, 'gt', 'created_at', new Date(NOW.getTime() - 2 * MIN).toISOString()));

  fake.state.tables[TABLE] = [];
  assert.equal(await photoReadRunning(fake.client, WA, NOW), false);
});

// A panel size typed after the plan (A, Jawad, omarhabbas535, 05–07/12/2026:
// « Paneau 130/280 », then « بدليه نتا »): the same pieces are planned again
// on that panel. The stored read gives its pieces and the panel it was planned on.
test('plannedPhotoRead: the pieces and panel of the number\'s read, while its link is valid', async () => {
  const { plannedPhotoRead } = store;
  const fake = createFakeSupabase();
  const pieces = [{ name: '', height: 100, width: 100, quantity: 4 }];
  const valid = {
    id: 'r0',
    code: 'abcdefghjk',
    expires_at: new Date(NOW.getTime() + MIN).toISOString(),
    pieces,
    summary: { pieceCount: 4, sheet: { height: 278, width: 208 } },
  };
  fake.state.tables[TABLE] = [valid];
  assert.deepEqual(await plannedPhotoRead(fake.client, WA, NOW), {
    id: 'r0',
    code: 'abcdefghjk',
    pieces,
    panel: { height: 278, width: 208 },
    stated: null,
    typed: false,
    // No known start: the read counts as old (follow-up.ts merges nothing into it).
    createdAt: new Date(0),
    // The plan's summary: the same plan can be sent again (account mode).
    summary: { pieceCount: 4, sheet: { height: 278, width: 208 } },
  });
  const call = fake.state.fromCalls[0];
  assert.ok(has(call, 'eq', 'wa_id', WA));
  assert.ok(has(call, 'eq', 'status', 'ok'));

  // For a list sent soon after the plan (follow-up.ts): when the read began,
  // the panel it was given, and whether it was typed.
  const began = new Date(NOW.getTime() - 7 * MIN);
  fake.state.tables[TABLE] = [
    { ...valid, created_at: began.toISOString(), sheet: { height: 280, width: 122 }, summary: { pieceCount: 4, sheet: { height: 280, width: 122 }, typed: true } },
  ];
  const given = await plannedPhotoRead(fake.client, WA, NOW);
  assert.deepEqual(given.createdAt, began);
  assert.deepEqual(given.stated, { height: 280, width: 122 });
  assert.equal(given.typed, true);

  for (const gone of [
    { ...valid, expires_at: new Date(NOW.getTime() - MIN).toISOString() },
    { ...valid, pieces: null },
    { ...valid, summary: { pieceCount: 4 } },
    { ...valid, code: null },
  ]) {
    fake.state.tables[TABLE] = [gone];
    assert.equal(await plannedPhotoRead(fake.client, WA, NOW), null);
  }
  fake.state.tables[TABLE] = [];
  assert.equal(await plannedPhotoRead(fake.client, WA, NOW), null);
});

test('replanPhotoRead: a new code, panel and summary on the same read, its expiry kept, the old picture removed', async () => {
  const { replanPhotoRead } = store;
  const fake = createFakeSupabase();
  const removed = [];
  fake.client.storage = { from: (bucket) => ({ remove: async (paths) => (removed.push({ bucket, paths }), { data: [], error: null }) }) };
  fake.state.tables[TABLE] = [{ id: 'r0' }];
  const summary = { pieceCount: 4, lineCount: 1, sheetsUsed: 2, wastePercent: 30, sheet: { height: 280, width: 122 }, unplaced: 0 };
  const changed = await replanPhotoRead(fake.client, 'r0', {
    previousCode: 'abcdefghjk',
    code: 'n3wcode789',
    sheet: { height: 280, width: 122 },
    summary,
  });
  assert.equal(changed, true);
  const [update] = fake.ops(TABLE, 'update').map(([row]) => row);
  assert.deepEqual(update, { code: 'n3wcode789', sheet: { height: 280, width: 122 }, summary });
  const call = fake.state.fromCalls[0];
  assert.ok(has(call, 'eq', 'id', 'r0'));
  // Only if the read still has the code the plan was made from: two panels typed at once change it once.
  assert.ok(has(call, 'eq', 'code', 'abcdefghjk'));
  // Its plan to print too (plan-pdf-store.ts, 20/12/2026).
  assert.deepEqual(removed, [
    { bucket: 'whatsapp-plans', paths: ['abcdefghjk.jpg'] },
    { bucket: 'whatsapp-pdfs', paths: ['abcdefghjk.pdf'] },
  ]);

  // The read changed meanwhile: nothing updated, nothing removed.
  const other = createFakeSupabase();
  const otherRemoved = [];
  other.client.storage = { from: () => ({ remove: async (paths) => (otherRemoved.push(paths), { data: [], error: null }) }) };
  other.state.tables[TABLE] = [];
  assert.equal(
    await replanPhotoRead(other.client, 'r0', { previousCode: 'abcdefghjk', code: 'n3wcode789', sheet: { height: 280, width: 122 }, summary }),
    false,
  );
  assert.deepEqual(otherRemoved, []);
});

// A list sent soon after the plan (src/lib/whatsapp/follow-up.ts): the same
// read takes the merged pieces; the panel may be none (a standard one is taken).
test('replanPhotoRead with pieces: the read takes them, with its new code and summary', async () => {
  const { replanPhotoRead } = store;
  const fake = createFakeSupabase();
  fake.client.storage = { from: () => ({ remove: async () => ({ data: [], error: null }) }) };
  fake.state.tables[TABLE] = [{ id: 'r0' }];
  const pieces = [{ name: '', height: 100, width: 100, quantity: 4 }, { name: '', height: 90, width: 50, quantity: 1 }];
  const summary = { pieceCount: 5, lineCount: 2, sheetsUsed: 1, wastePercent: 30, sheet: { height: 278, width: 208 }, unplaced: 0 };
  assert.equal(await replanPhotoRead(fake.client, 'r0', { previousCode: 'abcdefghjk', code: 'n3wcode789', sheet: null, summary, pieces }), true);
  const [update] = fake.ops(TABLE, 'update').map(([row]) => row);
  assert.deepEqual(update, { code: 'n3wcode789', sheet: null, summary, pieces });
});

// One more sheet for someone in a hurry (src/lib/whatsapp/urgent.ts).
test('servedRead: the number\'s read whatever its age; replacePhotoRead: another sheet in its place, 24 hours of its own', async () => {
  const { servedRead, replacePhotoRead } = store;
  const fake = createFakeSupabase();
  const removed = [];
  fake.client.storage = { from: () => ({ remove: async (paths) => (removed.push(...paths), { data: [], error: null }) }) };
  fake.state.tables[TABLE] = [{ id: 'r0', code: 'abcdefghjk' }];
  assert.deepEqual(await servedRead(fake.client, WA), { id: 'r0', code: 'abcdefghjk' });
  assert.ok(has(fake.state.fromCalls[0], 'eq', 'status', 'ok'));

  const pieces = [{ name: '', height: 53, width: 111.7, quantity: 4 }];
  const summary = { pieceCount: 4, lineCount: 1, sheetsUsed: 1, wastePercent: 30, sheet: { height: 278, width: 208 }, unplaced: 0 };
  const change = { previousCode: 'abcdefghjk', code: 'n3wcode789', sheet: null, summary, pieces, now: NOW };
  assert.equal(await replacePhotoRead(fake.client, 'r0', change), true);
  const [update] = fake.ops(TABLE, 'update').map(([row]) => row);
  assert.deepEqual(update, {
    code: 'n3wcode789', pieces, sheet: null, summary, opened_at: null,
    created_at: NOW.toISOString(),
    expires_at: new Date(NOW.getTime() + 24 * 60 * 60 * 1000).toISOString(),
  });
  assert.deepEqual(removed, ['abcdefghjk.jpg', 'abcdefghjk.pdf']);

  const none = createFakeSupabase();
  none.state.tables[TABLE] = [];
  assert.equal(await servedRead(none.client, WA), null);
  assert.equal(await replacePhotoRead(none.client, 'r0', change), false);
});

// A stored plan picture (src/lib/whatsapp/plan-picture-store.ts) goes with its
// read: the purge of expired reads removes the files of their codes.
test('the purge of expired reads removes their stored plan pictures', async () => {
  const fake = createFakeSupabase();
  const removed = [];
  fake.client.storage = { from: (bucket) => ({ remove: async (paths) => (removed.push({ bucket, paths }), { data: [], error: null }) }) };
  fake.state.tables[TABLE] = (call) => {
    if (has(call, 'update', PURGE)) return [{ code: 'abcdefghjk' }, { code: null }];
    if (has(call, 'insert')) return { id: 'r1' };
    return [];
  };
  await reservePhotoRead(fake.client, WA, NOW, 300);
  assert.deepEqual(removed, [
    { bucket: 'whatsapp-plans', paths: ['abcdefghjk.jpg'] },
    { bucket: 'whatsapp-pdfs', paths: ['abcdefghjk.pdf'] },
  ]);
});

// 11/12/2026: the piece list proposed from a drawing waits 24 h for its « ✅ »
// (src/lib/whatsapp/drawing-answer.ts), kept with the read that failed.
test('latestDrawingProposal: the newest failed read of the day, when it holds a proposal', async () => {
  const { latestDrawingProposal } = store;
  const pieces = [{ name: 'الجناب', height: 80, width: 56, quantity: 2 }];
  const at = new Date(NOW.getTime() - 10 * MIN).toISOString();
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = () => [{ created_at: at, summary: { failure: 'x', details: { notAList: 'drawing', proposal: pieces } } }];
  assert.deepEqual(await latestDrawingProposal(fake.client, WA, NOW), { pieces, at: new Date(at) });
  const call = fake.state.fromCalls[0];
  assert.ok(has(call, 'eq', 'wa_id', WA));
  assert.ok(has(call, 'eq', 'status', 'failed'));
  assert.ok(has(call, 'gte', 'created_at', new Date(NOW.getTime() - 24 * 60 * MIN).toISOString()));
  assert.ok(has(call, 'order', 'created_at', { ascending: false }));
  assert.ok(has(call, 'limit', 1));

  fake.state.tables[TABLE] = () => [{ created_at: at, summary: { failure: 'x', details: { notAList: 'other' } } }];
  assert.equal(await latestDrawingProposal(fake.client, WA, NOW), null);
  fake.state.tables[TABLE] = () => [];
  assert.equal(await latestDrawingProposal(fake.client, WA, NOW), null);
});

// Account mode (spec 2026-12-19-whatsapp-comptes): a number with an account
// sends as many sheets as its credits pay for. No « already », no « busy ».
// ACCOUNT is declared at the top: the tests of the failures cap use it too.

/** The reads table as in seed, plus the account, its balance and its typed lists left. */
function seedAccount(fake, { credits = 20, listsLeft = null, accountError = null, ...reads } = {}) {
  seed(fake, reads);
  fake.state.tables.whatsapp_accounts = [{ user_id: 'u1' }];
  if (accountError) fake.state.tableErrors.whatsapp_accounts = accountError;
  fake.state.tables.profiles = [{ credits }];
  fake.state.tables.typed_list_allowances = listsLeft === null ? [] : [{ lists_left: listsLeft }];
}

test('account mode: a number already served is reserved again, the read carries the account', async () => {
  const fake = createFakeSupabase();
  const valid = new Date(NOW.getTime() + MIN).toISOString();
  seedAccount(fake, { current: [{ id: 'r0', status: 'ok', code: 'abcdefghjk', expires_at: valid, created_at: NOW.toISOString() }] });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300, ACCOUNT), {
    status: 'reserved',
    id: 'r1',
    account: { userId: 'u1', created: false },
  });
  assert.deepEqual(inserts(fake), [{ wa_id: WA, status: 'reading', user_id: 'u1' }]);
});

test('account mode: a read running never makes another photo wait', async () => {
  const fake = createFakeSupabase();
  seedAccount(fake, { current: [{ id: 'r0', status: 'reading', code: null, expires_at: null, created_at: new Date(NOW.getTime() - MIN).toISOString() }] });
  assert.equal((await reservePhotoRead(fake.client, WA, NOW, 300, ACCOUNT)).status, 'reserved');
});

test('account mode: no credit left, nothing reserved', async () => {
  const fake = createFakeSupabase();
  seedAccount(fake, { credits: 0 });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300, ACCOUNT), { status: 'no_credits' });
  assert.equal(inserts(fake).length, 0);
});

test('account mode: a typed list still goes on the lists an earlier credit left', async () => {
  const fake = createFakeSupabase();
  seedAccount(fake, { credits: 0, listsLeft: 3 });
  assert.equal((await reservePhotoRead(fake.client, WA, NOW, 300, { ...ACCOUNT, typed: true })).status, 'reserved');
  seedAccount(fake, { credits: 0, listsLeft: 3 });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300, ACCOUNT), { status: 'no_credits' });
});

test('account mode: the account cannot be reached, the read is unavailable', async () => {
  const fake = createFakeSupabase();
  seedAccount(fake, { accountError: { code: 'XX000', message: 'boom' } });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300, ACCOUNT), { status: 'unavailable' });
  assert.equal(inserts(fake).length, 0);
});

test('account mode: the caps of the day stay, and a sheet sent again is no failure', async () => {
  const fake = createFakeSupabase();
  seedAccount(fake, { failures: ids(3) });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 300, ACCOUNT), { status: 'too_many_failures' });
  const failuresCall = fake.state.fromCalls.find((c) => has(c, 'eq', 'status', 'failed'));
  assert.ok(has(failuresCall, 'is', 'summary->details->>sameSheet', null));
  // Reads refused at the charge (an album at balance 1, plan-answer.ts) are no
  // failure either: else the number stays shut a day after recharging.
  assert.ok(has(failuresCall, 'is', 'summary->details->>noCredits', null));
  seedAccount(fake, { today: ids(5) });
  assert.deepEqual(await reservePhotoRead(fake.client, WA, NOW, 5, ACCOUNT), { status: 'daily_cap' });
});

test('a sheet sent again never hides a piece list waiting for its « ✅ »', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = [];
  await store.latestDrawingProposal(fake.client, WA, NOW);
  const call = fake.state.fromCalls.find((c) => c.table === TABLE);
  assert.ok(has(call, 'is', 'summary->details->>sameSheet', null));
  assert.ok(has(call, 'is', 'summary->details->>noCredits', null), 'nor a read refused for credit');
});
