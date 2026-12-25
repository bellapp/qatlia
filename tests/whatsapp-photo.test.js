const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// The photo flow of the WhatsApp bot (plan 2026-11-19, Task 5): reserve the
// number's one read, say "je lis", download, read, summarise, store, answer.
// Store, media and reader are stubs; summary and copy are the real ones.

const state = {};
function reset() {
  Object.assign(state, {
    reservation: { status: 'reserved', id: 'r1' },
    reserveError: null,
    reserveCalls: [],
    completed: [],
    failed: [],
    failures: [],
    waiting: 0,
    media: { ok: true, dataUrl: 'data:image/jpeg;base64,AAA', mimeType: 'image/jpeg', bytes: 3 },
    mediaCalls: [],
    read: { status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 2 }], sheet: null },
    readError: null,
    readCalls: [],
    uprightCalls: [],
    turned: null,
    kind: null,
    carcasses: [],
    choices: [],
    choiceResult: true,
    classifyCalls: [],
    alreadyCount: 0,
    alreadyDay: 0,
    countCalls: [],
    claims: new Set(),
    claimCalls: [],
    delivered: [],
    texts: [],
    textsError: null,
    textsCalls: [],
    captionsOf: [],
    latest: null,
    latestError: null,
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  reservePhotoRead: async (db, waId, now, cap) => {
    state.reserveCalls.push({ waId, cap });
    if (state.reserveError) throw state.reserveError;
    return state.reservation;
  },
  completePhotoRead: async (db, id, result) => {
    state.completed.push({ id, ...result });
  },
  failPhotoRead: async (db, id, failure) => {
    state.failed.push(id);
    state.failures.push(failure);
  },
  newPhotoCode: () => 'k7m2qx9dab',
  latestPhotoRead: async () => {
    if (state.latestError) throw state.latestError;
    return state.latest;
  },
  // No plan a new photo could be merged into (tests/whatsapp-photo-follow-up.test.js has them):
  // a number already served gets the « already read » answer.
  plannedPhotoRead: async () => null,
});
stubModule('@/lib/whatsapp/media', {
  fetchMediaDataUrl: async (config, mediaId) => {
    state.mediaCalls.push(mediaId);
    return state.media;
  },
});
stubModule('@/lib/vision/read-cut-list', {
  readCutList: async (dataUrl, options) => {
    state.readCalls.push({ dataUrl, options });
    if (state.readError) throw state.readError;
    return state.read;
  },
  classifyImage: async (dataUrl, options) => {
    state.classifyCalls.push({ dataUrl, options });
    return state.kind ? { kind: state.kind, carcasses: state.carcasses } : null;
  },
});
stubModule('@/lib/vision/upright', {
  uprightPhoto: async (dataUrl, options) => {
    state.uprightCalls.push({ dataUrl, options });
    return { dataUrl: state.turned ?? dataUrl, turns: state.turned ? 1 : 0, questions: 1 };
  },
});
stubModule('@/lib/whatsapp/store', {
  countBotMessages: async (db, waId, kind, since) => {
    state.countCalls.push({ kind, since });
    if (kind === 'photo_waiting') return state.waiting;
    // Over the last day: the "already read" answers sent before (alreadyAgainText).
    if (kind === 'photo_already' && NOW.getTime() - since.getTime() > 60_000) return state.alreadyDay;
    return state.alreadyCount;
  },
  // whatsapp_messages.wamid is unique: the first insert of a claim wins.
  recordOutbound: async (db, row) => {
    state.claimCalls.push(row);
    if (state.claims.has(row.wamid)) return false;
    state.claims.add(row.wamid);
    return true;
  },
  panelTextsSince: async (db, waId, since, captionOf) => {
    state.textsCalls.push({ waId, since });
    state.captionsOf.push(captionOf);
    if (state.textsError) throw state.textsError;
    return state.texts;
  },
});

const { handlePhoto } = loadTsModule('src/lib/whatsapp/photo.ts');
const { PHOTO_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');
const { photoLink } = loadTsModule('src/lib/whatsapp/photo-summary.ts');
const { looksLikeMeasurements } = loadTsModule('src/lib/whatsapp/router.ts');
const { DRAWING_BUTTONS, ATELIER_LINK } = loadTsModule('src/lib/whatsapp/copy.ts');
const { piecesFromCarcasses, proposalText } = loadTsModule('src/lib/whatsapp/drawing-pieces.ts');

const WA = '212600000001';
const NOW = new Date('2026-11-19T12:00:00Z');
const CONFIG = { photoDailyCap: 300, accessToken: 't', graphVersion: 'v23.0' };
const event = (over = {}) => ({ type: 'inbound', wamid: 'w1', waId: WA, profileName: null, kind: 'image', text: null, referral: null, mediaId: 'M1', ...over });

/** The clock stands still unless a test moves it. */
function run(over = {}, lang = 'fr', clock = () => 0, extra = {}) {
  return handlePhoto({
    ...extra,
    clock,
    db: {},
    config: CONFIG,
    event: event(over),
    lang,
    now: NOW,
    deliver: async (text, kind) => {
      state.delivered.push({ text, kind });
      return true;
    },
  });
}

test('a first photo : "je lis", then the summary with the link, and the read is stored', async () => {
  reset();
  assert.equal(await run(), 'handled');
  assert.deepEqual(state.reserveCalls, [{ waId: WA, cap: 300 }]);
  assert.deepEqual(state.mediaCalls, ['M1']);
  // A low reasoning effort: the read again of سعيد (09/12/2026) spent its tokens reasoning.
  assert.deepEqual(state.readCalls, [{ dataUrl: 'data:image/jpeg;base64,AAA', options: { readPanel: true, timeoutMs: 40000, diagnose: true, reasoningEffort: 'low' } }]);
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_result']);
  assert.equal(state.delivered[0].text, PHOTO_COPY.reading.fr);
  assert.ok(state.delivered[1].text.endsWith(photoLink('k7m2qx9dab')));
  assert.equal(state.completed.length, 1);
  const done = state.completed[0];
  assert.equal(done.id, 'r1');
  assert.equal(done.code, 'k7m2qx9dab');
  assert.deepEqual(done.summary.sheet, { height: 278, width: 208 });
  assert.equal(done.now, NOW);
  assert.deepEqual(state.failed, []);
});

test('the reply follows the language', async () => {
  reset();
  await run({}, 'ar');
  assert.equal(state.delivered[0].text, PHOTO_COPY.reading.ar);
  assert.match(state.delivered[1].text, /تقرات/);
});

test('a photo without a media id : hint, nothing reserved', async () => {
  reset();
  assert.equal(await run({ mediaId: null }), 'hint');
  assert.equal(state.reserveCalls.length, 0);
});

test('another read of this number is running : silent, no read, the photo is marked as waiting', async () => {
  reset();
  state.reservation = { status: 'busy' };
  // Still running once the wait is over (the wait itself: tests/whatsapp-photo-follow-up.test.js).
  assert.equal(await run({}, 'fr', () => 0, { waitForRead: async () => 'running' }), 'silent');
  assert.equal(state.delivered.length, 0);
  assert.equal(state.readCalls.length, 0);
  assert.deepEqual(state.claimCalls, [
    { waId: WA, wamid: 'claim:photo_waiting:w1', direction: 'bot', kind: 'photo_waiting', body: null },
  ]);
});

// azzeadden, 23/11/2026: two sheets sent together, the plan was the first
// one's 45 pieces, and nothing said the second had not been read.
for (const lang of ['ar', 'fr']) {
  test(`photos sent with the one read (${lang}) : after the plan, one message says the plan is of one photo`, async () => {
    reset();
    state.waiting = 3;
    assert.equal(await run({}, lang), 'handled');
    assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_result', 'photo_already']);
    assert.equal(state.delivered[2].text, PHOTO_COPY.others[lang]);
    const waiting = state.countCalls.find((c) => c.kind === 'photo_waiting');
    assert.equal(NOW.getTime() - waiting.since.getTime(), 5000);
  });
}

// abdellah, 08/12/2026: two photos 10 s apart, the first read stopped and
// started again; the plan never mentioned the second photo, marked waiting
// before the read again began.
test('the read again counts the waiting photos from when the photo came', async () => {
  reset();
  state.waiting = 1;
  const photoCameAt = new Date(NOW.getTime() - 50_000);
  const outcome = await handlePhoto({
    clock: () => 0,
    db: {},
    config: CONFIG,
    event: event(),
    lang: 'ar',
    now: NOW,
    retry: true,
    photosSince: photoCameAt,
    deliver: async (text, kind) => {
      state.delivered.push({ text, kind });
      return true;
    },
  });
  assert.equal(outcome, 'handled');
  const waiting = state.countCalls.find((c) => c.kind === 'photo_waiting');
  assert.equal(photoCameAt.getTime() - waiting.since.getTime(), 5000);
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.others.ar);
});

