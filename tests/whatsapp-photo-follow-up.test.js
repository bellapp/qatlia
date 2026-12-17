const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// A photo sent soon after the plan, or with the photo being read (relecture du
// 15-16/12/2026): it is read and merged into the number's plan, instead of
// being sent to the atelier (src/lib/whatsapp/follow-up.ts, the real one here).
// Store, media and reader are stubs; the merge, the summary and the copy are real.

const SHEET = [
  { name: '', height: 157, width: 50, quantity: 4 },
  { name: '', height: 200, width: 50, quantity: 2 },
  { name: '', height: 200, width: 40, quantity: 3 },
  { name: '', height: 74, width: 50, quantity: 2 },
];
const REST = [
  { name: '', height: 90, width: 55, quantity: 1 },
  { name: '', height: 70, width: 49, quantity: 3 },
];

const WA = '212600000001';
const NOW = new Date('2026-12-16T20:37:14Z');
const MIN = 60 * 1000;
const plan = (over = {}) => ({
  id: 'r1',
  code: 'oldcode234',
  pieces: SHEET,
  panel: { height: 278, width: 208 },
  stated: null,
  typed: false,
  createdAt: new Date(NOW.getTime() - 7 * MIN),
  ...over,
});

const state = {};
function reset() {
  Object.assign(state, {
    reservations: [{ status: 'already', code: 'oldcode234' }],
    reserveCalls: 0,
    completed: [],
    failed: [],
    planned: plan(),
    replans: [],
    media: { ok: true, dataUrl: 'data:image/jpeg;base64,AAA', mimeType: 'image/jpeg', bytes: 3 },
    read: { status: 'ok', pieces: REST, sheet: null },
    readCalls: [],
    classifyCalls: 0,
    claimsUsed: 0,
    claims: new Set(),
    marks: [],
    wait: 'done',
    waitCalls: 0,
    delivered: [],
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  // The last reservation answers every later call.
  reservePhotoRead: async () => {
    state.reserveCalls += 1;
    return state.reservations.length > 1 ? state.reservations.shift() : state.reservations[0];
  },
  completePhotoRead: async (db, id, result) => {
    state.completed.push({ id, ...result });
  },
  failPhotoRead: async (db, id) => {
    state.failed.push(id);
  },
  newPhotoCode: () => 'n3wcode789',
  latestPhotoRead: async () => null,
  plannedPhotoRead: async () => state.planned,
  replanPhotoRead: async (db, id, change) => {
    state.replans.push({ id, ...change });
    return true;
  },
});
stubModule('@/lib/whatsapp/media', {
  fetchMediaDataUrl: async () => state.media,
});
stubModule('@/lib/vision/read-cut-list', {
  readCutList: async (dataUrl, options) => {
    state.readCalls.push(options);
    return state.read;
  },
  classifyImage: async () => {
    state.classifyCalls += 1;
    return null;
  },
});
stubModule('@/lib/whatsapp/store', {
  countBotMessages: async (db, waId, kind) => (kind === 'photo_followup_claim' ? state.claimsUsed : 0),
  // whatsapp_messages.wamid is unique: the first insert of a claim wins.
  recordOutbound: async (db, row) => {
    if (row.kind === 'photo_waiting') state.marks.push(row.wamid);
    if (state.claims.has(row.wamid)) return false;
    state.claims.add(row.wamid);
    return true;
  },
  panelTextsSince: async () => [],
});

const { handlePhoto } = loadTsModule('src/lib/whatsapp/photo.ts');
const { PHOTO_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');
const { photoLink } = loadTsModule('src/lib/whatsapp/photo-summary.ts');

const LINK = photoLink('oldcode234');

function run({ lang = 'ar', retry = false, clock = () => 0 } = {}) {
  return handlePhoto({
    clock,
    db: {},
    config: { photoDailyCap: 300, accessToken: 't', graphVersion: 'v23.0' },
    event: { type: 'inbound', wamid: 'w2', waId: WA, profileName: null, kind: 'image', text: null, referral: null, mediaId: 'M2' },
    lang,
    now: NOW,
    ...(retry ? { retry: true } : {}),
    waitForRead: async () => {
      state.waitCalls += 1;
      return state.wait;
    },
    deliver: async (text, kind) => {
      state.delivered.push({ text, kind });
      return true;
    },
  });
}

const kinds = () => state.delivered.map((d) => d.kind);

// ,🤷, 16/12/2026 20:37: his sheet again, a line completed, 7 minutes after his
// plan, told « الورقة الأولى ديالك تقرات » and sent to the atelier.
test('the sheet sent again minutes after its plan is read, and its plan made again', async () => {
  reset();
  const corrected = [...SHEET, { name: '', height: 39, width: 40, quantity: 12 }];
  state.read = { status: 'ok', pieces: corrected, sheet: null };
  assert.equal(await run(), 'handled');
  assert.deepEqual(kinds(), ['photo_reading', 'photo_result']);
  assert.equal(state.delivered[0].text, PHOTO_COPY.reading.ar);
  assert.ok(state.delivered[1].text.startsWith(PHOTO_COPY.followUp.replaced.ar));
  assert.ok(state.delivered[1].text.endsWith(photoLink('n3wcode789')));
  assert.deepEqual(state.replans.map((r) => [r.id, r.previousCode, r.pieces]), [['r1', 'oldcode234', corrected]]);
  // The same read row: no other read is reserved or completed.
  assert.equal(state.completed.length, 0);
  assert.equal(state.reserveCalls, 1);
  // Read like a first photo.
  assert.deepEqual(state.readCalls, [{ readPanel: true, timeoutMs: 40000, diagnose: true, reasoningEffort: 'low' }]);
});

test('the rest of the list, photographed after the plan, is added to it', async () => {
  reset();
  assert.equal(await run({ lang: 'fr' }), 'handled');
  assert.ok(state.delivered[1].text.startsWith(PHOTO_COPY.followUp.added.fr));
  assert.deepEqual(state.replans[0].pieces, [...SHEET, ...REST]);
});

// marwa_mira, 15/12/2026 20:13: two photos 9 s apart. The second was told
// « الورقة الأولى ديالك تقرات » 5 s before the plan of the first went out.
test('a photo sent while another is read waits for it, then completes its plan', async () => {
  reset();
  state.reservations = [{ status: 'busy' }, { status: 'already', code: 'oldcode234' }];
  assert.equal(await run(), 'handled');
  assert.equal(state.waitCalls, 1);
  assert.deepEqual(kinds(), ['photo_reading', 'photo_result']);
  assert.deepEqual(state.replans[0].pieces, [...SHEET, ...REST]);
  assert.deepEqual(state.marks, [], 'read, so never marked as left unread');
});

test('the other read is still running after the wait : marked as waiting, as before', async () => {
  reset();
  state.reservations = [{ status: 'busy' }];
  state.wait = 'running';
  assert.equal(await run(), 'silent');
  assert.equal(state.reserveCalls, 1);
  assert.deepEqual(state.marks, ['claim:photo_waiting:w2']);
  assert.equal(state.delivered.length, 0);
});

test('the other read failed meanwhile : this photo is the number\'s read', async () => {
  reset();
  state.reservations = [{ status: 'busy' }, { status: 'reserved', id: 'r2' }];
  assert.equal(await run(), 'handled');
  assert.deepEqual(kinds(), ['photo_reading', 'photo_result']);
  assert.equal(state.completed.length, 1);
  assert.equal(state.completed[0].id, 'r2');
  assert.equal(state.replans.length, 0);
});

// Gaza♥️ (her plan of 22/11), Mostafa, A. B, hassanlabiad985, Abdo: new sheets
// days after the plan. Still one read per number: the atelier.
test('a photo more than two hours after the plan : the « already read » answer, the model is not called', async () => {
  reset();
  state.planned = plan({ createdAt: new Date(NOW.getTime() - 121 * MIN) });
  assert.equal(await run(), 'handled');
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.already('ar', LINK), kind: 'photo_already' }]);
  assert.equal(state.readCalls.length, 0);
});

