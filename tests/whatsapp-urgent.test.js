const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// عصام أمير, 17/12/2026 15:04: a second sheet, his client with him, sent to the
// atelier three times. Owner: « pour ces cas tu fais l'exception ». One more
// sheet per number for someone in a hurry (src/lib/whatsapp/urgent.ts, the real
// one here). Store, media and reader are stubs.

const SHEET = [{ name: '', height: 185, width: 124, quantity: 1 }];
const SECOND = [
  { name: '', height: 53, width: 111.7, quantity: 4 },
  { name: '', height: 176.4, width: 24, quantity: 2 },
];
const WA = '212600000001';
const NOW = new Date('2026-12-17T18:30:00Z');
const MIN = 60 * 1000;
const URGENT_TEXT = 'معايا واحد كليان ضروري خاصني نوريه débitage';

const state = {};
function reset() {
  Object.assign(state, {
    reservation: { status: 'already', code: 'oldcode234' },
    served: { id: 'r1', code: 'oldcode234' },
    // Three hours and a half old: no list is merged into it any more.
    planned: {
      id: 'r1', code: 'oldcode234', pieces: SHEET, panel: { height: 278, width: 208 }, stated: null, typed: false,
      createdAt: new Date(NOW.getTime() - 210 * MIN),
    },
    texts: [{ text: URGENT_TEXT, at: new Date(NOW.getTime() - 5 * MIN) }],
    textsSince: [],
    rows: [],
    replaced: [],
    replans: [],
    read: { status: 'ok', pieces: SECOND, sheet: null },
    media: { ok: true, dataUrl: 'data:image/jpeg;base64,AAA', mimeType: 'image/jpeg', bytes: 3 },
    readCalls: 0,
    retries: [],
    delivered: [],
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  reservePhotoRead: async () => state.reservation,
  completePhotoRead: async () => assert.fail('no other read is completed'),
  failPhotoRead: async () => assert.fail('the first read is never failed'),
  newPhotoCode: () => 'n3wcode789',
  latestPhotoRead: async () => ({ pieceCount: 1, code: 'oldcode234' }),
  plannedPhotoRead: async () => state.planned,
  servedRead: async () => state.served,
  replacePhotoRead: async (db, id, change) => {
    state.replaced.push({ id, ...change });
    return true;
  },
  replanPhotoRead: async (db, id, change) => {
    state.replans.push({ id, ...change });
    return true;
  },
});
stubModule('@/lib/whatsapp/media', { fetchMediaDataUrl: async () => state.media });
stubModule('@/lib/vision/read-cut-list', {
  readCutList: async () => {
    state.readCalls += 1;
    return state.read;
  },
  readTypedCutList: async () => {
    state.readCalls += 1;
    return state.read;
  },
  classifyImage: async () => null,
});
stubModule('@/lib/whatsapp/store', {
  countBotMessages: async (db, waId, kind) => state.rows.filter((row) => row.kind === kind).length,
  // whatsapp_messages.wamid is unique: the first insert wins.
  recordOutbound: async (db, row) => {
    if (state.rows.some((other) => other.wamid === row.wamid)) return false;
    state.rows.push(row);
    return true;
  },
  lastBotWamid: async (db, waId, kind) => state.rows.filter((row) => row.kind === kind).at(-1)?.wamid ?? null,
  panelTextsSince: async (db, waId, since) => {
    state.textsSince.push(since);
    return state.texts.filter((item) => item.at >= since);
  },
});

const { handlePhoto } = loadTsModule('src/lib/whatsapp/photo.ts');
const { handleTypedList } = loadTsModule('src/lib/whatsapp/typed-list.ts');
const { saysUrgent, refusedPhoto, urgentRead } = loadTsModule('src/lib/whatsapp/urgent.ts');
const { PHOTO_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');
const { photoLink } = loadTsModule('src/lib/whatsapp/photo-summary.ts');

const deliver = async (text, kind) => {
  state.delivered.push({ text, kind });
  return true;
};
const photo = ({ lang = 'ar', cap = 300, mediaId = 'M2', ...over } = {}) =>
  handlePhoto({
    clock: () => 0,
    db: {},
    config: { photoDailyCap: cap, accessToken: 't', graphVersion: 'v23.0' },
    event: { type: 'inbound', wamid: `w-${mediaId}`, waId: WA, profileName: null, kind: 'image', text: null, referral: null, mediaId },
    lang,
    now: NOW,
    deliver,
    scheduleRetry: async (slot, urgent) => {
      state.retries.push([slot, urgent]);
      return true;
    },
    waitForRead: async () => 'done',
    ...over,
  });
const typed = (text = '53x111,7x4\n176,4x24x2') =>
  handleTypedList({ db: {}, config: { photoDailyCap: 300 }, waId: WA, text, lang: 'ar', now: NOW, deliver });
const kinds = () => state.delivered.map((item) => item.kind);
const quietly = async (fn) => {
  const { log, error } = console;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    Object.assign(console, { log, error });
  }
};

test('who is in a hurry : the words of the day, in darija, Arabic and French', () => {
  for (const text of [
    URGENT_TEXT,
    'السلام عليكم خويا شوف ليا غير هادي وديك الساعة أنا غادي نفتح الحساب ضروري',
    'أنا مزروب الله يخليك',
    'الكليان واقف قدامي',
    'الزبون كيتسنى',
    'بغيتها بالزربة',
    "C'est urgent svp",
    'Je suis pressé',
    'Le client est devant moi',
    'ana mazroub khoya',
  ]) assert.equal(saysUrgent(text), true, text);
});

test('who is not : a question about sign-up, a client without hurry, a negation', () => {
  for (const text of [
    'واش ضروري نتسجل؟',
    'ضروري ندير حساب؟',
    'ماشي مزروب خد راحتك',
    'عندي كليان بغا كوزينة',
    "Ce n'est pas urgent",
    'Je ne suis pas pressé',
    'Mon client veut une cuisine',
    'panneau aggloméré pressé 18 mm',
    'شحال الثمن؟',
    '180x60x2',
    '',
  ]) assert.equal(saysUrgent(text), false, text);
});

test('in a hurry, then a photo hours after the plan : read, on a plan of its own', async () => {
  reset();
  assert.equal(await photo(), 'handled');
  assert.deepEqual(kinds(), ['photo_reading', 'photo_result']);
  // Never added to the first sheet (another colour of panel).
  assert.deepEqual(state.replaced.map((r) => [r.id, r.code, r.pieces]), [['r1', 'n3wcode789', SECOND]]);
  assert.equal(state.replaced[0].now, NOW, 'a new link, with 24 hours of its own');
  assert.equal(state.replans.length, 0);
  assert.ok(state.delivered[1].text.startsWith(PHOTO_COPY.urgent.ar));
  assert.ok(state.delivered[1].text.endsWith(photoLink('n3wcode789')));
});

test('nobody in a hurry : the « already read » answer, the model is not called, the photo is remembered', async () => {
  reset();
  state.texts = [{ text: 'شحال الثمن؟', at: NOW }];
  assert.equal(await photo(), 'handled');
  assert.deepEqual(kinds(), ['photo_already']);
  assert.equal(state.readCalls, 0);
  assert.equal(await refusedPhoto({}, WA, NOW), 'M2');
});

test('said more than two hours before, or by the bot : it does not count', async () => {
  reset();
  state.texts = [
    { text: URGENT_TEXT, at: new Date(NOW.getTime() - 121 * MIN) },
    { text: 'ضروري', at: NOW, noted: true },
  ];
  await photo();
  assert.deepEqual(kinds(), ['photo_already']);
});

test('once per number : the next sheet goes to the atelier', async () => {
  reset();
  await photo();
  state.delivered = [];
  assert.equal(await photo({ mediaId: 'M3' }), 'handled');
  assert.deepEqual(kinds(), ['photo_already']);
  assert.equal(state.readCalls, 1);
  assert.equal(await urgentRead({}, WA, NOW, URGENT_TEXT), null);
});

test('the reading is turned off : no exception', async () => {
  reset();
  await photo({ cap: 0 });
  assert.deepEqual(kinds(), ['photo_already']);
  assert.equal(state.readCalls, 0);
});

test('a plan minutes old still takes the photo as its rest (PR #260), the exception is not used', async () => {
  reset();
  state.planned = { ...state.planned, createdAt: new Date(NOW.getTime() - MIN) };
  await photo();
  assert.equal(state.replans.length, 1);
  assert.equal(state.replaced.length, 0);
  assert.ok(await urgentRead({}, WA, NOW, URGENT_TEXT));
});

test('the photo cannot be read : taken again once, then the atelier ; the exception is not used up by one failure', async () => {
  reset();
  state.read = { status: 'unreadable' };
  await quietly(() => photo());
  assert.deepEqual(state.delivered.at(-1), { text: PHOTO_COPY.unreadable.ar, kind: 'photo_failed' });
  await quietly(() => photo({ mediaId: 'M3' }));
  assert.deepEqual(state.delivered.at(-1), { text: PHOTO_COPY.alreadyAgain.ar, kind: 'photo_failed' });
  state.delivered = [];
  await photo({ mediaId: 'M4' });
  assert.deepEqual(kinds(), ['photo_already'], 'two tries at most');
});

test('stopped on our side : read again in a request of its own, as an urgent sheet', async () => {
  reset();
  state.media = { ok: false, reason: 'http', status: 500 };
  await quietly(() => photo());
  assert.deepEqual(state.retries, [[1, true]]);
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.retrying.ar);
});