test('one photo alone : nothing after the plan', async () => {
  reset();
  await run();
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_result']);
});

test('photos sent together, the read failed : only the failed-read text', async () => {
  reset();
  state.waiting = 1;
  state.read = { status: 'unreadable' };
  await run();
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
});

test('a photo that came once the read was stored got the "already read" text : not told twice', async () => {
  reset();
  state.reservation = { status: 'already', code: 'k7m2qx9dab' };
  await run({ wamid: 'w2' });
  state.reservation = { status: 'reserved', id: 'r1' };
  state.waiting = 1;
  await run();
  assert.equal(state.delivered.filter((d) => d.kind === 'photo_already').length, 1);
});

test('a failing lookup of the other photos never undoes the plan', async () => {
  reset();
  Object.defineProperty(state, 'waiting', { configurable: true, get: () => { throw new Error('db down'); } });
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(await run(), 'handled');
  } finally {
    console.error = original;
    Object.defineProperty(state, 'waiting', { configurable: true, writable: true, enumerable: true, value: 0 });
  }
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_result']);
  assert.deepEqual(state.failed, []);
});

test('the other-photos text: one photo read, the others in the atelier, never "send it again"', () => {
  assert.match(PHOTO_COPY.others.ar, /فالموقع/);
  assert.match(PHOTO_COPY.others.fr, /atelier/);
  assert.doesNotMatch(PHOTO_COPY.others.ar, /عاود|سكان|الأولى/);
  assert.doesNotMatch(PHOTO_COPY.others.fr, /renvoyez|première/i);
});

// الحمد الله, 23/11/2026: a clear sheet, « take the photo again » 32 s after
// "je lis". The read gets the time the route has left, up to 40 s.
test('the read gets what is left of 45 s, at most 40 s', async () => {
  reset();
  let t = 0;
  // Entry at 0, then 12 s gone (a slow download) when the read starts.
  const clock = () => {
    const value = t;
    t = 12_000;
    return value;
  };
  await run({}, 'fr', clock);
  assert.equal(state.readCalls[0].options.timeoutMs, 33_000);
});

// 25/12/2026: about 8 recent photos of 45 come lying on their side.
test('a photo on its side is read upright; what it shows is asked on the photo as it came', async () => {
  reset();
  state.turned = 'data:image/jpeg;base64,DROITE';
  state.read = { status: 'unreadable' };
  await run();
  assert.equal(state.uprightCalls[0].dataUrl, 'data:image/jpeg;base64,AAA');
  assert.equal(state.readCalls[0].dataUrl, 'data:image/jpeg;base64,DROITE');
  assert.equal(state.classifyCalls[0].dataUrl, 'data:image/jpeg;base64,AAA');
});

test('turning the photo leaves the read 15 s at least, and its time is taken off the read', async () => {
  reset();
  let t = 0;
  // Entry at 0, 12 s gone when the photo is turned, 18 s when the read starts.
  const times = [0, 12_000];
  const clock = () => times[t++] ?? 18_000;
  await run({}, 'fr', clock);
  assert.equal(state.uprightCalls[0].options.timeoutMs, 18_000);
  assert.equal(state.readCalls[0].options.timeoutMs, 27_000);
});

// 🤲, 28/11/2026: a photo 2 min 20 s after an "already read" answer got
// nothing at all (the window was 10 minutes). الحمدلله 🤲🏼, 14/12/2026: one
// 57 s after got nothing either (the window was 1 minute). Only photos sent
// together share one answer.
test('a number already served gets its link and the atelier, once per 30 seconds', async () => {
  reset();
  state.reservation = { status: 'already', code: 'k7m2qx9dab' };
  assert.equal(await run(), 'handled');
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.already('fr', photoLink('k7m2qx9dab')), kind: 'photo_already' }]);
  assert.equal(state.countCalls[0].kind, 'photo_already');
  assert.equal(NOW.getTime() - state.countCalls[0].since.getTime(), 30 * 1000);
  assert.equal(state.readCalls.length, 0);

  state.alreadyCount = 1;
  state.delivered = [];
  assert.equal(await run(), 'silent');
  assert.equal(state.delivered.length, 0);
});

// anas, 20/11/2026: five photos at once got four identical « الورقة الأولى
// ديالك تقرات » in two seconds. Each passed the 10-minute check before any
// answer was stored; a claim on the unique wamid lets one answer through.
test('photos arriving together get one "already read" answer, not one each', async () => {
  reset();
  state.reservation = { status: 'already', code: 'k7m2qx9dab' };
  const outcomes = await Promise.all([run(), run(), run(), run(), run()]);
  assert.equal(state.delivered.length, 1);
  assert.deepEqual(outcomes.filter((o) => o === 'handled').length, 1);
  assert.deepEqual(outcomes.filter((o) => o === 'silent').length, 4);
  const claim = state.claimCalls.find((row) => row.kind === 'photo_already_claim');
  assert.equal(claim.direction, 'bot');
  assert.match(claim.wamid, new RegExp(`^claim:photo_already:${WA}:\\d+$`));
});

// رضوان, 08/12/2026: « عندي 18 باب بانو 77/65 » typed, his plan, then a photo
// answered « الورقة الأولى ديالك تقرات »: he had sent no sheet.
test('a number served from typed measurements: told its measurements were computed, not its sheet read', async () => {
  for (const lang of ['ar', 'fr']) {
    reset();
    state.reservation = { status: 'already', code: 'k7m2qx9dab', typed: true };
    await run({}, lang);
    assert.equal(state.delivered[0].text, PHOTO_COPY.already(lang, photoLink('k7m2qx9dab'), true));
  }
  // A photo first read keeps its text, and the two differ.
  assert.notEqual(PHOTO_COPY.already('ar', 'L', true), PHOTO_COPY.already('ar', 'L'));
});