test('a third list after the plan : the « already read » answer', async () => {
  reset();
  state.claimsUsed = 2;
  assert.equal(await run(), 'handled');
  assert.deepEqual(kinds(), ['photo_already']);
  assert.equal(state.readCalls.length, 0);
});

test('three photos after the plan, together : two are read, the third gets the « already read » answer', async () => {
  reset();
  const outcomes = await Promise.all([run(), run(), run()]);
  assert.deepEqual(outcomes, ['handled', 'handled', 'handled']);
  assert.equal(state.readCalls.length, 2);
  assert.equal(kinds().filter((kind) => kind === 'photo_already').length, 1);
});

test('the new photo cannot be read : the plan stays, with its link, and the photo is asked again while one more can be read', async () => {
  reset();
  state.read = { status: 'unreadable' };
  assert.equal(await run(), 'handled');
  assert.deepEqual(state.delivered.at(-1), { text: PHOTO_COPY.followUpFailed('ar', LINK, true), kind: 'photo_failed' });
  assert.equal(state.replans.length, 0);
  assert.equal(state.failed.length, 0, 'the first read is not failed');
  assert.equal(state.classifyCalls, 0, 'no second call to the model');

  // The last one it could read: nothing asked again.
  state.delivered = [];
  assert.equal(await run({ lang: 'fr' }), 'handled');
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.followUpFailed('fr', LINK, false));
});

