const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// A panel size typed after the plan (05–07/12/2026, 6 of 61 plans: « Paneau
// 130/280 », « 305*185 », « الوحات ديال 280 على122 », « اللوحة فيها 280 على 210
// mdf ديال 18 »). The bot sent them to the atelier; A answered « بدليه نتا ».
// The owner's go (07/12/2026): the same pieces are planned again on that panel,
// in WhatsApp, without another read.

const PIECES = [{ name: '', height: 100, width: 100, quantity: 4 }];

const state = {};
function reset() {
  Object.assign(state, {
    planned: { id: 'r1', code: 'oldcode234', pieces: PIECES, panel: { height: 278, width: 208 } },
    plannedError: null,
    plannedCalls: 0,
    replans: [],
    replanResult: true,
    delivered: [],
    images: [],
    imageResult: true,
    projectUpdates: [],
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  plannedPhotoRead: async () => {
    state.plannedCalls += 1;
    if (state.plannedError) throw state.plannedError;
    return state.planned;
  },
  replanPhotoRead: async (db, id, change) => {
    state.replans.push({ id, ...change });
    return state.replanResult;
  },
  completePhotoRead: async () => {},
  newPhotoCode: () => 'n3wcode789',
});
// The account's project follows the new panel (spec 2026-12-19-whatsapp-comptes).
stubModule('@/lib/whatsapp/project', {
  updateWhatsappProjectPanel: async (db, readId, plan) => {
    state.projectUpdates.push({ readId, ...plan });
  },
});

const { handlePanelChange, panelSizeInMessage } = loadTsModule('src/lib/whatsapp/panel-change.ts');
const { photoLink } = loadTsModule('src/lib/whatsapp/photo-summary.ts');
const { planImageUrl } = loadTsModule('src/lib/whatsapp/plan-image.ts');

const NOW = new Date('2026-12-07T10:00:00Z');

function run(text, { lang = 'ar', withImage = true } = {}) {
  return handlePanelChange({
    db: {},
    waId: '212600000001',
    text,
    lang,
    now: NOW,
    deliver: async (body, kind) => {
      state.delivered.push({ body, kind });
      return true;
    },
    ...(withImage
      ? {
          deliverImage: async (link, caption, kind, card) => {
            state.images.push({ link, caption, kind, card });
            return state.imageResult;
          },
        }
      : {}),
  });
}

test('the panel sizes prospects typed after their plan are read as panels', () => {
  const cases = [
    ['Paneau 130/280', { height: 280, width: 130 }],
    ['305*185', { height: 305, width: 185 }],
    ['اللوحة فيها 280 على 210 mdf ديال 18', { height: 280, width: 210 }],
    ['الوحات ديال 280 على122', { height: 280, width: 122 }],
    ['ورقة كتكون في عبار غير 280على 210', { height: 280, width: 210 }],
    ['Panneau 2440x1220', { height: 244, width: 122 }],
    ['panneau de 244 sur 122', { height: 244, width: 122 }],
    ['244x122', { height: 244, width: 122 }],
    // mustaphadakhla85, 09/12/2026: a comma between the two sides, not a decimal point.
    ['الاوحي280,210', { height: 280, width: 210 }],
    ['280، 122', { height: 280, width: 122 }],
    ['2,80 x 1,22', { height: 280, width: 122 }],
    // Abdeltif, 10/12/2026: an apostrophe between the two sides, left without a plan.
    ["278'208", { height: 278, width: 208 }],
    ['278’208', { height: 278, width: 208 }],
    ['244-122', { height: 244, width: 122 }],
  ];
  for (const [text, panel] of cases) assert.deepEqual(panelSizeInMessage(text), panel, text);
});

test('pieces, a smaller pair, a count or a question are never a panel', () => {
  for (const text of [
    // Said, 07/12/2026: a piece or a panel, nothing tells; too small for a panel.
    'عندي 210* 140',
    '280x122x4',
    '180x60x2',
    '280x122 و 60x40',
    '75x58 manom 6',
    'شحال الثمن؟',
    '3 lwar9at',
    'بدليه نتا',
    'واش 250/200 درهم؟',
    'prix 280x210 ?',
    // ibrahim ma, 09/12/2026: two pieces, comma-separated.
    '300،45،190،45',
    '280,210,2',
    '',
  ]) {
    assert.equal(panelSizeInMessage(text), null, text);
  }
});

test('a panel typed after the plan: the same pieces planned on it, a new link, the card sent', async () => {
  reset();
  assert.equal(await run('الوحات ديال 280 على122'), 'handled');
  assert.equal(state.replans.length, 1);
  const replan = state.replans[0];
  assert.equal(replan.id, 'r1');
  assert.equal(replan.previousCode, 'oldcode234');
  assert.equal(replan.code, 'n3wcode789');
  assert.deepEqual(replan.sheet, { height: 280, width: 122 });
  assert.deepEqual(replan.summary.sheet, { height: 280, width: 122 });
  // Four 100 × 100 fit on one 278 × 208, two per 280 × 122.
  assert.equal(replan.summary.sheetsUsed, 2);
  assert.equal(replan.summary.pieceCount, 4);

  assert.equal(state.images.length, 1);
  const { link, kind, card } = state.images[0];
  assert.equal(link, planImageUrl('n3wcode789'));
  assert.equal(kind, 'photo_result');
  assert.equal(card.url, photoLink('n3wcode789'));
  assert.ok(card.body.includes('⁦280×122⁩'));
  // The panel is the person's own: no « type your panel » invitation again.
  assert.doesNotMatch(card.body, /كتبو ليا/);
  assert.equal(state.delivered.length, 0);
  // The project of the read (an account's) takes the new panel and link; no new project, no charge.
  assert.deepEqual(state.projectUpdates, [{ readId: 'r1', pieces: PIECES, sheet: { height: 280, width: 122 }, code: 'n3wcode789' }]);
});

test('a re-plan that changed nothing (the read changed meanwhile) leaves the project alone', async () => {
  reset();
  state.replanResult = false;
  await run('الوحات ديال 280 على122');
  assert.equal(state.projectUpdates.length, 0);
});

test('the card cannot go out: the text answer with the new link', async () => {
  reset();
  state.imageResult = false;
  assert.equal(await run('305*185', { lang: 'fr' }), 'handled');
  assert.equal(state.delivered.length, 1);
  assert.equal(state.delivered[0].kind, 'photo_result');
  assert.ok(state.delivered[0].body.includes(photoLink('n3wcode789')));
  assert.match(state.delivered[0].body, /305×185/);
});

test('not a panel size: the assistant answers, the store is not asked', async () => {
  reset();
  assert.equal(await run('شحال الثمن؟'), 'fallback');
  assert.equal(state.plannedCalls, 0);
  assert.equal(state.replans.length, 0);
});

test('no plan to change (none, expired), or a failing lookup: the assistant answers', async () => {
  reset();
  state.planned = null;
  assert.equal(await run('305*185'), 'fallback');
  reset();
  state.plannedError = new Error('db down');
  assert.equal(await run('305*185'), 'fallback');
  assert.equal(state.replans.length, 0);
  assert.equal(state.images.length + state.delivered.length, 0);
});

// A panel typed while the photo was read is the one its plan was made on (photo.ts): the webhook says no more.
test('the panel the plan was already made on, either way round: nothing changes, and it says so', async () => {
  reset();
  assert.equal(await run('208x278'), 'unchanged');
  assert.equal(state.replans.length, 0);
  assert.equal(state.delivered?.length ?? 0, 0);
});

test('a list too long to plan here, or pieces bigger than the panel: the assistant answers', async () => {
  reset();
  state.planned = { ...state.planned, pieces: [{ name: '', height: 50, width: 40, quantity: 451 }] };
  assert.equal(await run('305*185'), 'fallback');
  reset();
  state.planned = { ...state.planned, pieces: [{ name: '', height: 290, width: 150, quantity: 1 }] };
  assert.equal(await run('244x122'), 'fallback');
  assert.equal(state.replans.length, 0);
});

test('the read changed meanwhile (another panel typed at once, its card on the way): nothing more sent', async () => {
  reset();
  state.replanResult = false;
  assert.equal(await run('305*185'), 'silent');
  assert.equal(state.images.length + state.delivered.length, 0);
});

// Owner's call, 13/12/2026: the rule first, the model only for what it misses,
// and only when there is a plan to change.
function askCounting(answer) {
  const ask = async (text) => {
    ask.calls.push(text);
    return answer;
  };
  ask.calls = [];
  return ask;
}

function runAsking(text, askModel) {
  return handlePanelChange({
    db: {},
    waId: '212600000001',
    text,
    lang: 'ar',
    now: NOW,
    deliver: async (body, kind) => {
      state.delivered.push({ body, kind });
      return true;
    },
    askModel,
  });
}

test('the rule misses a panel after a plan: the model finds it, the plan is made again on it', async () => {
  reset();
  const ask = askCounting({ height: 280, width: 210 });
  assert.equal(await runAsking('طول 280 عرض 210', ask), 'handled');
  assert.deepEqual(ask.calls, ['طول 280 عرض 210']);
  assert.deepEqual(state.replans[0].sheet, { height: 280, width: 210 });
});

test('the rule finds the panel: the model is never asked', async () => {
  reset();
  const ask = askCounting({ height: 244, width: 122 });
  assert.equal(await runAsking('280x210', ask), 'handled');
  assert.equal(ask.calls.length, 0);
  assert.deepEqual(state.replans[0].sheet, { height: 280, width: 210 });
});

test('no plan, pieces on two lines, or a model that finds nothing: no question, or no change', async () => {
  reset();
  state.planned = null;
  const none = askCounting({ height: 280, width: 210 });
  assert.equal(await runAsking('طول 280 عرض 210', none), 'fallback');
  assert.equal(none.calls.length, 0);

  reset();
  const lines = askCounting({ height: 280, width: 210 });
  assert.equal(await runAsking('280 210\n60 45', lines), 'fallback');
  assert.equal(lines.calls.length, 0);

  reset();
  const nothing = askCounting(null);
  assert.equal(await runAsking('طول 280 عرض 210', nothing), 'fallback');
  assert.equal(nothing.calls.length, 1);
  assert.equal(state.replans.length, 0);
});
