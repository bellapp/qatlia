const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent } = require('./helpers/render-component');

// « Sens des pièces » above the plan: when the buttons show, what a click does
// (never a debit), and what the choice costs in panels.

const { directionState, optionsWithDirection, directionStep, createPlanMemory, sameShown, repricedPlan, panelsToCompare } = loadTsModule('src/lib/plan-direction.ts');

const SHEET = { height: 278, width: 208 };
const free = { height: 100, width: 40, quantity: 1 };
const state = (extra = {}) => directionState({ cutMode: '2d', pieces: [free], sheets: [SHEET], options: {}, ...extra });

test('the buttons are hidden for bars and on a handle panel', () => {
  assert.equal(state(), 'open');
  assert.equal(state({ cutMode: '1d' }), 'hidden');
  assert.equal(state({ sheets: [{ ...SHEET, hasHandleProfile: true }] }), 'hidden');
});

test('the direction is locked only when no piece may turn', () => {
  const grained = [{ ...SHEET, hasGrain: true, grainOrientation: 'vertical' }];
  assert.equal(state({ sheets: grained }), 'locked');
  assert.equal(state({ options: { grainDirection: true } }), 'locked');
  assert.equal(state({ pieces: [{ ...free, rotatable: false }, { ...free, grain: 'vertical' }] }), 'locked');
  assert.equal(state({ sheets: grained, pieces: [free, { ...free, grain: 'none' }] }), 'open', 'one piece freed from the grain');
  assert.equal(state({ pieces: [] }), 'open');
});

test('the optimised choice leaves no trace in the settings', () => {
  assert.deepEqual(optionsWithDirection({ kerfWidth: 3 }, 'vertical'), { kerfWidth: 3, pieceDirection: 'vertical' });
  const back = optionsWithDirection({ kerfWidth: 3, pieceDirection: 'vertical' }, 'optimised');
  assert.deepEqual(back, { kerfWidth: 3 });
  assert.equal('pieceDirection' in back, false);
});

test('a click runs only for the list of the plan on screen', () => {
  const keyOf = (choice) => `list-${choice}`;
  const step = (planKey, choice, remembered = false) => directionStep({ planKey, keyOf, choice, remembered });
  assert.equal(step('list-optimised', 'vertical'), 'run');
  assert.equal(step('list-vertical', 'horizontal'), 'run');
  assert.equal(step('list-optimised', 'vertical', true), 'recall');
  assert.equal(step('list-vertical', 'vertical'), 'none', 'the plan on screen is already that one');
  assert.equal(step('older-list', 'vertical'), 'wait', 'the pieces changed since the plan: the artisan recalculates');
  assert.equal(step(null, 'vertical'), 'wait');
});

test('plans are remembered for one piece list, with the prices they were shown with', () => {
  const memory = createPlanMemory();
  const list = [free];
  const plan = { sheetsUsed: 3 };
  memory.remember(list, 'a', plan, ['price']);
  assert.deepEqual(memory.recall(list, 'a'), { plan, shown: ['price'] });
  assert.equal(memory.recall(list, 'b'), null);
  assert.equal(memory.recall([free], 'a'), null, 'another list, even with the same sizes');
  const sheets = [SHEET];
  assert.equal(sameShown([sheets, 450, 'MAD'], [sheets, 450, 'MAD']), true);
  assert.equal(sameShown([sheets, 450, 'MAD'], [sheets, 500, 'MAD']), false, 'a price changed since');
  assert.equal(sameShown([sheets], [[SHEET]]), false, 'the panel was edited since');
  memory.remember([free], 'b', plan, []);
  assert.equal(memory.recall(list, 'a'), null, 'the old list is forgotten');
});

test('a plan put back takes the prices of today, whatever it was saved with', () => {
  const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
  const pieces = [{ id: 'a', name: 'A', height: 100, width: 40, quantity: 6, material: 'mdf', rotatable: true, edges: { left: true, color: 'blanc' } }];
  const at = (edgeBandPricePerM, pricePerSheet) => optimizeCutting2D(
    pieces, [{ id: 's', ...SHEET, kerf: 0, margin: 0, material: 'mdf', pricePerSheet }], { edgeBandPricePerM },
  );
  const old = at(5, 400);
  const today = at(8, 450);
  assert.notEqual(old.costBreakdown.subtotal, today.costBreakdown.subtotal);
  const back = repricedPlan(old, { edgeBandPricePerM: 8, sheet: { ...SHEET, material: 'mdf', pricePerSheet: 450 }, currency: 'MAD' });
  assert.equal(back.costBreakdown.subtotal, today.costBreakdown.subtotal);
  assert.equal(back.placedPieces, old.placedPieces, 'the same plan');
  assert.deepEqual(repricedPlan({ sheetsUsed: 1 }, {}), { sheetsUsed: 1 }, 'a plan without prices stays as it is');
});

