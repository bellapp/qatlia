const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// Account mode at the four doors of a read (spec 2026-12-19-whatsapp-comptes):
// a photo, typed measures, « ✅ » under a proposed list, and a typed piece of
// furniture. Each reserves on the number's account, a number already served
// is no longer turned away, an empty balance says so, and the account reaches
// planAndAnswer (which charges it). Store and planner are stubs.

const state = {};
function reset() {
  Object.assign(state, {
    reservation: { status: 'reserved', id: 'r1', account: { userId: 'u1', created: false } },
    reserveCalls: [],
    latest: { code: 'old1' },
    proposal: [{ name: 'جنب', height: 200, width: 60, quantity: 2 }],
    planCalls: [],
    delivered: [],
    choices: [],
    failed: [],
    claims: new Set(),
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  reservePhotoRead: async (db, waId, now, cap, options) => {
    state.reserveCalls.push({ waId, cap, options });
    return state.reservation;
  },
  latestPhotoRead: async () => state.latest,
  latestDrawingProposal: async () => state.proposal,
  plannedPhotoRead: async () => null,
  servedRead: async () => null,
  completePhotoRead: async () => {},
  failPhotoRead: async (db, id, failure) => {
    state.failed.push({ id, failure });
  },
  newPhotoCode: () => 'k7m2qx9dab',
});
stubModule('@/lib/whatsapp/plan-answer', {
  MAX_BOT_PIECES: 900,
  planAndAnswer: async (args) => {
    state.planCalls.push(args);
    return 'handled';
  },
});
stubModule('@/lib/whatsapp/media', {
  fetchMediaDataUrl: async () => ({ ok: true, dataUrl: 'data:image/jpeg;base64,AAA', mimeType: 'image/jpeg', bytes: 3 }),
});
stubModule('@/lib/vision/read-cut-list', {
  readCutList: async () => ({ status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 2 }], sheet: null }),
  readTypedCutList: async () => ({ status: 'ok', pieces: [{ name: '', height: 180, width: 60, quantity: 2 }], sheet: null }),
  classifyImage: async () => null,
});
stubModule('@/lib/whatsapp/store', {
  countBotMessages: async () => 0,
  // whatsapp_messages.wamid is unique: the first claim wins (no-credits.ts).
  recordOutbound: async (db, row) => {
    if (state.claims.has(row.wamid)) return false;
    state.claims.add(row.wamid);
    return true;
  },
  panelTextsSince: async () => [],
  lastBotKind: async () => 'drawing_proposal',
});

