const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');
const { createMemoryDb } = require('./helpers/memory-db');

// Many photos sent at once (22/12/2026, several photos of a mirror): the
// limits of the day count the reads that failed, and photos sent together all
// started before any had. Each costs two calls to the model and counts in the
// day's reads, shared by every number. Now PHOTOS_AT_ONCE are read at a time;
// when those show no sheet the others are not read. The store is the real one,
// on a database in memory that filters for real; the reader is a stub.

const TABLE = 'whatsapp_photo_reads';
const WA = '212600000001';
const CONFIG = { photoDailyCap: 300, accessToken: 't', graphVersion: 'v23.0' };
const state = {};
function reset(rows = []) {
  Object.assign(state, {
    memory: createMemoryDb({ [TABLE]: rows }),
    // What each photo shows, by its number: a sheet unless told otherwise.
    shows: {},
    readCalls: [],
    running: 0,
    most: 0,
    gate: null,
    delivered: [],
    claims: new Set(),
    balance: 20,
    outcomes: {},
    queue: [],
    retries: [],
  });
}
reset();

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Holds every read until the returned function is called: no test here counts on a few ms. */
function holdReads() {
  let release;
  state.gate = new Promise((resolve) => {
    release = resolve;
  });
  return release;
}
async function untilRunning(count) {
  for (let i = 0; state.running < count; i += 1) {
    assert.ok(i < 500, `${state.running} reads running, ${count} expected`);
    await pause(1);
  }
}
const shown = (dataUrl) => state.shows[dataUrl.split(',')[1].slice(1)] ?? 'sheet';

stubModule('@/lib/whatsapp/account', {
  ensureWhatsappAccount: async () => ({ userId: 'u1', created: false }),
  accountBalance: async () => state.balance,
});
stubModule('@/lib/whatsapp/media', {
  fetchMediaDataUrl: async (config, mediaId) => ({ ok: true, dataUrl: `data:image/jpeg;base64,${mediaId}`, mimeType: 'image/jpeg', bytes: 3 }),
});
stubModule('@/lib/vision/read-cut-list', {
  readCutList: async (dataUrl) => {
    state.readCalls.push(Number(dataUrl.split(',')[1].slice(1)));
    state.running += 1;
    state.most = Math.max(state.most, state.running);
    await (state.gate ?? pause(8));
    state.running -= 1;
    const kind = shown(dataUrl);
    if (kind === 'timeout') return { status: 'error', httpStatus: 0 };
    if (kind === 'sheet') return { status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 2 }], sheet: null };
    return { status: 'unreadable' };
  },
  readTypedCutList: async () => ({ status: 'unreadable' }),
  // Null for a list badly taken, like the real one: « list » is no answer of its own.
  classifyImage: async (dataUrl) =>
    shown(dataUrl) === 'blurry'
      ? null
      : {
          kind: shown(dataUrl) === 'proposal' ? 'drawing' : shown(dataUrl),
          carcasses: shown(dataUrl) === 'proposal' ? [{ height: 80, width: 60, depth: 50, count: 1 }] : [],
        },
});
stubModule('@/lib/whatsapp/drawing-pieces', {
  PROPOSAL_MAX_CHARS: 1000,
  usableCarcasses: (carcasses) => carcasses,
  piecesFromCarcasses: (carcasses) => (carcasses.length > 0 ? [{ name: 'جنب', height: 80, width: 50, quantity: 2 }] : []),
  proposalText: () => 'list',
});
stubModule('@/lib/whatsapp/plan-answer', {
  MAX_BOT_PIECES: 900,
  planAndAnswer: async ({ db, readId, deliver }) => {
    await db.from(TABLE).update({ status: 'ok' }).eq('id', readId);
    await deliver('plan', 'photo_result');
    return 'handled';
  },
});
stubModule('@/lib/whatsapp/store', {
  countBotMessages: async () => 0,
  recordOutbound: async (db, row) => {
    if (state.claims.has(row.wamid)) return false;
    state.claims.add(row.wamid);
    return true;
  },
  panelTextsSince: async () => [],
  lastPhotoAnswerAt: async () => null,
  firstPhotoSince: async () => 'w1',
});