test('an expired first read : the atelier only', async () => {
  reset();
  state.reservation = { status: 'already', code: null };
  await run();
  assert.equal(state.delivered[0].text, PHOTO_COPY.already('fr', null));
});

// Morad Drissi, Salam, mohamex, الحمدلله (14/12/2026): new photos, other files,
// all told « الورقة ديالك تقرات من قبل », as if the same sheet came back. Only
// the first sheet was read: that is all the text may say, link or not.
test('the "already read" text never says this photo is the sheet read before', () => {
  for (const link of [null, 'L']) {
    assert.ok(PHOTO_COPY.already('ar', link).startsWith('الورقة الأولى ديالك تقرات'), PHOTO_COPY.already('ar', link));
    assert.ok(PHOTO_COPY.already('fr', link).startsWith('Votre première fiche'), PHOTO_COPY.already('fr', link));
  }
});

// ✌️✌️✌️✌️ (13-14/12/2026): the same long text three times; mohamex twice
// in 33 minutes. After a first one that day, a short line for the atelier.
test('a number told already today gets a short line for the atelier, not the same long text', async () => {
  for (const lang of ['ar', 'fr']) {
    reset();
    state.reservation = { status: 'already', code: 'k7m2qx9dab' };
    state.alreadyDay = 1;
    assert.equal(await run({}, lang), 'handled');
    assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.alreadyAgain[lang], kind: 'photo_already' }]);
    const day = state.countCalls.find((c) => c.kind === 'photo_already' && NOW.getTime() - c.since.getTime() > 60_000);
    assert.equal(NOW.getTime() - day.since.getTime(), 24 * 60 * 60 * 1000);
    assert.ok(PHOTO_COPY.alreadyAgain[lang].length < PHOTO_COPY.already(lang, 'L').length);
    assert.ok(PHOTO_COPY.alreadyAgain[lang].includes(ATELIER_LINK));
  }
});

// mohammed, 20/12/2026: the photo of his sheet got « open this link and take
// the photo again there », the assistant then « send it here », and the photo
// he sent 2 minutes later got nothing. The photo read shut for the day: type
// the measurements here, and every photo gets that answer.
test('too many failed reads today : type the measurements here, never the site, never silence', async () => {
  for (const lang of ['ar', 'fr']) {
    reset();
    state.reservation = { status: 'too_many_failures' };
    assert.equal(await run({}, lang), 'handled');
    assert.equal(state.mediaCalls.length, 0);
    assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.typeMeasurements[lang], kind: 'photo_failed' }]);
    assert.ok(!PHOTO_COPY.typeMeasurements[lang].includes(ATELIER_LINK));
  }
  assert.match(PHOTO_COPY.typeMeasurements.ar, /كتب ليا القياسات هنا/);
  assert.match(PHOTO_COPY.typeMeasurements.ar, /180x60x2/);
  assert.doesNotMatch(PHOTO_COPY.typeMeasurements.ar, /عاود|سكان|ورقة|دابا/);
  assert.match(PHOTO_COPY.typeMeasurements.fr, /180x60x2/);
  assert.doesNotMatch(PHOTO_COPY.typeMeasurements.fr, /reprenez|renvoyez|feuille/i);
});

for (const status of ['daily_cap', 'unavailable']) {
  test(`reservation ${status} : hint, no download`, async () => {
    reset();
    state.reservation = { status };
    assert.equal(await run(), 'hint');
    assert.equal(state.mediaCalls.length, 0);
    assert.equal(state.delivered.length, 0);
  });
}

test('a reservation that throws : hint', async () => {
  reset();
  state.reserveError = new Error('db down');
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(await run(), 'hint');
  } finally {
    console.error = original;
  }
  assert.equal(state.delivered.length, 0);
});

test('no time left : the read still has a deadline, never none', async () => {
  reset();
  let t = 0;
  const clock = () => {
    const value = t;
    t = 45_000;
    return value;
  };
  await run({}, 'fr', clock);
  assert.equal(state.readCalls[0].options.timeoutMs, 1000);
});

/** After "je lis", a failure is always answered: the failed-read text, never the (cooldown-bound) hint. */
const answeredAsFailed = (text = PHOTO_COPY.unreadable.fr) => {
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
  assert.equal(state.delivered[1].text, text);
  assert.deepEqual(state.failed, ['r1']);
};

for (const reason of ['lookup_refused', 'lookup_failed', 'download_failed']) {
  test(`a download ${reason} : the read is failed, and the photo is not blamed`, async () => {
    reset();
    state.media = { ok: false, reason, status: 400 };
    assert.equal(await run(), 'handled');
    answeredAsFailed(PHOTO_COPY.ourFault.fr);
    assert.equal(state.readCalls.length, 0);
    assert.equal(state.completed.length, 0);
  });
}

for (const reason of ['too_large', 'bad_type']) {
  test(`a photo refused as ${reason} : the unreadable text, as before`, async () => {
    reset();
    state.media = { ok: false, reason };
    await run();
    answeredAsFailed();
  });
}

test('a read unreadable : failed and answered as such', async () => {
  reset();
  state.read = { status: 'unreadable' };
  assert.equal(await run(), 'handled');
  answeredAsFailed();
  assert.equal(state.completed.length, 0);
});

for (const read of [
  { status: 'error', rateLimited: false, httpStatus: 0 },
  { status: 'error', rateLimited: false, httpStatus: 502 },
  { status: 'unavailable' },
]) {
  test(`a read ${read.status} ${read.httpStatus ?? ''} : failed, and the photo is not blamed`, async () => {
    reset();
    state.read = read;
    assert.equal(await run(), 'handled');
    answeredAsFailed(PHOTO_COPY.ourFault.fr);
    assert.equal(state.completed.length, 0);
  });
}

test('why a read failed, and after how long, is stored with it', async () => {
  const failureOf = async (read) => {
    reset();
    state.read = read;
    let t = 0;
    await run({}, 'fr', () => (t += 1000));
    return state.failures[0];
  };
  const timeout = await failureOf({ status: 'error', rateLimited: false, httpStatus: 0 });
  assert.equal(timeout.reason, 'read timeout');
  assert.ok(timeout.ms > 0);
  assert.equal((await failureOf({ status: 'error', rateLimited: false, httpStatus: 502 })).reason, 'read http 502');
  assert.equal((await failureOf({ status: 'unreadable' })).reason, 'read unreadable');
});

// N, 28/11/2026: the read ran out of time and he was asked « صيفط ليا نفس
// التصويرة مرة أخرى »: a sheet already sent is never asked for again.
test('the our-fault texts never ask for the photo again', () => {
  for (const text of [PHOTO_COPY.ourFault, PHOTO_COPY.retrying]) {
    assert.doesNotMatch(text.ar, /عاود صوّرها|مسطحة|دابا|مرة أخرى|صيفط ليا|عاود صيفط/);
    assert.doesNotMatch(text.fr, /reprenez|renvoyez|même photo/i);
  }
  assert.match(PHOTO_COPY.retrying.ar, /غادي نعاود نقراها/);
  assert.match(PHOTO_COPY.retrying.fr, /je la relis/);
});

