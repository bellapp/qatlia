const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// The owner, 28/11/2026: « je dois savoir pourquoi une fiche n'a pas été lue ».
// The back office lists the failed WhatsApp reads with what was stored with
// them (photo-store.ts failPhotoRead): never the pieces, never the sheet.

const { listFailedPhotoReads } = loadTsModule('src/lib/admin/whatsapp-reads.ts');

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