// The refused photo, read once the person says why (the webhook starts it in a request of its own).
test('the read started by the webhook : the plan, no other try taken, « je lis » not said twice', async () => {
  reset();
  state.texts = [];
  assert.equal(await photo({ retry: true, urgentSlot: 1 }), 'handled');
  assert.deepEqual(kinds(), ['photo_result']);
  assert.deepEqual(state.replaced[0].pieces, SECOND);
  assert.deepEqual(state.rows.filter((row) => row.kind === 'photo_urgent_claim'), []);

  reset();
  state.media = { ok: false, reason: 'http', status: 500 };
  await quietly(() => photo({ retry: true, urgentSlot: 1 }));
  assert.deepEqual(state.retries, [], 'never a third read');
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.ourFault.ar);
});

test('two photos together : one plan of its own, the other merged into it', async () => {
  reset();
  const first = photo();
  const second = photo({ mediaId: 'M3' });
  // What the number holds once the first is stored.
  state.planned = { ...state.planned, code: 'n3wcode789', pieces: SECOND, createdAt: new Date(NOW.getTime() - 210 * MIN) };
  await Promise.all([first, second]);
  assert.equal(state.replaced.length, 1);
  assert.equal(state.replans.length, 1);
});

test('too many pieces, or a lookup that fails : an answer, never silence', async () => {
  reset();
  state.read = { status: 'ok', pieces: [{ name: '', height: 33, width: 22, quantity: 901 }], sheet: null };
  await photo({ lang: 'fr' });
  assert.equal(state.delivered.at(-1).text, PHOTO_COPY.tooBig('fr', 901));
  assert.equal(state.replaced.length, 0);
});

test('measures typed by someone in a hurry : planned ; without hurry, the assistant answers', async () => {
  reset();
  assert.equal(await typed(), 'handled');
  assert.deepEqual(state.replaced.map((r) => [r.pieces, r.summary.typed]), [[SECOND, true]]);
  assert.ok(state.delivered[0].text.startsWith(PHOTO_COPY.urgent.ar));

  reset();
  state.texts = [];
  assert.equal(await typed(), 'fallback');
  assert.equal(state.readCalls, 0);
});

test('the line said with the plan : one more sheet, the next ones elsewhere, everyday words', () => {
  assert.match(PHOTO_COPY.urgent.ar, /الموقع/);
  assert.match(PHOTO_COPY.urgent.fr, /atelier/);
  assert.doesNotMatch(PHOTO_COPY.urgent.ar, /دابا|سكان|توبتيميزي|كريدي|البوت/);
  assert.doesNotMatch(PHOTO_COPY.urgent.fr, /très vite|scann|bot/i);
});