// عمر, 08/12/2026: « التصويرة ديالك ما فيها حتى مشكل » at 06:52, then « ما
// قدرتش نقرا هاد الورقة، عاود صوّرها » at 06:53. The read again can still fail:
// the text says nothing about the photo, and promises an answer, not a plan.
test('the read-again text never says the photo is fine, nor that the plan will come', () => {
  assert.doesNotMatch(PHOTO_COPY.retrying.ar, /ما فيها حتى مشكل|المخطط/);
  assert.doesNotMatch(PHOTO_COPY.retrying.fr, /pas en cause|le plan/i);
  assert.match(PHOTO_COPY.retrying.ar, /الجواب يوصلك هنا/);
  assert.match(PHOTO_COPY.retrying.fr, /la réponse arrive ici/);
});

// حمدالله and D-EBRAHIM, 28/11/2026: « الفريق ديالنا غادي يصيفط ليك المخطط », and
// nobody sent it. Option B: the pieces typed in one message get the plan.
test('when the read and its read again fail: the pieces typed here, never a promise of the team', () => {
  assert.match(PHOTO_COPY.ourFault.ar, /كتب ليا البياسات هنا/);
  assert.match(PHOTO_COPY.ourFault.ar, /60x40x2/);
  assert.match(PHOTO_COPY.ourFault.fr, /longueur x largeur x nombre/);
  assert.match(PHOTO_COPY.ourFault.fr, /60x40x2/);
  assert.doesNotMatch(PHOTO_COPY.ourFault.ar, /الفريق|المستشار/);
  assert.doesNotMatch(PHOTO_COPY.ourFault.fr, /équipe|conseiller/i);
});

// 23/11/2026: a hand drawing of a kitchen and a photo of a fitted kitchen got
// « take the photo again »; the prospects resent nothing. A read with no
// pieces asks what the photo showed; the read is freed so typed pieces can be planned.
for (const kind of ['drawing', 'furniture']) {
  for (const lang of ['ar', 'fr']) {
    test(`a ${kind} instead of a list (${lang}) : the read is freed and the bot asks for the pieces`, async () => {
      reset();
      state.read = { status: 'unreadable' };
      state.kind = kind;
      assert.equal(await run({}, lang), 'handled');
      assert.deepEqual(state.classifyCalls, [{ dataUrl: 'data:image/jpeg;base64,AAA', options: { timeoutMs: 12000 } }]);
      assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
      assert.equal(state.delivered[1].text, PHOTO_COPY.notAList[kind][lang]);
      assert.deepEqual(state.failed, ['r1']);
    });
  }
}

// 11/12/2026: a drawing with its dimensions gets the list of its pieces, with
// « ✅ / ✏️ » buttons; the list is kept with the freed read for the « ✅ ».
const CARCASS = { height: 80, width: 60, depth: 56, dividers: 0, shelves: 1, doors: 1 };
const withChoice = () => ({
  deliverChoice: async (text, buttons) => {
    state.choices.push({ text, buttons });
    return state.choiceResult;
  },
});

for (const lang of ['ar', 'fr']) {
  test(`a drawing with its carcasses (${lang}) : the pieces proposed with buttons, and kept`, async () => {
    reset();
    state.read = { status: 'unreadable' };
    state.kind = 'drawing';
    state.carcasses = [CARCASS];
    assert.equal(await run({}, lang, () => 0, withChoice()), 'handled');
    const pieces = piecesFromCarcasses([CARCASS], lang);
    assert.deepEqual(state.choices, [{ text: proposalText([CARCASS], pieces, lang), buttons: DRAWING_BUTTONS[lang] }]);
    assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading']);
    assert.deepEqual(state.failed, ['r1']);
    assert.deepEqual(state.failures[0].details.proposal, pieces);
    assert.equal(state.failures[0].details.notAList, 'drawing');
  });
}

test('a drawing without carcasses, or without buttons to send : the pieces asked as before', async () => {
  for (const [carcasses, extra] of [[[], withChoice()], [[CARCASS], {}]]) {
    reset();
    state.read = { status: 'unreadable' };
    state.kind = 'drawing';
    state.carcasses = carcasses;
    await run({}, 'ar', () => 0, extra);
    assert.equal(state.choices.length, 0);
    assert.equal(state.delivered[1].text, PHOTO_COPY.notAList.drawing.ar);
    assert.equal(state.failures[0].details.proposal, undefined);
  }
});

// Final review 11/12/2026: a list the person never saw must never be planned by a later « ok ».
test('buttons that cannot be sent : the pieces asked as before, and no list kept', async () => {
  reset();
  state.read = { status: 'unreadable' };
  state.kind = 'drawing';
  state.carcasses = [CARCASS];
  state.choiceResult = false;
  await run({}, 'ar', () => 0, withChoice());
  assert.equal(state.choices.length, 1);
  assert.equal(state.delivered[1].text, PHOTO_COPY.notAList.drawing.ar);
  assert.equal(state.failures[0].details.proposal, undefined);
});

test('a list too long for one message with buttons : the pieces asked as before', async () => {
  reset();
  state.read = { status: 'unreadable' };
  state.kind = 'drawing';
  state.carcasses = Array.from({ length: 12 }, (_, i) => ({ ...CARCASS, width: 40 + i * 5 }));
  await run({}, 'ar', () => 0, withChoice());
  assert.equal(state.choices.length, 0);
  assert.equal(state.delivered[1].text, PHOTO_COPY.notAList.drawing.ar);
  assert.equal(state.failures[0].details.proposal, undefined);
});

test('only the usable carcasses are shown', async () => {
  reset();
  state.read = { status: 'unreadable' };
  state.kind = 'drawing';
  state.carcasses = [{ ...CARCASS, width: 10, dividers: 5 }, CARCASS];
  await run({}, 'ar', () => 0, withChoice());
  assert.equal(state.choices[0].text, proposalText([CARCASS], piecesFromCarcasses([CARCASS], 'ar'), 'ar'));
});

test('the drawing buttons never take the menu ids', () => {
  for (const lang of ['ar', 'fr']) {
    assert.deepEqual(DRAWING_BUTTONS[lang].map((b) => b.id), ['list_ok', 'list_edit']);
  }
  assert.deepEqual(DRAWING_BUTTONS.ar.map((b) => b.title), ['✅ صحيح', '✏️ بدّل']);
});

// daoulasimo4, 06/12/2026: a photo of a medical analysis got « ما قدرتش نقرا
// هاد الورقة، عاود صوّرها من قريب »: taking it again could not help. Another
// image says it is not a list, with the example sheet as the picture.
for (const lang of ['ar', 'fr']) {
  test(`another image instead of a list (${lang}) : the example sheet with its caption, the read is freed`, async () => {
    reset();
    state.read = { status: 'unreadable' };
    state.kind = 'other';
    const examples = [];
    const outcome = await handlePhoto({
      clock: () => 0,
      db: {},
      config: CONFIG,
      event: event(),
      lang,
      now: NOW,
      deliver: async (text, kind) => {
        state.delivered.push({ text, kind });
        return true;
      },
      deliverExample: async (caption) => {
        examples.push(caption);
        return true;
      },
    });
    assert.equal(outcome, 'handled');
    assert.deepEqual(examples, [PHOTO_COPY.otherExample[lang]]);
    assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading']);
    assert.deepEqual(state.failed, ['r1']);
    assert.equal(state.failures[0].details.notAList, 'other');
  });
}

