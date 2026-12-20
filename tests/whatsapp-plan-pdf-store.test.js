const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// The plan to print (plan docs/superpowers/plans/2026-12-20-whatsapp-pdf.md,
// Task 3): the 📄 button names a read by its id; the webhook finds it again
// (this number's only, with its current code) and stores the PDF it builds in
// a public bucket for WhatsApp to fetch, as the plan picture is
// (plan-picture-store.ts). The file goes with the read.

const ROOT = path.resolve(__dirname, '..');
const store = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/photo-store.ts'));
const { storePlanPdf, removePlanPdfs, PLAN_PDF_BUCKET } = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/plan-pdf-store.ts'));
const { readForPdf } = store;

const WA = '212600000001';
const NOW = new Date('2026-12-20T12:00:00Z');
const MIN = 60 * 1000;
const TABLE = 'whatsapp_photo_reads';
const READ_ID = '0fe7a3a6-28fe-4603-a77f-6f0508fb1eda';
const PIECES = [{ name: '', height: 80, width: 56, quantity: 2 }];
const SHEET = { height: 278, width: 208 };

const has = (call, op, ...args) => call.ops.some(([o, a]) => o === op && args.every((arg, i) => JSON.stringify(a[i]) === JSON.stringify(arg)));
const row = (over = {}) => ({
  id: READ_ID,
  code: 'newcode123',
  pieces: PIECES,
  summary: { sheet: SHEET, pieceCount: 2 },
  expires_at: new Date(NOW.getTime() + 60 * MIN).toISOString(),
  ...over,
});

test('readForPdf: the read of this number, with its current code', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = [row()];
  assert.deepEqual(await readForPdf(fake.client, WA, READ_ID, NOW), { code: 'newcode123', draft: { pieces: PIECES, sheet: SHEET } });
  const call = fake.state.fromCalls[0];
  assert.ok(has(call, 'eq', 'id', READ_ID));
  assert.ok(has(call, 'eq', 'wa_id', WA));
  assert.ok(has(call, 'eq', 'status', 'ok'));
  assert.ok(!call.ops.some(([op]) => op === 'update'), 'read only');
});

test("readForPdf: another number's read or none gives null; past expires_at gives 'expired'", async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = [];
  assert.equal(await readForPdf(fake.client, WA, READ_ID, NOW), null);

  fake.state.tables[TABLE] = [row({ expires_at: new Date(NOW.getTime() - MIN).toISOString() })];
  assert.equal(await readForPdf(fake.client, WA, READ_ID, NOW), 'expired');

  fake.state.tables[TABLE] = [row({ pieces: null, summary: null })];
  assert.equal(await readForPdf(fake.client, WA, READ_ID, NOW), 'expired', 'pieces purged');

  fake.state.tables[TABLE] = [row({ code: null })];
  assert.equal(await readForPdf(fake.client, WA, READ_ID, NOW), 'expired', 'no code: no plan');
});

test('readForPdf: an id that is not a uuid is not looked up', async () => {
  const fake = createFakeSupabase();
  fake.state.tables[TABLE] = [row()];
  assert.equal(await readForPdf(fake.client, WA, 'abc', NOW), null);
  assert.equal(fake.state.fromCalls.length, 0);
});

function fakeStorage({ uploads = [{ data: { path: 'k7m2qx9dab.pdf' }, error: null }], create = { data: {}, error: null } } = {}) {
  const calls = { uploads: [], creates: [], removes: [] };
  let n = 0;
  const storage = {
    from: (bucket) => ({
      upload: async (p, body, options) => {
        calls.uploads.push({ bucket, path: p, bytes: body.length, options });
        return uploads[Math.min(n++, uploads.length - 1)];
      },
      getPublicUrl: (p) => ({ data: { publicUrl: `https://ref.supabase.co/storage/v1/object/public/${bucket}/${p}` } }),
      remove: async (paths) => {
        calls.removes.push({ bucket, paths });
        return { data: [], error: null };
      },
    }),
    createBucket: async (name, options) => {
      calls.creates.push({ name, options });
      return create;
    },
  };
  return { db: { storage }, calls };
}

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