const { handlePhoto } = loadTsModule('src/lib/whatsapp/photo.ts');
const { readQueuedPhoto, QUEUE_WAIT_MS } = loadTsModule('src/lib/whatsapp/photo-queue.ts');
const { PHOTOS_AT_ONCE, photoTurn } = loadTsModule('src/lib/whatsapp/photo-store.ts');
const { PHOTO_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');

const input = (n, extra = {}) => ({
  db: state.memory.client,
  config: CONFIG,
  event: { type: 'inbound', wamid: `w${n}`, waId: WA, profileName: null, kind: 'image', text: null, referral: null, mediaId: `M${n}` },
  lang: 'ar',
  now: new Date(),
  accounts: true,
  deliver: async (text, kind) => {
    state.delivered.push({ text, kind });
    return true;
  },
  deliverChoice: async (text) => {
    state.delivered.push({ text, kind: 'drawing_proposal' });
    return true;
  },
  scheduleRetry: async () => {
    state.retries.push(n);
    return true;
  },
  ...extra,
});

/** A photo as the webhook hands it over, its turn waited for as the route of its own does. */
async function photo(n, extra = {}) {
  state.outcomes[n] = await handlePhoto(
    input(n, {
      scheduleQueue: async (together) => {
        state.queue.push(
          readQueuedPhoto({
            db: state.memory.client,
            waId: WA,
            since: together.since,
            sleep: () => pause(2),
            read: (unlimited) => handlePhoto(input(n, { queued: together, unlimited })),
          }),
        );
        return true;
      },
      ...extra,
    }),
  );
}
/** Photos sent together, until every one is answered or left. */
async function album(count) {
  await Promise.all(Array.from({ length: count }, (_, i) => photo(i + 1)));
  await Promise.all(state.queue);
}
const showAll = (count, kind) => Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, kind]));
const sent = (kind) => state.delivered.filter((d) => d.kind === kind);
const rows = () => state.memory.rows(TABLE);

for (const kind of ['furniture', 'other']) {
  test(`20 photos at once, none a sheet (${kind}): 3 are read, one « كنقرا » and one answer`, async () => {
    reset();
    state.shows = showAll(20, kind);
    await album(20);
    assert.equal(PHOTOS_AT_ONCE, 3);
    assert.equal(state.readCalls.length, 3);
    assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
    assert.equal(state.delivered[1].text, PHOTO_COPY.notAList[kind].ar);
    // The photos left aside leave no row: they count in no limit of the day.
    assert.deepEqual(rows().map((r) => r.status), ['failed', 'failed', 'failed']);
  });
}

test('7 sheets at once: 7 plans, never more than 3 read at the same time', async () => {
  reset();
  await album(7);
  assert.equal(sent('photo_result').length, 7);
  assert.equal(sent('photo_reading').length, 1);
  assert.equal(state.most, 3);
  assert.deepEqual([...state.readCalls].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7]);
});

test('one sheet among the first 3: the others are read, even with 3 photos of something else', async () => {
  reset();
  state.shows = { 1: 'other', 2: 'other', 4: 'other' };
  await album(6);
  assert.equal(state.readCalls.length, 6);
  assert.equal(sent('photo_result').length, 3);
});

test('reads stopped on our side say nothing of the photos: the others are read', async () => {
  reset();
  state.shows = { 1: 'timeout', 2: 'timeout', 3: 'timeout' };
  await album(6);
  assert.equal(sent('photo_result').length, 3);
  assert.deepEqual([...state.retries].sort(), [1, 2, 3]);
});

test('3 sheets too blurry to read are still sheets: the others are read', async () => {
  reset();
  state.shows = showAll(3, 'blurry');
  await album(6);
  assert.equal(state.readCalls.length, 6);
  assert.equal(sent('photo_result').length, 3);
});

test('drawings whose pieces are proposed are of use: the others are read', async () => {
  reset();
  state.shows = { ...showAll(3, 'proposal') };
  await album(5);
  assert.equal(state.readCalls.length, 5);
  assert.equal(sent('photo_result').length, 2);
});