test('another image, and the example cannot go out : the not-a-list text instead', async () => {
  for (const deliverExample of [async () => false, async () => { throw new Error('boom'); }, undefined]) {
    reset();
    state.read = { status: 'unreadable' };
    state.kind = 'other';
    const original = console.error;
    console.error = () => {};
    try {
      await handlePhoto({
        clock: () => 0,
        db: {},
        config: CONFIG,
        event: event(),
        lang: 'ar',
        now: NOW,
        deliver: async (text, kind) => {
          state.delivered.push({ text, kind });
          return true;
        },
        ...(deliverExample ? { deliverExample } : {}),
      });
    } finally {
      console.error = original;
    }
    assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
    assert.equal(state.delivered[1].text, PHOTO_COPY.notAList.other.ar);
  }
});

test('the other-image texts say it is not a list and ask for the sheet with the measures, never « take it again »', () => {
  for (const text of [PHOTO_COPY.notAList.other.ar, PHOTO_COPY.otherExample.ar]) {
    assert.match(text, /ماشي لائحة البياسات/);
    assert.match(text, /صيفط ليا تصويرة/);
    assert.match(text, /الطول × العرض × العدد/);
    assert.doesNotMatch(text, /عاود|من قريب|سكان|دابا/);
  }
  for (const text of [PHOTO_COPY.notAList.other.fr, PHOTO_COPY.otherExample.fr]) {
    assert.match(text, /n'est pas une liste de pièces/);
    assert.match(text, /longueur × largeur × nombre/);
    assert.doesNotMatch(text, /reprenez|de près/i);
  }
  // The caption sits under the example sheet: it points to it.
  assert.match(PHOTO_COPY.otherExample.ar, /بحال هادي/);
  assert.match(PHOTO_COPY.otherExample.fr, /comme celle-ci/);
});

test('a read with no pieces that is not a drawing : the unreadable text, as before', async () => {
  reset();
  state.read = { status: 'unreadable' };
  state.kind = null;
  await run();
  assert.equal(state.classifyCalls.length, 1);
  answeredAsFailed();
});

test('a read that failed (error, unavailable) or a list read : no classification', async () => {
  for (const read of [{ status: 'error', rateLimited: false, httpStatus: 502 }, { status: 'unavailable' }, { status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 2 }], sheet: null }]) {
    reset();
    state.read = read;
    state.kind = 'drawing';
    await run();
    assert.equal(state.classifyCalls.length, 0, read.status);
  }
});

test('a read with no pieces after more than 30 s : no classification, the unreadable text', async () => {
  reset();
  state.read = { status: 'unreadable' };
  state.kind = 'drawing';
  let t = 0;
  const clock = () => {
    const value = t;
    t += 31_000;
    return value;
  };
  await run({}, 'fr', clock);
  assert.equal(state.classifyCalls.length, 0);
  answeredAsFailed();
});

test('the not-a-list texts ask for the pieces typed in one message, never a new photo', () => {
  for (const kind of ['drawing', 'furniture']) {
    assert.match(PHOTO_COPY.notAList[kind].ar, /ميساج واحد/);
    assert.match(PHOTO_COPY.notAList[kind].ar, /72x56x2/);
    assert.doesNotMatch(PHOTO_COPY.notAList[kind].ar, /عاود|سكان|ورقة/);
    assert.match(PHOTO_COPY.notAList[kind].fr, /un seul message/);
    assert.match(PHOTO_COPY.notAList[kind].fr, /72x56x2/);
    assert.doesNotMatch(PHOTO_COPY.notAList[kind].fr, /reprenez|renvoyez|feuille/i);
    // The owner, 05/12/2026: the pieces of a design are the carpenter's to
    // count; the bot only reminds him the pieces of a carcass, never computes them.
    assert.match(PHOTO_COPY.notAList[kind].ar, /عندك نتا/);
    assert.match(PHOTO_COPY.notAList[kind].ar, /الجناب/);
    assert.match(PHOTO_COPY.notAList[kind].ar, /الفوق والتحت/);
    assert.match(PHOTO_COPY.notAList[kind].ar, /الرفوف/);
    assert.match(PHOTO_COPY.notAList[kind].fr, /c'est vous/);
    assert.match(PHOTO_COPY.notAList[kind].fr, /côtés/);
    assert.match(PHOTO_COPY.notAList[kind].fr, /dessus et le dessous/);
    assert.match(PHOTO_COPY.notAList[kind].fr, /étagères/);
  }
  assert.ok(looksLikeMeasurements('72x56x2'), 'the example typed back is read as measurements');
});

// 11/12/2026 review: « الحساب ديال البياسات عندك نتا » read as « not my
// problem », and one line of example did not show what a whole list looks like.
test('the not-a-list texts are gentle and show the full list of one carcass', () => {
  for (const kind of ['drawing', 'furniture']) {
    const { ar, fr } = PHOTO_COPY.notAList[kind];
    assert.doesNotMatch(ar, /الحساب ديال البياسات عندك نتا/);
    assert.doesNotMatch(fr, /Le calcul des pièces, c'est vous ;/);
    // One word for the pieces: القطع, never البياسات.
    assert.doesNotMatch(ar, /البياسات/);
    for (const text of [ar, fr]) {
      for (const line of ['72x56x2', '56x56x2', '56x54x1']) assert.ok(text.includes(line), `${line} in ${kind}`);
      assert.ok(looksLikeMeasurements('72x56x2\n56x56x2\n56x54x1'), 'the example list is read as measurements');
    }
  }
  assert.match(PHOTO_COPY.notAList.drawing.ar, /رسم/);
  assert.match(PHOTO_COPY.notAList.furniture.ar, /تصويرة ديال/);
});

test('a reader that throws : failed and answered as such', async () => {
  reset();
  state.readError = new Error('boom');
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(await run(), 'handled');
  } finally {
    console.error = original;
  }
  answeredAsFailed(PHOTO_COPY.ourFault.fr);
});

// Raised from 300 to 900 pieces (owner, 21/11/2026), and answered with the
// count rather than the unreadable text: tests/whatsapp-photo-big-list.test.js.
test('a list over 900 pieces is not taken: freed and answered with its count, no summary', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 901 }], sheet: null };
  assert.equal(await run(), 'handled');
  assert.deepEqual(state.failed, ['r1']);
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
  assert.equal(state.delivered[1].text, PHOTO_COPY.tooBig('fr', 901));
  assert.equal(state.completed.length, 0);
});

test('lines without a usable size are dropped; none left : failed and answered', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: NaN, width: 40, quantity: 1 }, { name: '', height: 50, width: 40, quantity: 2 }], sheet: null };
  await run();
  assert.deepEqual(state.completed[0].pieces, [{ name: '', height: 50, width: 40, quantity: 2 }]);
  assert.doesNotMatch(state.delivered[1].text, /NaN/);
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: NaN, width: 40, quantity: 1 }], sheet: null };
  assert.equal(await run(), 'handled');
  answeredAsFailed();
});

test('nothing fits the panel : failed and answered, never "0 panneau"', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 300, width: 300, quantity: 1 }], sheet: null };
  assert.equal(await run(), 'handled');
  answeredAsFailed();
});

test('a panel read in mm or out of range falls back to the default panel', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 2 }], sheet: { height: 2800, width: 2070 } };
  await run();
  assert.deepEqual(state.completed[0].summary.sheet, { height: 278, width: 208 });
  assert.equal(state.completed[0].sheet, null);
});

/** A message of the prospect, `seconds` after the photo came (before it when negative). */
const said = (text, seconds) => ({ text, at: new Date(NOW.getTime() + seconds * 1000) });

