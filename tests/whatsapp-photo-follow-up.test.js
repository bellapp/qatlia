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
    plannedQueue: [],
    replans: [],
    retries: [],
    retryStarts: true,
    media: { ok: true, dataUrl: 'data:image/jpeg;base64,AAA', mimeType: 'image/jpeg', bytes: 3 },
    read: { status: 'ok', pieces: REST, sheet: null },
    readCalls: [],
    readPhotos: [],
    uprightCalls: [],
    turned: null,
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
  // The queue first, one answer per call; then `planned`.
  plannedPhotoRead: async () => (state.plannedQueue.length > 0 ? state.plannedQueue.shift() : state.planned),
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
    state.readPhotos.push(dataUrl);
    return state.read;
  },
  classifyImage: async () => {
    state.classifyCalls += 1;
    return null;
  },
});
stubModule('@/lib/vision/upright', {
  uprightPhoto: async (dataUrl, options) => {
    state.uprightCalls.push(options);
    return { dataUrl: state.turned ?? dataUrl, turns: state.turned ? 1 : 0, questions: 1 };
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

function run({ lang = 'ar', retry = false, clock = () => 0, cap = 300, followUpSlot, schedule = true, spentMs } = {}) {
  return handlePhoto({
    clock,
    db: {},
    config: { photoDailyCap: cap, accessToken: 't', graphVersion: 'v23.0' },
    event: { type: 'inbound', wamid: 'w2', waId: WA, profileName: null, kind: 'image', text: null, referral: null, mediaId: 'M2' },
    lang,
    now: NOW,
    ...(retry ? { retry: true } : {}),
    ...(followUpSlot !== undefined ? { followUpSlot } : {}),
    ...(spentMs !== undefined ? { spentMs } : {}),
    ...(schedule
      ? {
          scheduleRetry: async (followUp) => {
            state.retries.push(followUp);
            return state.retryStarts;
          },
        }
      : {}),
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
const slotsTaken = () => [...state.claims].filter((wamid) => wamid.startsWith('claim:photo_followup:'));
const quietly = async (fn) => {
  const { log, error } = console;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
};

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

test('a photo sent after the plan is read upright too, the read keeping 15 s at least', async () => {
  reset();
  state.turned = 'data:image/jpeg;base64,DROITE';
  await run({ spentMs: 20_000 });
  assert.deepEqual(state.readPhotos, ['data:image/jpeg;base64,DROITE']);
  assert.deepEqual(state.uprightCalls, [{ timeoutMs: 10_000 }]);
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
  state.reservations = [{ status: 'busy' }];
  assert.equal(await run(), 'handled');
  assert.equal(state.waitCalls, 1);
  assert.deepEqual(kinds(), ['photo_reading', 'photo_result']);
  assert.deepEqual(state.replans[0].pieces, [...SHEET, ...REST]);
  assert.deepEqual(state.marks, [], 'read, so never marked as left unread');
  assert.equal(state.reserveCalls, 1, 'never reserved again: a second reservation would hold the number');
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

// The first photo was not a list, or its read starts again in a request of its
// own: the number has no plan to complete. As before, this photo is marked and
// not read: read in its place, an album of three photos got three reads and
// three answers, and the piece list of a drawing lost its « ✅ ».
test('the other read ended without a plan : marked as waiting, never read in its place', async () => {
  reset();
  state.reservations = [{ status: 'busy' }];
  state.planned = null;
  assert.equal(await run(), 'silent');
  assert.equal(state.reserveCalls, 1);
  assert.equal(state.readCalls.length, 0);
  assert.deepEqual(state.marks, ['claim:photo_waiting:w2']);
  assert.equal(state.delivered.length, 0);
});

// WHATSAPP_PHOTO_DAILY_CAP=0 turns the reading off: for these photos too.
test('the reading is turned off : a photo after the plan is not read either', async () => {
  reset();
  assert.equal(await run({ cap: 0 }), 'handled');
  assert.deepEqual(kinds(), ['photo_already']);
  assert.equal(state.readCalls.length, 0);
  assert.deepEqual(slotsTaken(), []);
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
  assert.deepEqual(state.delivered.at(-1), { text: PHOTO_COPY.followUpFailed('ar', LINK, 'again'), kind: 'photo_failed' });
  assert.equal(state.replans.length, 0);
  assert.equal(state.failed.length, 0, 'the first read is not failed');
  assert.equal(state.classifyCalls, 0, 'no second call to the model');
  assert.deepEqual(state.retries, [], 'the photo is at fault: not read again');

  // The last one it could read: nothing asked again.
  state.delivered = [];
  assert.equal(await run({ lang: 'fr' }), 'handled');
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.followUpFailed('fr', LINK, 'none'));
});

// Two photos after the plan, read at once: the first is merged (a new code),
// the second cannot be read. Its answer must not carry the link that just died.
test('the plan changed while this photo was read : the answer carries the link the plan has now', async () => {
  reset();
  state.read = { status: 'unreadable' };
  state.plannedQueue = [plan()];
  state.planned = plan({ code: 'movedcode77' });
  await quietly(() => run());
  const { text } = state.delivered.at(-1);
  assert.ok(text.includes(photoLink('movedcode77')));
  assert.ok(!text.includes(LINK));
});

// N, 28/11/2026: out of time, then asked to send the same photo again. Never
// for a failure of ours: like a first read, this one starts again in a request
// of its own (photo-retry.ts), with the slot it took.
test('the download or the model stops : the read starts again in a request of its own, with its slot', async () => {
  const stops = [
    () => (state.media = { ok: false, reason: 'http', status: 500 }),
    () => (state.read = { status: 'error', rateLimited: false, httpStatus: 0 }),
    () => (state.read = { status: 'unreadable', diag: { finishReason: 'length' } }),
    () => (state.read = { status: 'unreadable', diag: { category: 'empty' } }),
  ];
  for (const [index, stop] of stops.entries()) {
    reset();
    stop();
    assert.equal(await quietly(() => run()), 'handled', String(index));
    assert.deepEqual(state.retries, [1], String(index));
    assert.deepEqual(state.delivered.map((d) => d.text), [PHOTO_COPY.reading.ar, PHOTO_COPY.retrying.ar], String(index));
    assert.equal(state.failed.length, 0, 'the first read is not failed');
  }
});

test('the read again cannot start : the pieces can be typed here, the photo is never asked again', async () => {
  reset();
  state.media = { ok: false, reason: 'http', status: 500 };
  state.retryStarts = false;
  await quietly(() => run());
  assert.deepEqual(state.delivered.at(-1), { text: PHOTO_COPY.followUpFailed('ar', LINK, 'type'), kind: 'photo_failed' });

  // No request to start it in (no origin).
  reset();
  state.media = { ok: false, reason: 'http', status: 500 };
  await quietly(() => run({ schedule: false }));
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.followUpFailed('ar', LINK, 'type'));

  // The last list the plan takes: nothing to type either.
  reset();
  state.claims.add('claim:photo_followup:r1:1');
  state.media = { ok: false, reason: 'http', status: 500 };
  state.retryStarts = false;
  await quietly(() => run());
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.followUpFailed('ar', LINK, 'none'));
});

// 09/12/2026, the key spent: a read again is refused too.
test('the key is out of credit : one answer, no read again', async () => {
  reset();
  state.read = { status: 'error', rateLimited: false, httpStatus: 402, creditRefused: true };
  await quietly(() => run());
  assert.deepEqual(state.retries, []);
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.followUpFailed('ar', LINK, 'none'));
});

test('the read again of a photo sent after the plan : the long deadline, merged, no other slot taken', async () => {
  reset();
  assert.equal(await run({ retry: true, followUpSlot: 1 }), 'handled');
  assert.deepEqual(kinds(), ['photo_result'], '« je lis » went out with the first read');
  assert.equal(state.readCalls[0].timeoutMs, 150_000);
  assert.deepEqual(state.replans[0].pieces, [...SHEET, ...REST]);
  assert.deepEqual(slotsTaken(), []);
  assert.equal(state.reserveCalls, 1);
});

// After « je la relis », never « take it again », and never a third read.
test('the read again fails too : the pieces can be typed here', async () => {
  for (const read of [{ status: 'error', rateLimited: false, httpStatus: 0 }, { status: 'unreadable' }]) {
    reset();
    state.read = read;
    assert.equal(await quietly(() => run({ retry: true, followUpSlot: 1 })), 'handled');
    assert.deepEqual(state.retries, []);
    assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.followUpFailed('ar', LINK, 'type'), kind: 'photo_failed' }]);
  }
  // It had the plan's last slot.
  reset();
  state.read = { status: 'unreadable' };
  await quietly(() => run({ retry: true, followUpSlot: 2 }));
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.followUpFailed('ar', LINK, 'none'));
});