test('8 failed reads still shut the number, whatever the album holds', async () => {
  reset();
  state.shows = { ...showAll(20, 'furniture'), 1: 'sheet' };
  await album(20);
  // Up to 2 more were already being read when the 8th failed.
  assert.ok(state.readCalls.length <= 1 + 8 + 2, String(state.readCalls.length));
  assert.equal(sent('photo_failed').filter((d) => d.text === PHOTO_COPY.typeMeasurements.ar).length, 1);
});

test('3 photos refused earlier in the day still shut the number: nothing is read', async () => {
  const at = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  reset([1, 2, 3].map((n) => ({ id: `old${n}`, wa_id: WA, status: 'failed', created_at: at, summary: { failure: 'read unreadable, other', details: { notAList: 'other' } } })));
  await album(5);
  assert.equal(state.readCalls.length, 0);
  assert.deepEqual(state.delivered.map((d) => d.text), [PHOTO_COPY.typeMeasurements.ar]);
});

test('a photo read again never waits for its turn', async () => {
  reset();
  const release = holdReads();
  const three = [photo(1), photo(2), photo(3)];
  await untilRunning(3);
  const again = photo(4, { retry: true });
  await untilRunning(4);
  release();
  await Promise.all([...three, again]);
  assert.equal(state.outcomes[4], 'handled');
  assert.equal(state.most, 4);
  assert.equal(state.queue.length, 0);
});

test('another number is not held back', async () => {
  reset();
  const other = input(9);
  other.event = { ...other.event, waId: '212600000002' };
  const release = holdReads();
  const all = [photo(1), photo(2), photo(3), handlePhoto(other)];
  await untilRunning(4);
  release();
  await Promise.all(all);
  assert.equal(state.queue.length, 0);
});

test('its turn cannot be waited for (no request of its own): the photo is read at once, never lost', async () => {
  for (const scheduleQueue of [undefined, async () => false]) {
    reset();
    await Promise.all([1, 2, 3, 4].map((n) => photo(n, { scheduleQueue })));
    assert.equal(sent('photo_result').length, 4);
  }
});

test('the balance runs out while photos wait: one « recharge », nothing more read', async () => {
  reset();
  const release = holdReads();
  const running = album(6);
  await untilRunning(3);
  state.balance = 0;
  release();
  await running;
  assert.equal(sent('photo_result').length, 3);
  assert.equal(sent('no_credits').length, 1);
});

test('a photo that waited and cannot be read says so: never silence', async () => {
  reset();
  const together = { first: 'w1', since: new Date(Date.now() - 20_000) };
  const outcome = await handlePhoto(input(4, { config: { ...CONFIG, photoDailyCap: 0 }, queued: together }));
  assert.equal(outcome, 'handled');
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.ourFault.ar, kind: 'photo_failed' }]);
});

test('the wait ends: the photo is read without waiting for its turn', async () => {
  reset();
  let clock = Date.now();
  const fresh = () => new Date(clock).toISOString();
  const calls = [];
  await readQueuedPhoto({
    db: {
      from: () => {
        const chain = {
          then: (resolve) => resolve({ data: ['a', 'b', 'c'].map((id) => ({ id, status: 'reading', created_at: fresh(), summary: null })), error: null }),
        };
        for (const op of ['select', 'eq', 'gte', 'order', 'limit']) chain[op] = () => chain;
        return chain;
      },
    },
    waId: WA,
    since: new Date(clock),
    clock: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    read: async (unlimited) => {
      calls.push(unlimited);
      return 'handled';
    },
  });
  assert.deepEqual(calls, [true]);
  // The wait, then a whole read, its plan and its send fit in the route's 300 s.
  assert.ok(QUEUE_WAIT_MS <= 200_000);
});

test('photoTurn: a read left unfinished for 2 minutes holds no turn', async () => {
  const at = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  reset([1, 2, 3].map((n) => ({ id: `old${n}`, wa_id: WA, status: 'reading', created_at: at })));
  assert.equal(await photoTurn(state.memory.client, WA, new Date(Date.now() - 20_000), new Date()), 'read');
});
