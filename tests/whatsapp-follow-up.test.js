const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// What comes soon after the plan, for the same job (relecture du 15-16/12/2026:
// 5 of 11 photos refused as « a second sheet » were the sheet just planned,
// corrected, recopied, or its rest). ,🤷 sent his sheet again twice with a line
// completed; Brahim typed the rest of his list, then photographed the whole
// list recopied; marwa_mira sent two photos 9 s apart. Within two hours of the
// plan, and twice at most, the new list is merged into the same read: it
// replaces the plan when it is the same list again, it is added otherwise.

const SHEET = [
  { name: '', height: 215, width: 60, quantity: 4 },
  { name: '', height: 60, width: 60, quantity: 4 },
  { name: '', height: 180, width: 45, quantity: 2 },
  { name: '', height: 90, width: 30, quantity: 6 },
];
const REST = [
  { name: '', height: 90, width: 50, quantity: 1 },
  { name: '', height: 70, width: 49, quantity: 3 },
  { name: '', height: 36, width: 49, quantity: 2 },
];

const WA = '212600000001';
const NOW = new Date('2026-12-16T20:37:00Z');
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
    planned: plan(),
    plannedQueue: null,
    plannedError: null,
    replans: [],
    replanResults: [true],
    claimsUsed: 0,
    countCalls: [],
    countError: null,
    claims: new Set(),
    delivered: [],
    images: [],
    imageResult: true,
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  plannedPhotoRead: async () => {
    if (state.plannedError) throw state.plannedError;
    return state.plannedQueue && state.plannedQueue.length > 0 ? state.plannedQueue.shift() : state.planned;
  },
  replanPhotoRead: async (db, id, change) => {
    state.replans.push({ id, ...change });
    return state.replanResults.length > 1 ? state.replanResults.shift() : state.replanResults[0];
  },
  newPhotoCode: () => `n3wcode78${state.replans.length}`,
});
stubModule('@/lib/whatsapp/store', {
  countBotMessages: async (db, waId, kind, since) => {
    state.countCalls.push({ waId, kind, since });
    if (state.countError) throw state.countError;
    return state.claimsUsed;
  },
  // whatsapp_messages.wamid is unique: the first insert of a claim wins.
  recordOutbound: async (db, row) => {
    if (state.claims.has(row.wamid)) return false;
    state.claims.add(row.wamid);
    return true;
  },
});