test('the download or the model stops : the same answer, never silence after « je lis »', async () => {
  reset();
  state.media = { ok: false, reason: 'http', status: 500 };
  await run();
  assert.deepEqual(kinds(), ['photo_reading', 'photo_failed']);
  assert.equal(state.readCalls.length, 0);

  reset();
  state.read = { status: 'error', rateLimited: false, httpStatus: 0 };
  await run();
  assert.deepEqual(kinds(), ['photo_reading', 'photo_failed']);
});

test('too many pieces once added : the plan stays and the count is said', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 33, width: 22, quantity: 900 }], sheet: null };
  await run({ lang: 'fr' });
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.tooBig('fr', 911));
  assert.equal(state.replans.length, 0);
});

test('after a wait, the read gets what is left of the time', async () => {
  reset();
  state.reservations = [{ status: 'busy' }, { status: 'already', code: 'oldcode234' }];
  let t = 0;
  // Entry at 0, then 20 s gone (the wait for the other read) when this read starts.
  const clock = () => {
    const value = t;
    t = 20_000;
    return value;
  };
  await run({ clock });
  assert.equal(state.readCalls[0].timeoutMs, 25_000);
});

test('a read again never merges : the answer of the read it follows covers it', async () => {
  reset();
  assert.equal(await run({ retry: true }), 'silent');
  assert.equal(state.readCalls.length, 0);
  assert.equal(state.delivered.length, 0);
});

test('the answer to a new photo that could not be read : the plan, its link, everyday words', () => {
  for (const again of [true, false]) {
    const ar = PHOTO_COPY.followUpFailed('ar', LINK, again);
    const fr = PHOTO_COPY.followUpFailed('fr', LINK, again);
    for (const text of [ar, fr]) assert.ok(text.includes(LINK));
    assert.match(ar, /المخطط ديالك/);
    assert.match(fr, /Votre plan/);
    assert.doesNotMatch(ar, /دابا|سكان|الورشة/);
    assert.doesNotMatch(fr, /très vite|scann|atelier/i);
    assert.equal(/عاود صيفطها ليا هنا/.test(ar), again);
    assert.equal(/renvoyez-la-moi ici/.test(fr), again);
  }
});
