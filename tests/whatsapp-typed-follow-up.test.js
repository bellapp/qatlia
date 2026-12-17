const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// Measurements typed soon after the plan (Brahim, 15/12/2026 19:54: « 90×50:1p
// 70×49:3p … », 26 minutes after his plan, then « هادي التتمة ديال الشيت لي
// بقى »; the assistant sent him to the atelier twice). They are read and merged
// into the number's plan (src/lib/whatsapp/follow-up.ts, the real one here).

const SHEET = [
  { name: '', height: 215, width: 60, quantity: 4 },
  { name: '', height: 60, width: 60, quantity: 4 },
  { name: '', height: 180, width: 45, quantity: 2 },
];
const REST = [
  { name: '', height: 90, width: 50, quantity: 1 },
  { name: '', height: 70, width: 49, quantity: 3 },
];

const WA = 'MA.1834018577837281';
const NOW = new Date('2026-12-15T19:54:55Z');
const MIN = 60 * 1000;
const plan = (over = {}) => ({
  id: 'r1',
  code: 'oldcode234',
  pieces: SHEET,
  panel: { height: 278, width: 208 },
  stated: null,
  typed: false,
  createdAt: new Date(NOW.getTime() - 26 * MIN),
  ...over,
});

const state = {};
function reset() {
  Object.assign(state, {
    latest: { pieceCount: 10, code: 'oldcode234' },
    planned: plan(),
    plannedQueue: [],
    replans: [],
    reserveCalls: 0,
    read: { status: 'ok', pieces: REST, sheet: null },
    readCalls: [],
    claimsUsed: 0,
    claims: new Set(),
    delivered: [],
    images: [],
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  latestPhotoRead: async () => state.latest,
  // The queue first, one answer per call; then `planned`.
  plannedPhotoRead: async () => (state.plannedQueue.length > 0 ? state.plannedQueue.shift() : state.planned),
  replanPhotoRead: async (db, id, change) => {
    state.replans.push({ id, ...change });
    return true;
  },
  reservePhotoRead: async () => {
    state.reserveCalls += 1;
    return { status: 'already', code: 'oldcode234' };
  },
  completePhotoRead: async () => {},
  failPhotoRead: async () => {},
  newPhotoCode: () => 'n3wcode789',
});
stubModule('@/lib/vision/read-cut-list', {
  readTypedCutList: async (text) => {
    state.readCalls.push(text);
    return state.read;
  },
});
stubModule('@/lib/whatsapp/store', {
  countBotMessages: async () => state.claimsUsed,
  recordOutbound: async (db, row) => {
    if (state.claims.has(row.wamid)) return false;
    state.claims.add(row.wamid);
    return true;
  },
});

const { handleTypedList } = loadTsModule('src/lib/whatsapp/typed-list.ts');
const { PHOTO_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');
const { photoLink } = loadTsModule('src/lib/whatsapp/photo-summary.ts');

function run(text = '90×50:1p\n70×49:3p') {
  return handleTypedList({
    db: {},
    config: { photoDailyCap: 300 },
    waId: WA,
    text,
    lang: 'ar',
    now: NOW,
    deliver: async (body, kind) => {
      state.delivered.push({ body, kind });
      return true;
    },
    deliverImage: async (link, caption, kind, card) => {
      state.images.push({ link, kind, card });
      return true;
    },
  });
}

test('the rest of the list typed after the plan is added to it, and the plan card goes out', async () => {
  reset();
  assert.equal(await run(), 'handled');
  assert.equal(state.readCalls.length, 1);
  assert.deepEqual(state.replans.map((r) => [r.id, r.previousCode, r.pieces]), [['r1', 'oldcode234', [...SHEET, ...REST]]]);
  assert.equal(state.images.length, 1);
  assert.equal(state.images[0].kind, 'photo_result');
  assert.equal(state.images[0].card.url, photoLink('n3wcode789'));
  assert.ok(state.images[0].card.body.startsWith(PHOTO_COPY.followUp.added.ar));
  // The same read: no other one is reserved, and a slot of this one is taken.
  assert.equal(state.reserveCalls, 0);
  assert.deepEqual([...state.claims], ['claim:photo_followup:r1:1']);
  assert.equal(state.replans[0].summary.typed, undefined, 'the plan came from a photo: it stays one');
});

// Lmir, 16/12/2026: « 72×58=54 » ten days after his plan. Still the atelier.
test('a number served more than two hours ago : the assistant answers, the model is not called', async () => {
  reset();
  state.planned = plan({ createdAt: new Date(NOW.getTime() - 121 * MIN) });
  assert.equal(await run('72×58=54'), 'fallback');
  assert.equal(state.readCalls.length, 0);
  assert.equal(state.replans.length, 0);
});

test('two lists merged already : the assistant answers, the model is not called', async () => {
  reset();
  state.claimsUsed = 2;
  assert.equal(await run(), 'fallback');
  assert.equal(state.readCalls.length, 0);
});

test('nothing to plan in the message : the assistant answers, and no slot is taken', async () => {
  reset();
  state.read = { status: 'unreadable' };
  const original = console.log;
  console.log = () => {};
  try {
    assert.equal(await run('شحال الثمن ديال 50 ديبتاج؟'), 'fallback');
  } finally {
    console.log = original;
  }
  assert.equal(state.claims.size, 0);
  assert.equal(state.replans.length, 0);
});

// The rest typed in two messages a few seconds apart: the second is read with
// the first (the route joins them), while the first is merged. Merged too, the
// first would be counted twice, or the sheet replaced by the two messages.
test('the plan changed while the measures were read : not merged, no slot taken, the assistant answers', async () => {
  reset();
  // As followUpRead saw it, then as it is once the model answered.
  state.plannedQueue = [plan(), plan({ code: 'othercode55', pieces: [...SHEET, REST[0]] })];
  const original = console.log;
  console.log = () => {};
  try {
    assert.equal(await run(), 'fallback');
  } finally {
    console.log = original;
  }
  assert.equal(state.readCalls.length, 1);
  assert.equal(state.claims.size, 0);
  assert.equal(state.replans.length, 0);
  assert.equal(state.images.length + state.delivered.length, 0);
});

test('too many pieces once added : the plan stays, the assistant answers', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 33, width: 22, quantity: 900 }], sheet: null };
  assert.equal(await run('33x22x900'), 'fallback');
  assert.equal(state.replans.length, 0);
  assert.equal(state.images.length + state.delivered.length, 0);
});

test('a number never served still gets its one read, as before', async () => {
  reset();
  state.latest = null;
  state.planned = null;
  // The stub refuses the reservation: only that it was asked matters here.
  assert.equal(await run('180x60x2'), 'fallback');
  assert.equal(state.reserveCalls, 1);
  assert.equal(state.claims.size, 0);
});