test('storePlanPdf stores <code>.pdf as application/pdf and returns its public link; creates the bucket when missing; null on failure', async () => {
  assert.equal(PLAN_PDF_BUCKET, 'whatsapp-pdfs');
  const { db, calls } = fakeStorage();
  assert.equal(await storePlanPdf(db, 'k7m2qx9dab', BYTES), 'https://ref.supabase.co/storage/v1/object/public/whatsapp-pdfs/k7m2qx9dab.pdf');
  assert.deepEqual(calls.uploads, [
    { bucket: 'whatsapp-pdfs', path: 'k7m2qx9dab.pdf', bytes: 4, options: { contentType: 'application/pdf', upsert: true, cacheControl: '86400' } },
  ]);

  const missing = fakeStorage({
    uploads: [{ data: null, error: { message: 'Bucket not found', statusCode: '404' } }, { data: { path: 'k7m2qx9dab.pdf' }, error: null }],
  });
  assert.ok(await storePlanPdf(missing.db, 'k7m2qx9dab', BYTES));
  assert.deepEqual(missing.calls.creates, [
    { name: 'whatsapp-pdfs', options: { public: true, fileSizeLimit: 10 * 1024 * 1024, allowedMimeTypes: ['application/pdf'] } },
  ]);

  const errors = test.mock.method(console, 'error', () => {});
  const broken = fakeStorage({ uploads: [{ data: null, error: { message: 'boom', statusCode: '500' } }] });
  assert.equal(await storePlanPdf(broken.db, 'k7m2qx9dab', BYTES), null);
  assert.equal(await storePlanPdf({}, 'k7m2qx9dab', BYTES), null);
  errors.mock.restore();
});

test('removePlanPdfs removes <code>.pdf of each code, best effort', async () => {
  const { db, calls } = fakeStorage();
  await removePlanPdfs(db, ['k7m2qx9dab', 'abcdefghjk']);
  assert.deepEqual(calls.removes, [{ bucket: 'whatsapp-pdfs', paths: ['k7m2qx9dab.pdf', 'abcdefghjk.pdf'] }]);
  await removePlanPdfs(db, []);
  assert.equal(calls.removes.length, 1);
  await removePlanPdfs({}, ['k7m2qx9dab']);
});

/** The storage of a fake client, recording every removal by bucket. */
function recordRemovals(fake) {
  const removed = [];
  fake.client.storage = { from: (bucket) => ({ remove: async (paths) => (removed.push({ bucket, paths }), { data: [], error: null }) }) };
  return removed;
}

test('a replaced or expired read removes its PDF too', async () => {
  const PURGE = { pieces: null, sheet: null, summary: null };

  // The purge of expired reads (with each reservation).
  const purged = createFakeSupabase();
  const purgeRemovals = recordRemovals(purged);
  purged.state.tables[TABLE] = (call) => {
    if (has(call, 'update', PURGE)) return [{ code: 'abcdefghjk' }];
    if (has(call, 'insert')) return { id: 'r1' };
    return [];
  };
  await store.reservePhotoRead(purged.client, WA, NOW, 300);
  assert.deepEqual(purgeRemovals, [
    { bucket: 'whatsapp-plans', paths: ['abcdefghjk.jpg'] },
    { bucket: 'whatsapp-pdfs', paths: ['abcdefghjk.pdf'] },
  ]);

  // A read planned again on another panel.
  const replanned = createFakeSupabase();
  const replanRemovals = recordRemovals(replanned);
  replanned.state.tables[TABLE] = [{ id: 'r0' }];
  assert.equal(await store.replanPhotoRead(replanned.client, 'r0', { previousCode: 'oldcode111', code: 'newcode222', sheet: null, summary: {} }), true);
  assert.deepEqual(replanRemovals.map((r) => r.bucket), ['whatsapp-plans', 'whatsapp-pdfs']);
  assert.deepEqual(replanRemovals[1].paths, ['oldcode111.pdf']);

  // Another sheet in the place of the read.
  const replaced = createFakeSupabase();
  const replaceRemovals = recordRemovals(replaced);
  replaced.state.tables[TABLE] = [{ id: 'r0' }];
  const change = { previousCode: 'oldcode333', code: 'newcode444', sheet: null, summary: {}, pieces: PIECES, now: NOW };
  assert.equal(await store.replacePhotoRead(replaced.client, 'r0', change), true);
  assert.deepEqual(replaceRemovals.map((r) => r.bucket), ['whatsapp-plans', 'whatsapp-pdfs']);
  assert.deepEqual(replaceRemovals[1].paths, ['oldcode333.pdf']);
});
