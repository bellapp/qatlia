const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// 11/12/2026: two prospects typed the overall sizes of one piece of furniture
// instead of sending a drawing, and were told « حساب البياسات خدمتك نتا ».
// The same carcass rules and the same « ✅ / ✏️ » proposal as a drawing (PR #240).

const state = {};
function reset() {
  Object.assign(state, {
    latest: null,
    latestError: null,
    reservation: { status: 'reserved', id: 'r7' },
    reserveCalls: [],
    failed: [],
    choices: [],
    choiceResult: true,
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  latestPhotoRead: async () => {
    if (state.latestError) throw state.latestError;
    return state.latest;
  },
  reservePhotoRead: async (db, waId, now, cap, options) => {
    state.reserveCalls.push({ waId, cap, options });
    return state.reservation;
  },
  failPhotoRead: async (db, id, failure) => {
    state.failed.push({ id, failure });
  },
});

const { furnitureSize, handleTypedFurniture } = loadTsModule('src/lib/whatsapp/typed-furniture.ts');
const { piecesFromCarcasses } = loadTsModule('src/lib/whatsapp/drawing-pieces.ts');
const { DRAWING_BUTTONS } = loadTsModule('src/lib/whatsapp/copy.ts');
const { looksLikeMeasurements, panelSizeAlone } = loadTsModule('src/lib/whatsapp/router.ts');

const SALAH = 'إرتفاع. 1.95》العرض. 2.63》profondeur 48';
const LAHRIZI = 'بغيت يكون فيه فالطول 200 والعرض 210 ولغرق 60 بغيتو كوليس اول';
const WA = '212600000001';
const NOW = new Date('2026-12-12T10:00:00Z');

test('the two real messages: one carcass, each number in its own unit', () => {
  assert.deepEqual(furnitureSize(SALAH), { height: 195, width: 263, depth: 48, sliding: false });
  // طول with عرض and غرق is the height; كوليس = sliding doors.
  assert.deepEqual(furnitureSize(LAHRIZI), { height: 200, width: 210, depth: 60, sliding: true });
});

test('French words, letters, Eastern digits, millimetres', () => {
  assert.deepEqual(furnitureSize('Hauteur 200 largeur 120 profondeur 60'), { height: 200, width: 120, depth: 60, sliding: false });
  assert.deepEqual(furnitureSize('H 220 L 180 P 58'), { height: 220, width: 180, depth: 58, sliding: false });
  assert.deepEqual(furnitureSize('H:220 L:180 P:58 portes coulissantes'), { height: 220, width: 180, depth: 58, sliding: true });
  assert.deepEqual(furnitureSize('ارتفاع ٢٠٠ عرض ١٢٠ عمق ٦٠'), { height: 200, width: 120, depth: 60, sliding: false });
  assert.deepEqual(furnitureSize('العلو 2000 العرض 1200 الغرق 600'), { height: 200, width: 120, depth: 60, sliding: false });
  assert.deepEqual(furnitureSize('hauteur 2,10 m largeur 1,5 m profondeur 55 cm'), { height: 210, width: 150, depth: 55, sliding: false });
  // With a height word, « longueur » / طول is the width.
  assert.deepEqual(furnitureSize('hauteur 90 longueur 150 profondeur 45'), { height: 90, width: 150, depth: 45, sliding: false });
});

test('not the sizes of one piece of furniture: null', () => {
  for (const text of [
    // A piece list, typed as usual.
    '200x60x2\n100x50x4',
    'طول 200 عرض 60 x2',
    'الطول 200 x العرض 60 x الغرق 2',
    // A panel size alone (panelSizeAlone, router.ts).
    '280x207',
    'اللوحة 280 على 122',
    'panneau 280 207',
    // Only two of the three sizes.
    'الطول 200 والعرض 100',
    'hauteur 200 largeur 120',
    // Three sizes but a fourth number: several things, or a count.
    'ماريو 3 بيبان طول 200 عرض 150 غرق 60',
    'عندي 2 ماريوات ارتفاع 200 عرض 120 عمق 60',
    // « عرض » is also an offer.
    'شحال العرض ديال 200 رصيد؟ 50 درهم؟',
    // Out of bounds: 5 m high, 2 m deep.
    'ارتفاع 5 عرض 120 عمق 60',
    'ارتفاع 200 عرض 120 عمق 200',
    // A lowercase « l » or « p » is not a size letter (l'armoire).
    "l'armoire 200 l 120 p 60",
    // No size word at all.
    '200 120 60',
    '',
    null,
  ]) {
    assert.equal(furnitureSize(text), null, String(text));
  }
});

test('the typed-panel cases stay what they were', () => {
  assert.deepEqual(panelSizeAlone('280x207'), { height: 280, width: 207 });
  assert.ok(looksLikeMeasurements('200x60x2\n100x50x4'));
});

const run = (text, overrides = {}) =>
  handleTypedFurniture({
    db: {},
    config: { photoDailyCap: 300 },
    waId: WA,
    size: furnitureSize(text),
    lang: 'ar',
    now: NOW,
    deliverChoice: async (body, buttons) => {
      state.choices.push({ body, buttons });
      return state.choiceResult;
    },
    ...overrides,
  });

test('Salah: the carcass pieces are proposed with the drawing buttons and kept for « ✅ »', async () => {
  reset();
  assert.equal(await run(SALAH), 'handled');
  assert.deepEqual(state.reserveCalls, [{ waId: WA, cap: 300, options: { typed: true } }]);
  assert.equal(state.choices.length, 1);
  const { body, buttons } = state.choices[0];
  assert.deepEqual(buttons, DRAWING_BUTTONS.ar);
  assert.match(body, /العلو 195 × العرض 263 × الغرق 48/);
  assert.match(body, /195x48x2 \(الجناب\)/);
  assert.match(body, /259\.4x48x2 \(الفوق والتحت\)/);
  assert.match(body, /واش صحيح؟/);
  assert.doesNotMatch(body, /الرسم|سكاني|دابا|كريدي|رصيد/);
  // Stored where latestDrawingProposal reads it (photo-store.ts): a failed read,
  // marked notAList so the typed reservation of « ✅ » does not count it as a failure.
  const expected = piecesFromCarcasses([{ height: 195, width: 263, depth: 48, dividers: 0, shelves: 0, doors: 0 }], 'ar');
  assert.equal(state.failed.length, 1);
  assert.equal(state.failed[0].id, 'r7');
  assert.equal(state.failed[0].failure.details.notAList, 'dimensions');
  assert.deepEqual(state.failed[0].failure.details.proposal, expected);
});

test('Lahrizi: sliding doors are not invented, and the proposal says so in simple words', async () => {
  reset();
  assert.equal(await run(LAHRIZI), 'handled');
  const { body } = state.choices[0];
  assert.match(body, /العلو 200 × العرض 210 × الغرق 60/);
  assert.match(body, /البيبان الكوليس ما حسبتهمش/);
  assert.doesNotMatch(body, /\(باب\)/);
  assert.ok(state.failed[0].failure.details.proposal.every((p) => p.name !== 'باب'));
});

test('French: the same proposal in French', async () => {
  reset();
  assert.equal(await run('Hauteur 200 largeur 120 profondeur 60', { lang: 'fr' }), 'handled');
  const { body, buttons } = state.choices[0];
  assert.deepEqual(buttons, DRAWING_BUTTONS.fr);
  assert.match(body, /Hauteur 200 × largeur 120 × profondeur 60/);
  assert.match(body, /200x60x2 \(côtés\)/);
  assert.match(body, /sans portes/);
  assert.match(body, /C'est bon \?/);
});

test('a number that already had its plan: no proposal, the usual answer (assistant)', async () => {
  reset();
  state.latest = { pieceCount: 12, code: 'abc' };
  assert.equal(await run(SALAH), 'fallback');
  assert.equal(state.reserveCalls.length, 0);
  assert.equal(state.choices.length, 0);
  assert.equal(state.failed.length, 0);
});

test('lookup failing, reading off, no read possible: fallback; another read running: silent', async () => {
  reset();
  state.latestError = new Error('db down');
  assert.equal(await run(SALAH), 'fallback');
  reset();
  assert.equal(await run(SALAH, { config: { photoDailyCap: 0 } }), 'fallback');
  for (const status of ['already', 'daily_cap', 'unavailable', 'too_many_failures']) {
    reset();
    state.reservation = status === 'already' ? { status, code: null } : { status };
    assert.equal(await run(SALAH), 'fallback', status);
    assert.equal(state.choices.length, 0, status);
  }
  reset();
  state.reservation = { status: 'busy' };
  assert.equal(await run(SALAH), 'silent');
  assert.equal(state.choices.length, 0);
  assert.equal(state.reserveCalls.length, 1);
});

test('a proposal that could not go out is never kept: the read is freed without it', async () => {
  reset();
  state.choiceResult = false;
  assert.equal(await run(SALAH), 'fallback');
  assert.equal(state.failed.length, 1);
  assert.equal(state.failed[0].failure.details.notAList, 'dimensions');
  assert.equal(state.failed[0].failure.details.proposal, undefined);
});
