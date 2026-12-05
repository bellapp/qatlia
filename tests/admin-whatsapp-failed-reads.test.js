const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// The owner, 28/11/2026: « je dois savoir pourquoi une fiche n'a pas été lue ».
// The back office lists the failed WhatsApp reads with what was stored with
// them (photo-store.ts failPhotoRead): never the pieces, never the sheet.

const { listFailedPhotoReads, summarizeDesignPhotos, getDesignPhotoStats } = loadTsModule('src/lib/admin/whatsapp-reads.ts');

const TABLE = 'whatsapp_photo_reads';
const has = (call, op, ...args) => call.ops.some(([o, a]) => o === op && args.every((arg, i) => JSON.stringify(a[i]) === JSON.stringify(arg)));

test('the failed reads, newest first, with their reason and diagnosis', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = [
    {
      id: 'r2',
      wa_id: '212652921815',
      created_at: '2026-11-28T22:10:00Z',
      summary: {
        failure: 'read timeout (read again)',
        ms: 151000,
        details: {
          attempt: 'again',
          mediaId: 'M9',
          wamid: 'w9',
          read: { category: 'timeout', model: 'google/gemini-3.8-flash', ms: 150000 },
        },
      },
    },
    { id: 'r1', wa_id: 'MA.1163870366035687', created_at: '2026-11-28T22:09:00Z', summary: { failure: 'read error 0', ms: 43372 } },
    { id: 'r0', wa_id: '212600000001', created_at: '2026-11-28T21:00:00Z', summary: null },
  ];
  const result = await listFailedPhotoReads(fake.client);
  assert.equal(result.status, 'ok');
  const [first, second, third] = result.rows;
  assert.deepEqual(first, {
    id: 'r2',
    whatsapp: '+212652921815',
    createdAt: '2026-11-28T22:10:00Z',
    reason: 'read timeout (read again)',
    ms: 151000,
    attempt: 'again',
    mediaId: 'M9',
    category: 'timeout',
    model: 'google/gemini-3.8-flash',
    readMs: 150000,
    finishReason: null,
    tokens: null,
    lines: null,
    httpStatus: null,
    notAList: null,
    media: null,
  });
  assert.equal(second.whatsapp, 'MA.1163870366035687');
  assert.equal(second.reason, 'read error 0');
  assert.equal(second.category, null);
  assert.equal(third.reason, null);

  const call = fake.state.fromCalls[0];
  assert.equal(call.table, TABLE);
  assert.ok(has(call, 'eq', 'status', 'failed'));
  assert.ok(has(call, 'order', 'created_at', { ascending: false }));
  assert.ok(has(call, 'limit', 50));
  const selected = call.ops.find(([op]) => op === 'select')[1][0];
  assert.doesNotMatch(selected, /pieces|sheet/, 'never the content of a sheet');
});

test('a missing table or a failing query: an error, never a throw', async () => {
  const fake = createFakeSupabase();
  fake.state.tableErrors[TABLE] = { message: 'boom', code: '500' };
  assert.deepEqual(await listFailedPhotoReads(fake.client), { status: 'error' });
});

// The owner, 05/12/2026: drawing the pieces from a design is the carpenter's
// job; first count how many send a drawing, and how many then type their pieces.
const read = (wa_id, status, hour, notAList = null) => ({
  wa_id,
  status,
  created_at: `2026-12-05T${String(hour).padStart(2, '0')}:00:00Z`,
  notAList,
});

test('drawings and furniture photos counted, and the numbers that got a plan after', () => {
  const stats = summarizeDesignPhotos([
    read('212600000001', 'failed', 10, 'drawing'),
    read('212600000001', 'failed', 11, 'drawing'),
    read('212600000001', 'ok', 12),
    read('MA.1163870366035687', 'failed', 10, 'furniture'),
    read('MA.1163870366035687', 'ok', 9), // its plan came before the photo of the furniture
    read('212600000003', 'failed', 10), // another failure, not a drawing
    read('212600000004', 'ok', 10), // a plan, no drawing
  ]);
  assert.deepEqual(stats, { drawings: 2, furniture: 1, numbers: 2, laterPlan: 1 });
});

test('no drawing: all zero', () => {
  assert.deepEqual(summarizeDesignPhotos([]), { drawings: 0, furniture: 0, numbers: 0, laterPlan: 0 });
});

test('the counts read 30 days of failed and ok reads, never the pieces', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = [read('212600000001', 'failed', 10, 'drawing'), read('212600000001', 'ok', 12)];
  const now = new Date('2026-12-05T12:00:00Z');
  const result = await getDesignPhotoStats(fake.client, now);
  assert.deepEqual(result, { status: 'ok', stats: { drawings: 1, furniture: 0, numbers: 1, laterPlan: 1 } });

  const call = fake.state.fromCalls[0];
  assert.equal(call.table, TABLE);
  assert.ok(has(call, 'in', 'status', ['failed', 'ok']));
  assert.ok(has(call, 'gte', 'created_at', '2026-11-05T12:00:00.000Z'));
  const selected = call.ops.find(([op]) => op === 'select')[1][0];
  assert.match(selected, /notAList:summary->details->>notAList/);
  assert.doesNotMatch(selected, /pieces|sheet/, 'never the content of a sheet');
});

test('the counts read every page: never cut at the 1000 rows Supabase returns at once', async () => {
  const fake = createFakeSupabase();
  const first = Array.from({ length: 1000 }, (_, i) => read(`2126${String(i).padStart(8, '0')}`, 'ok', 9));
  fake.state.tables[TABLE] = (call) => {
    const range = call.ops.find(([op]) => op === 'range')[1];
    return range[0] === 0 ? [...first.slice(0, 999), read('212600000001', 'failed', 10, 'drawing')] : [read('212600000001', 'ok', 12)];
  };
  const result = await getDesignPhotoStats(fake.client, new Date('2026-12-05T12:00:00Z'));
  assert.deepEqual(result.stats, { drawings: 1, furniture: 0, numbers: 1, laterPlan: 1 });
  const ranges = fake.state.fromCalls.map((c) => c.ops.find(([op]) => op === 'range')[1]);
  assert.deepEqual(ranges, [
    [0, 999],
    [1000, 1999],
  ]);
  assert.ok(fake.state.fromCalls.every((c) => has(c, 'order', 'id', { ascending: true })), 'a stable order across pages');
});

test('the counts: a failing query is an error, never a throw', async () => {
  const fake = createFakeSupabase();
  fake.state.tableErrors[TABLE] = { message: 'boom', code: '500' };
  assert.deepEqual(await getDesignPhotoStats(fake.client), { status: 'error' });
});