// عمر, 08/12/2026: « اللوحة 280 على 122 » typed while his photo was read, then a plan on 278 × 208.
test('a panel typed or said while the photo is read is the one planned on, over the panel read on the sheet', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 2 }], sheet: { height: 250, width: 183 } };
  state.texts = [said('السلام', 10), said('اللوحة ديالي 280 على 122', 20)];
  await run();
  assert.deepEqual(state.textsCalls, [{ waId: WA, since: new Date(NOW.getTime() - 30 * 60_000) }]);
  assert.deepEqual(state.completed[0].summary.sheet, { height: 280, width: 122 });
  assert.deepEqual(state.completed[0].sheet, { height: 280, width: 122 });
});

test('of several panels typed, the last one is planned on', async () => {
  reset();
  state.texts = [said('280 على 210', 5), said('سمح ليا، 244x122', 15)];
  await run();
  assert.deepEqual(state.completed[0].summary.sheet, { height: 244, width: 122 });
});

// ismailamhih96, 05/12/2026: « 120x244 » alone, his panel, before his pieces.
test('before the photo, only a panel size typed alone counts: a piece of furniture in a sentence never does', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 2 }], sheet: { height: 280, width: 210 } };
  state.texts = [said('عندي دولاب 250 على 180', -600)];
  await run();
  assert.deepEqual(state.completed[0].summary.sheet, { height: 280, width: 210 });

  reset();
  state.texts = [said('120x244', -600), said('عندي دولاب 250 على 180', -300)];
  await run();
  assert.deepEqual(state.completed[0].summary.sheet, { height: 244, width: 120 });
});

test('no panel typed, or a lookup that fails: the panel read on the sheet, else the default', async () => {
  reset();
  state.texts = [said('عندي 210* 140', 5), said('شحال الثمن؟', 10)];
  await run();
  assert.deepEqual(state.completed[0].summary.sheet, { height: 278, width: 208 });

  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 50, width: 40, quantity: 2 }], sheet: { height: 250, width: 183 } };
  state.textsError = new Error('db down');
  const original = console.error;
  console.error = () => {};
  try {
    await run();
  } finally {
    console.error = original;
  }
  assert.deepEqual(state.completed[0].summary.sheet, { height: 250, width: 183 });
});

// الرزاق, 22/12/2026: « 244*122 » written under his photo, the plan on 278 × 208.
test("the panel written under the photo is the one planned on; one typed after it still wins", async () => {
  reset();
  state.texts = [said('244*122', 0)];
  await run({ wamid: 'w-caption', text: '244*122' });
  assert.deepEqual(state.captionsOf, ['w-caption'], 'the caption of this photo only');
  assert.deepEqual(state.completed[0].summary.sheet, { height: 244, width: 122 });

  reset();
  state.texts = [said('244*122', 0), said('280x210', 8)];
  await run({ text: '244*122' });
  assert.deepEqual(state.completed[0].summary.sheet, { height: 280, width: 210 });
});

test('the read again looks for a typed panel from when the photo came', async () => {
  reset();
  const photoAt = new Date(NOW.getTime() - 3 * 60_000);
  await handlePhoto({
    clock: () => 0,
    db: {},
    config: CONFIG,
    event: event(),
    lang: 'ar',
    now: NOW,
    retry: true,
    photosSince: photoAt,
    deliver: async (text, kind) => {
      state.delivered.push({ text, kind });
      return true;
    },
  });
  assert.deepEqual(state.textsCalls[0].since, new Date(photoAt.getTime() - 30 * 60_000));
  // Its caption is read back from the stored message: the read again has no text.
  assert.deepEqual(state.captionsOf, ['w1']);
});

test('once the read is stored, a failing result message never turns it into a failure', async () => {
  reset();
  const original = console.error;
  console.error = () => {};
  let outcome;
  try {
    outcome = await handlePhoto({
      db: {},
      config: CONFIG,
      event: event(),
      lang: 'fr',
      now: NOW,
      deliver: async (text, kind) => {
        if (kind === 'photo_result') throw new Error('outbound record failed');
        state.delivered.push({ text, kind });
        return true;
      },
    });
  } finally {
    console.error = original;
  }
  assert.equal(outcome, 'handled');
  assert.equal(state.completed.length, 1);
  assert.deepEqual(state.failed, []);
});

test('the failed-read text exists in both languages and asks for a new photo here', () => {
  // A failed read frees the number (failPhotoRead): the next photo is read again.
  assert.match(PHOTO_COPY.unreadable.fr, /renvoyez-la-moi ici/);
  assert.match(PHOTO_COPY.unreadable.ar, /صيفطها ليا هنا/);
});

// --- A read that stopped on our side is read again, in its own request ------

/** Like run(), with a retry starter that records its calls and answers `started`. */
function runWithRetry({ started = true, retry = false, over = {}, lang = 'fr', clock = () => 0 } = {}) {
  state.retryCalls = 0;
  return handlePhoto({
    clock,
    db: {},
    config: CONFIG,
    event: event(over),
    lang,
    now: NOW,
    retry,
    scheduleRetry: async () => {
      state.retryCalls += 1;
      // The number is freed before the retry starts: the retry reserves it again.
      state.failedWhenRetried = [...state.failed];
      return started;
    },
    deliver: async (text, kind) => {
      state.delivered.push({ text, kind });
      return true;
    },
  });
}

for (const read of [{ status: 'error', rateLimited: false, httpStatus: 0 }, { status: 'error', rateLimited: false, httpStatus: 502 }, { status: 'unavailable' }]) {
  test(`a read ${read.status} ${read.httpStatus ?? ''} : the number is freed, the read starts again, the prospect is told so`, async () => {
    reset();
    state.read = read;
    assert.equal(await runWithRetry(), 'handled');
    assert.equal(state.retryCalls, 1);
    assert.deepEqual(state.failedWhenRetried, ['r1']);
    assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
    assert.equal(state.delivered[1].text, PHOTO_COPY.retrying.fr);
  });
}

// 09/12/2026: the OpenRouter key was spent. Every read was refused at once,
// read again, refused again: « القراية طوّلات » and « ما قدرتش نقرا » one second apart.
test('a read refused for credit is not read again : one failed text only', async () => {
  reset();
  state.read = { status: 'error', rateLimited: false, httpStatus: 403, creditRefused: true };
  assert.equal(await runWithRetry(), 'handled');
  assert.equal(state.retryCalls, 0);
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
  assert.equal(state.delivered[1].text, PHOTO_COPY.ourFault.fr);
  assert.equal(state.failures[0].reason, 'read refused: credit');
});

test('a download that failed on our side is read again too', async () => {
  reset();
  state.media = { ok: false, reason: 'lookup_failed', status: 500 };
  await runWithRetry({ lang: 'ar' });
  assert.equal(state.retryCalls, 1);
  assert.equal(state.delivered[1].text, PHOTO_COPY.retrying.ar);
});

test('a photo we cannot read (too large, unreadable) is not read again', async () => {
  for (const setup of [
    () => (state.media = { ok: false, reason: 'too_large' }),
    () => (state.read = { status: 'unreadable' }),
  ]) {
    reset();
    setup();
    await runWithRetry();
    assert.equal(state.retryCalls, 0);
  }
});