const followUp = loadTsModule('src/lib/whatsapp/follow-up.ts');
const { mergePieces, followUpRead, claimFollowUp, applyFollowUp, FOLLOW_UP_WINDOW_MS, MAX_FOLLOW_UPS } = followUp;
const { PHOTO_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');
const { photoLink } = loadTsModule('src/lib/whatsapp/photo-summary.ts');

function apply(pieces, over = {}) {
  return applyFollowUp({
    db: {},
    waId: WA,
    now: NOW,
    lang: 'ar',
    read: plan(),
    pieces,
    sheet: null,
    deliver: async (text, kind) => {
      state.delivered.push({ text, kind });
      return true;
    },
    deliverImage: async (link, caption, kind, card) => {
      state.images.push({ link, caption, kind, card });
      return state.imageResult;
    },
    ...over,
  });
}

test('two hours, two times', () => {
  assert.equal(FOLLOW_UP_WINDOW_MS, 2 * 60 * MIN);
  assert.equal(MAX_FOLLOW_UPS, 2);
});

// ,🤷, 16/12/2026: the same sheet, its last line completed.
test('the same sheet sent again, corrected : it replaces the list', () => {
  const corrected = [...SHEET.slice(0, 3), { name: '', height: 90, width: 30, quantity: 8 }, { name: '', height: 39, width: 40, quantity: 12 }];
  assert.deepEqual(mergePieces(SHEET, corrected), { pieces: corrected, mode: 'replaced' });
});

// Brahim, 15/12/2026 21:14: the first sheet and its rest recopied on one sheet.
test('the whole list recopied, with its rest : it replaces the list', () => {
  const whole = [...SHEET, ...REST];
  assert.deepEqual(mergePieces(SHEET, whole), { pieces: whole, mode: 'replaced' });
});

// Brahim, 15/12/2026 19:54, and marwa_mira's second photo: the rest of the list.
test('other pieces : they are added to the list', () => {
  assert.deepEqual(mergePieces(SHEET, REST), { pieces: [...SHEET, ...REST], mode: 'added' });
});

test('a piece read turned is the same piece', () => {
  const turned = SHEET.map((p) => ({ ...p, height: p.width, width: p.height }));
  assert.equal(mergePieces(SHEET, turned).mode, 'replaced');
});

test('one line typed after a long sheet is added, even when the sheet has that size already', () => {
  const one = [{ name: '', height: 60, width: 60, quantity: 2 }];
  assert.deepEqual(mergePieces(SHEET, one), { pieces: [...SHEET, ...one], mode: 'added' });
});

// The plan is replaced only by a list that holds most of it: replacing cannot
// be undone, and a rest often repeats sizes of the sheet (the sides of the
// next cabinet).
test('a rest whose sizes the sheet already has is added, never taken for the sheet', () => {
  const rest = [
    { name: '', height: 60, width: 60, quantity: 2 },
    { name: '', height: 90, width: 30, quantity: 1 },
  ];
  assert.deepEqual(mergePieces(SHEET, rest), { pieces: [...SHEET, ...rest], mode: 'added' });
});

test('one more door typed after a short plan is added to it', () => {
  const short = [
    { name: '', height: 200, width: 60, quantity: 2 },
    { name: '', height: 80, width: 40, quantity: 4 },
  ];
  const door = [{ name: '', height: 200, width: 60, quantity: 1 }];
  assert.deepEqual(mergePieces(short, door), { pieces: [...short, ...door], mode: 'added' });
});

test('a list that holds two thirds of the plan\'s sizes is the same list again', () => {
  const three = SHEET.slice(0, 3);
  const again = [SHEET[0], SHEET[1], { name: '', height: 181, width: 45, quantity: 2 }, { name: '', height: 39, width: 40, quantity: 12 }];
  assert.equal(mergePieces(three, again).mode, 'replaced');
  // Half of them only: other pieces.
  assert.equal(mergePieces(SHEET, [SHEET[0], SHEET[1], ...REST]).mode, 'added');
});

test('a plan made less than two hours ago can still be completed', async () => {
  reset();
  assert.deepEqual(await followUpRead({}, WA, NOW), state.planned);
  // The slots already taken are counted from the read on.
  assert.equal(state.countCalls[0].kind, 'photo_followup_claim');
  assert.ok(state.countCalls[0].since.getTime() <= state.planned.createdAt.getTime());
});

// Gaza♥️, 15/12/2026: a new sheet 23 days after her plan. Lmir: 10 days after.
test('a plan older than two hours, expired or missing : nothing to complete, as before', async () => {
  reset();
  state.planned = plan({ createdAt: new Date(NOW.getTime() - FOLLOW_UP_WINDOW_MS - MIN) });
  assert.equal(await followUpRead({}, WA, NOW), null);
  assert.equal(state.countCalls.length, 0, 'nothing counted for a closed plan');
  state.planned = null;
  assert.equal(await followUpRead({}, WA, NOW), null);
});

test('two lists already merged : nothing more', async () => {
  reset();
  state.claimsUsed = 2;
  assert.equal(await followUpRead({}, WA, NOW), null);
});

test('a failing lookup counts as nothing to complete', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    reset();
    state.plannedError = new Error('db down');
    assert.equal(await followUpRead({}, WA, NOW), null);
    reset();
    state.countError = new Error('db down');
    assert.equal(await followUpRead({}, WA, NOW), null);
  } finally {
    console.error = original;
  }
});

test('the slots of a read are taken one by one, and no third', async () => {
  reset();
  assert.equal(await claimFollowUp({}, WA, 'r1'), 1);
  assert.equal(await claimFollowUp({}, WA, 'r1'), 2);
  assert.equal(await claimFollowUp({}, WA, 'r1'), 0);
  assert.deepEqual([...state.claims], ['claim:photo_followup:r1:1', 'claim:photo_followup:r1:2']);
});

test('photos sent together never share a slot', async () => {
  reset();
  const slots = await Promise.all([claimFollowUp({}, WA, 'r1'), claimFollowUp({}, WA, 'r1'), claimFollowUp({}, WA, 'r1')]);
  assert.deepEqual([...slots].sort(), [0, 1, 2]);
});

test('the rest of the list : the same read gets every piece, a new code, and the card says they were added', async () => {
  reset();
  assert.deepEqual(await apply(REST), { status: 'handled', mode: 'added' });
  assert.equal(state.replans.length, 1);
  const [change] = state.replans;
  assert.equal(change.id, 'r1');
  assert.equal(change.previousCode, 'oldcode234');
  assert.deepEqual(change.pieces, [...SHEET, ...REST]);
  assert.equal(change.summary.pieceCount, 22);
  assert.equal(state.images.length, 1);
  assert.equal(state.images[0].kind, 'photo_result');
  assert.equal(state.images[0].card.url, photoLink(change.code));
  assert.ok(state.images[0].card.body.startsWith(PHOTO_COPY.followUp.added.ar));
  assert.match(state.images[0].card.body, /22/);
});