test('panels are compared only when the count says it all', () => {
  const plan = (sheetsUsed, unplaced = 0, extra = {}) => ({ sheetsUsed, unplacedPieces: Array(unplaced).fill({}), sheets: [{ ...extra }] });
  assert.equal(panelsToCompare(plan(4), plan(3)), 3);
  assert.equal(panelsToCompare(plan(4), null), null);
  assert.equal(panelsToCompare(plan(4, 1), plan(3)), null, 'more pieces left out');
  assert.equal(panelsToCompare(plan(1), plan(2, 0, { stockRow: true })), null, 'two small offcuts are not two panels');
  assert.equal(panelsToCompare(plan(2, 0, { stockRow: true }), plan(1)), null);
});

const render = (props, locale) => renderComponent('src/components/atelier/PieceDirection.tsx', 'PieceDirectionPicker', {
  state: 'open', value: 'optimised', busy: false, sheetsUsed: 4, optimisedSheets: 3, onChange: () => {}, ...props,
}, locale);
const buttons = (html) => html.match(/<button[^>]*>/g) || [];
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

test('three buttons, the choice pressed, in the three languages', () => {
  for (const [locale, words] of Object.entries({
    fr: ['Optimisé', 'Vertical', 'Horizontal'], en: ['Optimized','Vertical', 'Horizontal'], ar: ['محسَّن', 'عمودي', 'أفقي'],
  })) {
    const html = render({ value: 'vertical' }, locale);
    assert.equal(buttons(html).length, 3);
    assert.deepEqual(buttons(html).map((b) => b.includes('aria-pressed="true"')), [false, true, false]);
    for (const word of words) assert.ok(text(html).includes(word), `${locale} ${word}`);
  }
  assert.equal(render({ state: 'hidden' }), '');
});

test('what the direction costs in panels', () => {
  assert.match(text(render({ value: 'vertical' })), /Vertical : 4 panneaux, 1 de plus qu'en Optimisé/);
  assert.match(text(render({ value: 'horizontal', sheetsUsed: 3 })), /Horizontal : 3 panneaux, autant qu'en Optimisé/);
  assert.match(text(render({ value: 'vertical', sheetsUsed: 2 })), /Vertical : 2 panneaux, 1 de moins qu'en Optimisé/);
  assert.match(text(render({ value: 'vertical' }, 'en')), /Vertical: 4 panels, 1 more than Optimized/);
  assert.match(text(render({ value: 'vertical' }, 'ar')), /4 ألواح/);
  for (const props of [{}, { value: 'vertical', optimisedSheets: null }]) {
    assert.ok(!render(props).includes('piece-direction-cost'), 'nothing to compare');
  }
});

test('locked: the two directions are off and it says why; busy: all three are off', () => {
  const locked = render({ state: 'locked' });
  assert.deepEqual(buttons(locked).map((b) => b.includes('disabled=""')), [false, true, true]);
  assert.match(text(locked), /Le ramage fixe déjà le sens des pièces/);
  assert.ok(buttons(render({ busy: true })).every((b) => b.includes('disabled=""')));
});

// Owner, 2026-12-29, on a phone: the small outline beside the word was not
// understood. Each button now draws a panel with its pieces cut in it.
test('each button draws a panel whose pieces show the direction', () => {
  for (const locale of ['fr', 'ar']) {
    const drawings = render({}, locale).match(/<svg[\s\S]*?<\/svg>/g) || [];
    assert.equal(drawings.length, 3);
    const [optimised, vertical, horizontal] = drawings.map((svg) => [...svg.matchAll(/<rect data-piece[^>]*>/g)].map(([rect]) => {
      const size = (name) => Number(rect.match(new RegExp(` ${name}="([\\d.]+)"`))[1]);
      return size('height') > size('width') ? 'up' : 'across';
    }));
    assert.ok(vertical.length >= 3 && vertical.every((way) => way === 'up'), locale);
    assert.ok(horizontal.length >= 3 && horizontal.every((way) => way === 'across'), locale);
    assert.ok(optimised.includes('up') && optimised.includes('across'), `${locale}: both ways`);
  }
});

test('the buttons have a title on screen that names the group', () => {
  for (const [locale, title] of Object.entries({ fr: 'Sens des pièces', en: 'Direction of the pieces', ar: 'اتجاه القطع' })) {
    const html = render({}, locale);
    assert.ok(text(html).includes(title), locale);
    const id = html.match(/role="group" aria-labelledby="([^"]+)"/);
    assert.ok(id && html.includes(`id="${id[1]}"`), 'the title names the group');
  }
});