test('the read again could not start : the team text, never "send it again"', async () => {
  reset();
  state.read = { status: 'error', rateLimited: false, httpStatus: 0 };
  await runWithRetry({ started: false });
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_reading', 'photo_failed']);
  assert.equal(state.delivered[1].text, PHOTO_COPY.ourFault.fr);
});

test('the read again : no "je lis", 150 s for the model, and a second failure asks for the pieces typed', async () => {
  reset();
  state.read = { status: 'error', rateLimited: false, httpStatus: 0 };
  assert.equal(await runWithRetry({ retry: true }), 'handled');
  assert.equal(state.readCalls[0].options.timeoutMs, 150_000);
  assert.equal(state.failures[0].details.attempt, 'again');
  assert.equal(state.retryCalls, 0, 'read again once only');
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.ourFault.fr, kind: 'photo_failed' }]);
  assert.deepEqual(state.failed, ['r1']);
});

// سعيد, 09/12/2026: « ما تعاودش تصيفطها » at 21:37, then the read again spent
// its 8000 tokens on reasoning, gave nothing, and at 21:38 he was told
// « عاود صوّرها ». After « je la relis », a read with nothing is never his photo's fault.
for (const read of [
  { status: 'unreadable' },
  { status: 'unreadable', diag: { category: 'empty', finishReason: 'length', model: 'm', ms: 55_000 } },
]) {
  test(`the read again finds nothing (${read.diag?.category ?? 'no pieces'}) : the pieces typed, never « take it again »`, async () => {
    reset();
    state.read = read;
    assert.equal(await runWithRetry({ retry: true, lang: 'ar' }), 'handled');
    assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.ourFault.ar, kind: 'photo_failed' }]);
    assert.deepEqual(state.failed, ['r1']);
  });
}

// The model cut short (finish reason « length ») or silent: our side, not the photo.
for (const diag of [{ category: 'empty', finishReason: 'length' }, { category: 'bad_json', finishReason: 'length' }, { category: 'empty', finishReason: 'stop' }]) {
  test(`a first read cut short (${diag.category}, ${diag.finishReason}) : read again, never « take it again »`, async () => {
    reset();
    state.read = { status: 'unreadable', diag: { ...diag, model: 'm', ms: 20_000 } };
    state.kind = 'drawing';
    assert.equal(await runWithRetry(), 'handled');
    assert.equal(state.retryCalls, 1);
    assert.equal(state.classifyCalls.length, 0, 'nothing was read: it is not asked what the photo shows');
    assert.equal(state.delivered[1].text, PHOTO_COPY.retrying.fr);
  });
}

test('the read again that works : the plan only', async () => {
  reset();
  assert.equal(await runWithRetry({ retry: true }), 'handled');
  assert.deepEqual(state.delivered.map((d) => d.kind), ['photo_result']);
  assert.equal(state.completed.length, 1);
});

test('the read again, another photo of the number is read or was read : nothing more to say', async () => {
  for (const reservation of [{ status: 'busy' }, { status: 'already', code: 'k7m2qx9dab' }]) {
    reset();
    state.reservation = reservation;
    assert.equal(await runWithRetry({ retry: true }), 'silent');
    assert.equal(state.delivered.length, 0);
    assert.equal(state.claimCalls.length, 0, 'not marked as a waiting photo');
  }
});

test('the read again, the number cannot be read any more today : the team text', async () => {
  for (const status of ['too_many_failures', 'daily_cap', 'unavailable']) {
    reset();
    state.reservation = { status };
    assert.equal(await runWithRetry({ retry: true }), 'handled');
    assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.ourFault.fr, kind: 'photo_failed' }]);
  }
});

// Mostafa Barke, 28/11/2026: a document instead of a photo got « ما قدرتش نحل
// هاد الرسالة ». A PDF is read like a photo; it is never asked what it shows.
test('a PDF sheet is read, never classified as a drawing', async () => {
  reset();
  state.media = { ok: true, dataUrl: 'data:application/pdf;base64,JVBE', mimeType: 'application/pdf', bytes: 4 };
  state.read = { status: 'unreadable' };
  state.kind = 'drawing';
  await run();
  assert.equal(state.readCalls[0].dataUrl, 'data:application/pdf;base64,JVBE');
  assert.equal(state.classifyCalls.length, 0);
  answeredAsFailed();
});

// --- azdine (+212669934646) and نورالدين (+212645064172), 28/11/2026: the
// example sheet sent back was read as their sheet (67 pieces) and used their
// one free read. The example is recognised and the read stays theirs.

const { EXAMPLE_SHEET_SHA256, EXAMPLE_SHEET_LINES } = loadTsModule('src/lib/whatsapp/example-sheet.ts');
const examplePieces = () => EXAMPLE_SHEET_LINES.map(([height, width, quantity]) => ({ name: '', height, width, quantity }));

test('the example sent back as it is (same sha256): "it is our example", nothing reserved, nothing read', async () => {
  reset();
  assert.equal(await run({ mediaSha256: EXAMPLE_SHEET_SHA256[0] }, 'ar'), 'handled');
  assert.equal(state.reserveCalls.length, 0);
  assert.equal(state.mediaCalls.length, 0);
  assert.equal(state.readCalls.length, 0);
  assert.deepEqual(state.delivered.map((d) => d.text), [PHOTO_COPY.example.ar]);
});

// Lakbir, 09/12/2026: his plan at 21:56, then the example sent back at 22:46
// was answered « send your own sheet », though his sheet was read already.
for (const lang of ['ar', 'fr']) {
  test(`the example sent back after a plan (${lang}): "it is our example", and his plan is there`, async () => {
    reset();
    state.latest = { pieceCount: 17, code: 'k7m2qx9dab' };
    assert.equal(await run({ mediaSha256: EXAMPLE_SHEET_SHA256[0] }, lang), 'handled');
    assert.deepEqual(state.delivered.map((d) => d.text), [PHOTO_COPY.exampleAfterPlan(lang, photoLink('k7m2qx9dab'))]);
    assert.ok(state.delivered[0].text.includes(photoLink('k7m2qx9dab')));
    assert.ok(!state.delivered[0].text.includes(lang === 'ar' ? 'صوّر' : 'Prenez'), 'no sheet asked for again');
    assert.equal(state.reserveCalls.length, 0);
  });
}

test('the example sent back after a plan whose link expired: no link, no sheet asked for', async () => {
  reset();
  state.latest = { pieceCount: 17, code: null };
  await run({ mediaSha256: EXAMPLE_SHEET_SHA256[0] }, 'ar');
  assert.deepEqual(state.delivered.map((d) => d.text), [PHOTO_COPY.exampleAfterPlan('ar', null)]);
  assert.ok(!PHOTO_COPY.exampleAfterPlan('ar', null).includes('صوّر'));
});

test('the example sent back, the plan lookup failing: the example text, as before', async () => {
  reset();
  state.latestError = new Error('db down');
  const original = console.error;
  console.error = () => {};
  try {
    await run({ mediaSha256: EXAMPLE_SHEET_SHA256[0] }, 'ar');
  } finally {
    console.error = original;
  }
  assert.deepEqual(state.delivered.map((d) => d.text), [PHOTO_COPY.example.ar]);
});

test('a photo of the example (other bytes, same lines): the read is freed and "it is our example"', async () => {
  reset();
  state.read = { status: 'ok', pieces: examplePieces(), sheet: null };
  assert.equal(await run({}, 'fr'), 'handled');
  assert.deepEqual(state.failed, ['r1'], 'the read is freed, not stored');
  assert.equal(state.completed.length, 0);
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.example.fr);
});

