const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// Photos sent together (pladuor Abdellatif, 19/12/2026: an album of 3 drawings)
// are read in parallel, each in its own request, each on its own reservation
// (account mode). They got 3 « كنقرا » and 3 identical long texts. One
// « كنقرا » for the photos sent together, and the same answer text once: the
// request that claims it first sends it. Store and reader are stubs.

const state = {};
function reset() {
  Object.assign(state, {
    reservation: { status: 'reserved', id: 'r1', account: { userId: 'u1', created: false } },
    delivered: [],
    failed: [],
    claims: new Set(),
    firstPhoto: 'w1',
    firstPhotoCalls: [],
    kinds: {},
    answeredAt: null,
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  reservePhotoRead: async () => state.reservation,
  latestPhotoRead: async () => null,
  plannedPhotoRead: async () => null,
  servedRead: async () => null,
  completePhotoRead: async () => {},
  failPhotoRead: async (db, id, failure) => {
    state.failed.push({ id, failure });
  },
  newPhotoCode: () => 'k7m2qx9dab',
});
stubModule('@/lib/whatsapp/plan-answer', { MAX_BOT_PIECES: 900, planAndAnswer: async () => 'handled' });
stubModule('@/lib/whatsapp/media', {
  fetchMediaDataUrl: async (config, mediaId) => ({ ok: true, dataUrl: `data:image/jpeg;base64,${mediaId}`, mimeType: 'image/jpeg', bytes: 3 }),
});
stubModule('@/lib/vision/read-cut-list', {
  readCutList: async () => ({ status: 'unreadable' }),
  readTypedCutList: async () => ({ status: 'unreadable' }),
  // What each photo shows, by its media id: a drawing unless told otherwise.
  classifyImage: async (dataUrl) => ({ kind: state.kinds[dataUrl.split(',')[1]] ?? 'drawing', carcasses: [] }),
});
stubModule('@/lib/whatsapp/store', {
  countBotMessages: async () => 0,
  // whatsapp_messages.wamid is unique: the first claim wins.
  recordOutbound: async (db, row) => {
    if (state.claims.has(row.wamid)) return false;
    state.claims.add(row.wamid);
    return true;
  },
  panelTextsSince: async () => [],
  lastPhotoAnswerAt: async () => state.answeredAt,
  firstPhotoSince: async (db, waId, since) => {
    state.firstPhotoCalls.push({ waId, since });
    if (state.firstPhoto instanceof Error) throw state.firstPhoto;
    return state.firstPhoto;
  },
});

const { handlePhoto, PHOTO_BURST_MS } = loadTsModule('src/lib/whatsapp/photo.ts');
const { PHOTO_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');

const WA = '212667406617';
const NOW = new Date('2026-12-19T22:58:15Z');
const CONFIG = { photoDailyCap: 300, accessToken: 't', graphVersion: 'v23.0' };

function photo(n, extra = {}) {
  return handlePhoto({
    db: {},
    config: CONFIG,
    event: { type: 'inbound', wamid: `w${n}`, waId: WA, profileName: 'pladuor', kind: 'image', text: null, referral: null, mediaId: `M${n}` },
    lang: 'ar',
    now: NOW,
    clock: () => 0,
    deliver: async (text, kind) => {
      state.delivered.push({ text, kind });
      return true;
    },
    accounts: true,
    ...extra,
  });
}

const album = () => Promise.all([photo(1), photo(2), photo(3)]);
const kinds = () => state.delivered.map((d) => d.kind);

test('an album of three drawings: one « كنقرا », one answer, each read freed', async () => {
  reset();
  assert.deepEqual(await album(), ['handled', 'handled', 'handled']);
  assert.deepEqual(state.delivered, [
    { text: PHOTO_COPY.reading.ar, kind: 'photo_reading' },
    { text: PHOTO_COPY.notAList.drawing.ar, kind: 'photo_failed' },
  ]);
  assert.equal(state.failed.length, 3);
});

test('the photos sent together are those since PHOTO_BURST_MS before this one', async () => {
  reset();
  await photo(1);
  assert.equal(PHOTO_BURST_MS, 20_000);
  assert.deepEqual(state.firstPhotoCalls[0], { waId: WA, since: new Date(NOW.getTime() - PHOTO_BURST_MS) });
});

// A photo sent after the bot answered the one before (the person did what it
// asked, 15 s later) is not sent with it: only photos since that answer count.
test('the photos sent together start after the last answer to a photo, when it is more recent', async () => {
  reset();
  state.answeredAt = new Date(NOW.getTime() - 5_000);
  await photo(2);
  assert.deepEqual(state.firstPhotoCalls[0].since, new Date(NOW.getTime() - 5_000 + 1));
});

test('an answer older than PHOTO_BURST_MS does not move the start', async () => {
  reset();
  state.answeredAt = new Date(NOW.getTime() - 60_000);
  await photo(2);
  assert.deepEqual(state.firstPhotoCalls[0].since, new Date(NOW.getTime() - PHOTO_BURST_MS));
});

test('a photo sent after the answer to the one before gets « كنقرا » and its answer, even the same text', async () => {
  reset();
  // Photo 1, read and answered.
  await photo(1);
  // Photo 2, 15 s later: the lookup since the answer finds photo 2 itself.
  state.firstPhoto = 'w2';
  await photo(2);
  assert.deepEqual(kinds(), ['photo_reading', 'photo_failed', 'photo_reading', 'photo_failed']);
});

test('photos sent together with different answers each get theirs, after one « كنقرا »', async () => {
  reset();
  state.kinds = { M2: 'furniture' };
  await album();
  assert.deepEqual(kinds(), ['photo_reading', 'photo_failed', 'photo_failed']);
  const texts = state.delivered.filter((d) => d.kind === 'photo_failed').map((d) => d.text).sort();
  assert.deepEqual(texts, [PHOTO_COPY.notAList.drawing.ar, PHOTO_COPY.notAList.furniture.ar].sort());
});

test('photos sent minutes apart are each their own: each gets « كنقرا » and its answer', async () => {
  reset();
  state.firstPhoto = 'w1';
  await photo(1);
  state.firstPhoto = 'w2';
  await photo(2);
  assert.deepEqual(kinds(), ['photo_reading', 'photo_failed', 'photo_reading', 'photo_failed']);
});

test('the lookup of the photos sent together fails: each photo answers, as before', async () => {
  reset();
  state.firstPhoto = new Error('db down');
  const errors = test.mock.method(console, 'error', () => {});
  try {
    await album();
  } finally {
    errors.mock.restore();
  }
  assert.equal(kinds().filter((k) => k === 'photo_reading').length, 3);
  assert.equal(kinds().filter((k) => k === 'photo_failed').length, 3);
});

test('no other photo found (this one not stored yet): it answers', async () => {
  reset();
  state.firstPhoto = null;
  await photo(1);
  assert.deepEqual(kinds(), ['photo_reading', 'photo_failed']);
});

// The photo read shut for the day (too many failures): « type the measurements
// here » once for an album, and again for a photo sent minutes later
// (mohammed, 20/12/2026: his photo 2 minutes after the first got nothing).
test('too many failed reads: one « type the measurements » for an album, one more for a later photo', async () => {
  reset();
  state.reservation = { status: 'too_many_failures' };
  assert.deepEqual(await album(), ['handled', 'handled', 'handled']);
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.typeMeasurements.ar, kind: 'photo_failed' }]);
  state.firstPhoto = 'w4';
  await photo(4);
  assert.deepEqual(kinds(), ['photo_failed', 'photo_failed']);
});