test('the same sheet corrected : the plan is made again with it, and the card says so', async () => {
  reset();
  const corrected = SHEET.map((p, i) => (i === 3 ? { ...p, quantity: 8 } : p));
  assert.deepEqual(await apply(corrected, { lang: 'fr' }), { status: 'handled', mode: 'replaced' });
  assert.deepEqual(state.replans[0].pieces, corrected);
  assert.ok(state.images[0].card.body.startsWith(PHOTO_COPY.followUp.replaced.fr));
});

test('the card cannot go out : the text answer carries the note and the link', async () => {
  reset();
  state.imageResult = false;
  await apply(REST);
  assert.equal(state.delivered.length, 1);
  assert.equal(state.delivered[0].kind, 'photo_result');
  assert.ok(state.delivered[0].text.startsWith(PHOTO_COPY.followUp.added.ar));
  assert.ok(state.delivered[0].text.endsWith(photoLink(state.replans[0].code)));
});

// The plan's panel may have been typed since (« 244x122 »): a sheet sent again
// that still says 280 × 207 never takes the plan back to it.
test('the plan keeps the panel it was given; the panel of the new sheet counts only when it had none', async () => {
  reset();
  await apply(REST, { sheet: { height: 244, width: 122 } });
  assert.deepEqual(state.replans[0].sheet, { height: 244, width: 122 });
  assert.deepEqual(state.replans[0].summary.sheet, { height: 244, width: 122 });

  reset();
  await apply(REST, {
    read: plan({ stated: { height: 280, width: 122 }, panel: { height: 280, width: 122 } }),
    sheet: { height: 244, width: 122 },
  });
  assert.deepEqual(state.replans[0].sheet, { height: 280, width: 122 });

  reset();
  await apply(REST);
  assert.equal(state.replans[0].sheet, null, 'no panel given: the standard one that holds the pieces');
});

test('a plan of typed measurements stays one', async () => {
  reset();
  await apply(REST, { read: plan({ typed: true }) });
  assert.equal(state.replans[0].summary.typed, true);
  reset();
  await apply(REST);
  assert.equal(state.replans[0].summary.typed, undefined);
});

// Two photos read at once: the second to store merges into what the first stored.
test('the read changed meanwhile : merged again into what is stored now', async () => {
  reset();
  state.replanResults = [false, true];
  const other = [{ name: '', height: 100, width: 40, quantity: 2 }];
  state.planned = plan({ code: 'othercode55', pieces: [...SHEET, ...other] });
  assert.deepEqual(await apply(REST), { status: 'handled', mode: 'added' });
  assert.equal(state.replans.length, 2);
  assert.equal(state.replans[1].previousCode, 'othercode55');
  assert.deepEqual(state.replans[1].pieces, [...SHEET, ...other, ...REST]);
  assert.equal(state.images.length, 1, 'one card, for what was stored');
});

// Typed measures are read with the person's messages just before them: when
// another list changed the plan meanwhile, they may hold it already.
test('asked to merge once only : a read that changed meanwhile is left as it is', async () => {
  reset();
  state.replanResults = [false, true];
  assert.deepEqual(await apply(REST, { attempts: 1 }), { status: 'conflict' });
  assert.equal(state.replans.length, 1);
  assert.equal(state.images.length + state.delivered.length, 0);
});

test('it keeps changing : given up, nothing sent', async () => {
  reset();
  state.replanResults = [false];
  assert.deepEqual(await apply(REST), { status: 'conflict' });
  assert.equal(state.images.length + state.delivered.length, 0);
});

test('nothing usable in the new list : the plan stays', async () => {
  reset();
  assert.deepEqual(await apply([{ name: '', height: 0, width: 40, quantity: 1 }]), { status: 'unusable' });
  assert.equal(state.replans.length, 0);
});

test('too many pieces for WhatsApp once merged : the plan stays, with the count', async () => {
  reset();
  const many = [{ name: '', height: 33, width: 22, quantity: 900 }];
  assert.deepEqual(await apply(many), { status: 'too_big', pieceCount: 916 });
  assert.equal(state.replans.length, 0);
});

test('the notes are short, in both languages, and promise no time', () => {
  for (const mode of ['added', 'replaced']) {
    for (const lang of ['ar', 'fr']) {
      const note = PHOTO_COPY.followUp[mode][lang];
      assert.ok(note.length > 0 && note.length <= 60, note);
      assert.doesNotMatch(note, /دابا|très vite|سكان|توبتيميز/);
    }
  }
});