test('the example read a little differently (a few lines off, turned pieces) is still the example', async () => {
  reset();
  const pieces = examplePieces().slice(0, 20).map((p, i) => (i % 3 === 0 ? { ...p, height: p.width, width: p.height } : p));
  pieces[1] = { ...pieces[1], height: pieces[1].height + 0.4 };
  state.read = { status: 'ok', pieces, sheet: null };
  await run();
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.example.fr);
  assert.equal(state.completed.length, 0);
});

// Owner, 12/12/2026: the example became a simpler sheet of 10 lines, the
// chants shown as strokes under the sizes. Its photo sent back is the example
// too, and so is the old one still in old chats.
const { EXAMPLE_SIMPLE_LINES } = loadTsModule('src/lib/whatsapp/example-sheet.ts');

test('a photo of the simple example (10 lines, some turned) is the example: the read is freed', async () => {
  reset();
  const pieces = EXAMPLE_SIMPLE_LINES.map(([height, width, quantity], i) =>
    i % 2 ? { name: '', height: width, width: height, quantity } : { name: '', height, width, quantity },
  );
  assert.equal(pieces.length, 10);
  assert.equal(pieces.reduce((sum, p) => sum + p.quantity, 0), 27);
  state.read = { status: 'ok', pieces, sheet: null };
  assert.equal(await run({}, 'fr'), 'handled');
  assert.deepEqual(state.failed, ['r1']);
  assert.equal(state.completed.length, 0);
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.example.fr);
});

test('a real sheet mixing a few lines of each example gets its plan', async () => {
  reset();
  const pieces = [
    ...examplePieces().slice(0, 2),
    ...EXAMPLE_SIMPLE_LINES.slice(0, 2).map(([height, width, quantity]) => ({ name: '', height, width, quantity })),
    { name: '', height: 72, width: 56, quantity: 4 }, { name: '', height: 90, width: 30, quantity: 2 }, { name: '', height: 120, width: 45, quantity: 2 },
  ];
  state.read = { status: 'ok', pieces, sheet: null };
  await run();
  assert.equal(state.completed.length, 1);
});

test('a real sheet that shares a few sizes with the example gets its plan', async () => {
  reset();
  const pieces = [...examplePieces().slice(0, 3), { name: '', height: 72, width: 56, quantity: 4 }, { name: '', height: 90, width: 30, quantity: 2 }, { name: '', height: 120, width: 45, quantity: 2 }, { name: '', height: 33, width: 33, quantity: 6 }, { name: '', height: 210, width: 60, quantity: 2 }];
  state.read = { status: 'ok', pieces, sheet: null };
  await run();
  assert.equal(state.failed.length, 0);
  assert.equal(state.completed.length, 1);
  assert.notEqual(state.delivered.at(-1).text, PHOTO_COPY.example.fr);
});

test('the example message is in simple words', () => {
  assert.ok(PHOTO_COPY.example.ar.includes('مثال'));
  assert.ok(PHOTO_COPY.example.ar.includes('صوّر'));
  assert.ok(!PHOTO_COPY.example.ar.includes('سكانيها'));
  assert.ok(PHOTO_COPY.example.fr.toLowerCase().includes('exemple'));
});

// The owner must be able to tell why a sheet was not read (28/11/2026): the
// read's diagnosis, the attempt and the WhatsApp media id (to see the photo in
// YCloud) are stored with the failure.
test('a failed read stores its diagnosis, the attempt and the media id', async () => {
  reset();
  const diag = { category: 'timeout', model: 'google/gemini-3.8-flash', ms: 40000 };
  state.read = { status: 'error', rateLimited: false, httpStatus: 0, diag };
  let t = 0;
  await run({}, 'fr', () => (t += 1000));
  const [failure] = state.failures;
  assert.equal(failure.reason, 'read timeout');
  assert.deepEqual(failure.details, { attempt: 'first', mediaId: 'M1', wamid: 'w1', read: diag });
  assert.equal(state.readCalls[0].options.diagnose, true);
});

test('a failed download stores what the download said', async () => {
  reset();
  state.media = { ok: false, reason: 'download_failed', status: 503 };
  await run();
  assert.deepEqual(state.failures[0].details, { attempt: 'first', mediaId: 'M1', wamid: 'w1', media: { reason: 'download_failed', status: 503 } });
});

test('a drawing stores what the photo showed', async () => {
  reset();
  state.read = { status: 'unreadable', diag: { category: 'no_pieces', model: 'm', ms: 9000, lines: 0 } };
  state.kind = 'drawing';
  await run();
  assert.equal(state.failures[0].details.notAList, 'drawing');
  assert.equal(state.failures[0].details.read.category, 'no_pieces');
});

// Owner's call, 13/12/2026: a panel the rule misses, typed since the photo, is
// asked of the model; never one typed before it.
test('a panel the rule misses, typed while the photo is read: the model finds it, the plan takes it', async () => {
  reset();
  state.texts = [said('طول 280 عرض 210', 10)];
  const calls = [];
  await run({}, 'ar', () => 0, {
    askPanel: async (text) => {
      calls.push(text);
      return { height: 280, width: 210 };
    },
  });
  assert.deepEqual(calls, ['طول 280 عرض 210']);
  assert.deepEqual(state.completed[0].summary.sheet, { height: 280, width: 210 });
});

test('typed before the photo, or no model to ask: the default panel', async () => {
  reset();
  state.texts = [said('طول 280 عرض 210', -300)];
  const calls = [];
  await run({}, 'ar', () => 0, {
    askPanel: async (text) => {
      calls.push(text);
      return { height: 280, width: 210 };
    },
  });
  assert.equal(calls.length, 0);
  assert.deepEqual(state.completed[0].summary.sheet, { height: 278, width: 208 });

  reset();
  state.texts = [said('طول 280 عرض 210', 10)];
  await run({}, 'ar');
  assert.deepEqual(state.completed[0].summary.sheet, { height: 278, width: 208 });
});

// Final review, 13/12/2026: the prospect told « panneau noté » must get the plan on it,
// even when the photo's own call to the model fails (402, out of time).
test('a panel the bot said it noted is the one planned on, without asking the model again', async () => {
  reset();
  const { panelNoted } = loadTsModule('src/lib/whatsapp/copy.ts');
  state.texts = [said('طول 280 عرض 210', 10), { ...said(panelNoted('ar', { height: 280, width: 210 }), 14), noted: true }];
  const calls = [];
  await run({}, 'ar', () => 0, {
    askPanel: async (text) => {
      calls.push(text);
      return null;
    },
  });
  assert.equal(calls.length, 0);
  assert.deepEqual(state.completed[0].summary.sheet, { height: 280, width: 210 });
});

test('the model is asked once at most, for the latest message since the photo', async () => {
  reset();
  state.texts = [said('طول 280 عرض 210', 10), said('le grand 244 le petit 122', 20)];
  const calls = [];
  await run({}, 'ar', () => 0, {
    askPanel: async (text) => {
      calls.push(text);
      return null;
    },
  });
  assert.deepEqual(calls, ['le grand 244 le petit 122']);
  assert.deepEqual(state.completed[0].summary.sheet, { height: 278, width: 208 });
});