test('the read again finds the plan gone : an answer still, after « je la relis »', async () => {
  reset();
  state.planned = null;
  assert.equal(await quietly(() => run({ retry: true, followUpSlot: 1 })), 'handled');
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.ourFault.ar, kind: 'photo_failed' }]);
  assert.equal(state.readCalls.length, 0);
});

// Two photos in one delivery are handled one after the other, in the same
// 60 s: the second must not start a read the request cannot finish.
test('too little of the request is left to read : the read starts in a request of its own at once', async () => {
  reset();
  assert.equal(await quietly(() => run({ spentMs: 38_000 })), 'handled');
  assert.equal(state.readCalls.length, 0);
  assert.deepEqual(state.retries, [1]);
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.retrying.ar);

  // Enough left: read here, with what is left.
  reset();
  await run({ spentMs: 20_000 });
  assert.equal(state.readCalls[0].timeoutMs, 25_000);
  assert.deepEqual(state.retries, []);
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
  state.reservations = [{ status: 'busy' }];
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

test('the read again of a first photo never merges : the answer of the read it follows covers it', async () => {
  reset();
  assert.equal(await run({ retry: true }), 'silent');
  assert.equal(state.readCalls.length, 0);
  assert.equal(state.delivered.length, 0);
});

test('the answer to a new photo that could not be read : the plan, its link, everyday words, one thing to do', () => {
  for (const next of ['again', 'type', 'none']) {
    const ar = PHOTO_COPY.followUpFailed('ar', LINK, next);
    const fr = PHOTO_COPY.followUpFailed('fr', LINK, next);
    for (const text of [ar, fr]) assert.ok(text.includes(LINK));
    assert.match(ar, /المخطط ديالك/);
    assert.match(fr, /Votre plan/);
    // The plan may have been made again by another list meanwhile: never « stays the same ».
    assert.doesNotMatch(ar, /كيف ما هو/);
    assert.doesNotMatch(fr, /reste le même/);
    assert.doesNotMatch(ar, /دابا|سكان|الورشة/);
    assert.doesNotMatch(fr, /très vite|scann|atelier/i);
    assert.equal(/عاود صيفطها ليا هنا/.test(ar), next === 'again');
    assert.equal(/renvoyez-la-moi ici/.test(fr), next === 'again');
    assert.equal(/كتب ليا البياسات هنا/.test(ar), next === 'type');
    assert.equal(/Écrivez-moi les pièces ici/.test(fr), next === 'type');
  }
});