const { handlePhoto } = loadTsModule('src/lib/whatsapp/photo.ts');
const { handleTypedList } = loadTsModule('src/lib/whatsapp/typed-list.ts');
const { handleDrawingAnswer } = loadTsModule('src/lib/whatsapp/drawing-answer.ts');
const { handleTypedFurniture } = loadTsModule('src/lib/whatsapp/typed-furniture.ts');
const { ACCOUNT_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');

const WA = '212600000001';
const NOW = new Date('2026-12-19T12:00:00Z');
const CONFIG = { photoDailyCap: 300, accessToken: 't', graphVersion: 'v23.0' };
const deliver = async (text, kind) => {
  state.delivered.push({ text, kind });
  return true;
};

function photo(extra = {}) {
  return handlePhoto({
    db: {},
    config: CONFIG,
    event: { type: 'inbound', wamid: 'w1', waId: WA, profileName: 'Karim', kind: 'image', text: null, referral: null, mediaId: 'M1' },
    lang: 'ar',
    now: NOW,
    clock: () => 0,
    deliver,
    accounts: true,
    ...extra,
  });
}
const typed = (extra = {}) =>
  handleTypedList({ db: {}, config: CONFIG, waId: WA, text: '180x60x2', lang: 'ar', now: NOW, deliver, accounts: true, ...extra });
const drawing = (extra = {}) =>
  handleDrawingAnswer({ db: {}, config: CONFIG, waId: WA, reply: 'yes', lang: 'ar', now: NOW, deliver, accounts: true, ...extra });
const furniture = (extra = {}) =>
  handleTypedFurniture({
    db: {},
    config: CONFIG,
    waId: WA,
    size: { height: 200, width: 100, depth: 60 },
    lang: 'ar',
    now: NOW,
    deliverChoice: async (text, buttons) => {
      state.choices.push({ text, buttons });
      return true;
    },
    accounts: true,
    ...extra,
  });

test('a photo reserves on the account, with the WhatsApp name, and hands the account to the plan', async () => {
  reset();
  assert.equal(await photo(), 'handled');
  // `burstSince`: many photos at once are read a few at a time (whatsapp-photo-queue.test.js).
  const burstSince = new Date(NOW.getTime() - 20_000);
  assert.deepEqual(state.reserveCalls[0].options, { account: { profileName: 'Karim' }, burstSince });
  assert.equal(state.planCalls.length, 1);
  assert.deepEqual(state.planCalls[0].account, { userId: 'u1', created: false });
  assert.equal(state.planCalls[0].waId, WA);
  // Kept with the account's project (kept-photo.ts).
  assert.equal(state.planCalls[0].photo, 'data:image/jpeg;base64,AAA');
});

test('a photo with an empty balance gets the « recharge » text, even when read again', async () => {
  for (const retry of [false, true]) {
    reset();
    state.reservation = { status: 'no_credits' };
    assert.equal(await photo({ retry }), 'handled');
    assert.deepEqual(state.delivered, [{ text: ACCOUNT_COPY.noCredits.ar, kind: 'no_credits' }], `retry ${retry}`);
    assert.equal(state.planCalls.length, 0);
  }
});

test('photos and measures sent together at zero get one « recharge » text', async () => {
  reset();
  state.reservation = { status: 'no_credits' };
  await Promise.all([photo(), photo(), typed(), drawing()]);
  assert.deepEqual(state.delivered, [{ text: ACCOUNT_COPY.noCredits.ar, kind: 'no_credits' }]);
});

test('without account mode a photo reserves as before, and no account reaches the plan', async () => {
  reset();
  state.reservation = { status: 'reserved', id: 'r1' };
  await photo({ accounts: undefined });
  assert.deepEqual(state.reserveCalls[0].options, {});
  assert.equal('account' in state.planCalls[0], false);
  assert.equal('photo' in state.planCalls[0], false);
});

test('typed measures from a number already served are planned on the account', async () => {
  reset();
  assert.equal(await typed(), 'handled');
  assert.deepEqual(state.reserveCalls[0].options, { typed: true, account: { profileName: null } });
  assert.deepEqual(state.planCalls[0].account, { userId: 'u1', created: false });
  assert.equal(state.planCalls[0].waId, WA);
});

test('typed measures with an empty balance get the « recharge » text', async () => {
  reset();
  state.reservation = { status: 'no_credits' };
  assert.equal(await typed(), 'handled');
  assert.deepEqual(state.delivered, [{ text: ACCOUNT_COPY.noCredits.ar, kind: 'no_credits' }]);
  assert.equal(state.planCalls.length, 0);
});

test('without account mode typed measures from a number already served go to the assistant', async () => {
  reset();
  assert.equal(await typed({ accounts: undefined }), 'fallback');
  assert.equal(state.reserveCalls.length, 0);
});

test('« ✅ » under a list from a number already served is planned on the account', async () => {
  reset();
  assert.equal(await drawing(), 'handled');
  assert.deepEqual(state.reserveCalls[0].options, { typed: true, account: { profileName: null } });
  assert.deepEqual(state.planCalls[0].account, { userId: 'u1', created: false });
});

test('« ✅ » with an empty balance gets the « recharge » text', async () => {
  reset();
  state.reservation = { status: 'no_credits' };
  assert.equal(await drawing(), 'handled');
  assert.deepEqual(state.delivered, [{ text: ACCOUNT_COPY.noCredits.ar, kind: 'no_credits' }]);
  assert.equal(state.planCalls.length, 0);
});

test('without account mode « ✅ » from a number already served is not answered here', async () => {
  reset();
  assert.equal(await drawing({ accounts: undefined }), 'none');
});

test('a typed piece of furniture from a number already served gets its list, kept on the account', async () => {
  reset();
  assert.equal(await furniture(), 'handled');
  assert.deepEqual(state.reserveCalls[0].options, { typed: true, account: { profileName: null } });
  assert.equal(state.choices.length, 1);
});

test('a typed piece of furniture with an empty balance is left to the assistant', async () => {
  reset();
  state.reservation = { status: 'no_credits' };
  assert.equal(await furniture(), 'fallback');
  assert.equal(state.choices.length, 0);
});

test('without account mode a typed piece of furniture from a number already served goes to the assistant', async () => {
  reset();
  assert.equal(await furniture({ accounts: undefined }), 'fallback');
  assert.equal(state.reserveCalls.length, 0);
});

// The button under the plan that asks for the login link (spec 2026-12-19-whatsapp-connexion).
test('the photo, the typed list and « ✅ » hand offerLogin to the plan', async () => {
  reset();
  const offerLogin = async () => true;
  await photo({ offerLogin });
  await typed({ offerLogin });
  await drawing({ offerLogin });
  assert.equal(state.planCalls.length, 3);
  for (const call of state.planCalls) assert.equal(call.offerLogin, offerLogin);
});