// « je la relis » went out for this photo: its own answer always follows.
test('a read again always sends its answer, even one already sent for the photos sent together', async () => {
  reset();
  await photo(1);
  state.delivered = [];
  await photo(2, { retry: true });
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.notAList.drawing.ar, kind: 'photo_failed' }]);
});

test('firstPhotoSince: the oldest photo or document of the number since then, by insertion order', async () => {
  // loadTsModule compiles the file itself, not the stub above.
  const { firstPhotoSince } = loadTsModule('src/lib/whatsapp/store.ts');
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_messages = [{ wamid: 'wamid.first' }];
  const since = new Date('2026-12-19T22:57:55Z');
  assert.equal(await firstPhotoSince(fake.client, WA, since), 'wamid.first');
  const [call] = fake.state.fromCalls;
  const op = (name) => call.ops.filter(([o]) => o === name).map(([, args]) => args);
  assert.deepEqual(op('eq'), [['wa_id', WA], ['direction', 'user']]);
  assert.deepEqual(op('in'), [['kind', ['image', 'document']]]);
  assert.deepEqual(op('gte'), [['created_at', since.toISOString()]]);
  assert.deepEqual(op('order'), [['id', { ascending: true }]]);
  assert.deepEqual(op('limit'), [[1]]);

  fake.state.tables.whatsapp_messages = [];
  assert.equal(await firstPhotoSince(fake.client, WA, since), null);
});

test('lastPhotoAnswerAt: when the bot last answered a photo of the number since then', async () => {
  const { lastPhotoAnswerAt } = loadTsModule('src/lib/whatsapp/store.ts');
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_messages = [{ created_at: '2026-12-19T22:58:10.000Z' }];
  const since = new Date('2026-12-19T22:57:55Z');
  assert.deepEqual(await lastPhotoAnswerAt(fake.client, WA, since), new Date('2026-12-19T22:58:10.000Z'));
  const [call] = fake.state.fromCalls;
  const op = (name) => call.ops.filter(([o]) => o === name).map(([, args]) => args);
  assert.deepEqual(op('eq'), [['wa_id', WA], ['direction', 'bot']]);
  assert.deepEqual(op('in'), [['kind', ['photo_result', 'photo_failed', 'photo_already', 'drawing_proposal', 'comma_question', 'no_credits']]]);
  assert.deepEqual(op('gte'), [['created_at', since.toISOString()]]);
  assert.deepEqual(op('order'), [['id', { ascending: false }]]);

  fake.state.tables.whatsapp_messages = [];
  assert.equal(await lastPhotoAnswerAt(fake.client, WA, since), null);
});
