const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Quantité panneaux (spec 2026-12-08): the rows of the stock list follow the
// main panel's price by area when it is repriced, a one-handle sheet shows its
// left band only, and the plan key counts the limits (and only them).

const { repriceCostingInput, sheetPricing } = loadTsModule('src/lib/cutting/binpacking.ts');
const { planHandleSides } = loadTsModule('src/lib/cutting/handle-panel.ts');
const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
const { roundCurrency } = loadTsModule('src/lib/costing.ts');

function costingWith(sheets) {
  return {
    material: { sheets, basis: 'measured' },
    edge: { segments: [], basis: 'measured' },
    labor: { pricing: { mode: 'fixed', value: 0 } },
  };
}

const P = [{ id: 'p1', name: 'Porte', height: 50, width: 70, quantity: 4, material: 'mdf' }];
const O = { kerfWidth: 0.3, showLabels: true, singleSheetOnly: false, considerMaterial: false, edgeBanding: false, grainDirection: false, optimizationPriority: 'balanced' };
const MAIN = { id: 'main', height: 278, width: 208, kerf: 0.3, material: 'mdf', quantity: 2 };
const { quantity: _quantity, ...MAIN_NO_QTY } = MAIN;
void _quantity;
const ROW = { id: 'row', height: 278, width: 75, kerf: 0.3, material: 'mdf', quantity: 1, stockRow: true };

test('a new main price reprices the rows by area', () => {
  const input = costingWith([{ widthCm: 75, heightCm: 278, material: 'mdf', stockRow: true, pricing: { mode: 'per_sheet', value: 288.46 }, areaM2: 0.2085, quantity: 1 }]);
  const out = repriceCostingInput(input, { sheet: { material: 'mdf', width: 208, height: 278, pricePerSheet: 1040, color: 'Noyer' } });
  assert.deepEqual([out.material.sheets[0].pricing, out.material.sheets[0].color], [{ mode: 'per_sheet', value: 375 }, 'Noyer']);
});

test('a row of another material is left alone', () => {
  const line = { widthCm: 75, heightCm: 278, material: 'verre', stockRow: true, pricing: { mode: 'per_sheet', value: 50 }, areaM2: 0.2085, quantity: 1 };
  const out = repriceCostingInput(costingWith([line]), { sheet: { material: 'mdf', width: 208, height: 278, pricePerSheet: 1040 } });
  assert.deepEqual(out.material.sheets[0], line);
});

test('the main panel line and its rows are repriced together', () => {
  const main = { widthCm: 208, heightCm: 278, material: 'mdf', pricing: { mode: 'per_sheet', value: 800 }, areaM2: 5.7824, quantity: 1 };
  const row = { widthCm: 75, heightCm: 278, material: 'mdf', stockRow: true, pricing: { mode: 'per_sheet', value: 288.46 }, areaM2: 2.085, quantity: 1 };
  const out = repriceCostingInput(costingWith([main, row]), { sheet: { material: 'mdf', width: 208, height: 278, pricePerSheet: 1040 } });
  assert.deepEqual(out.material.sheets.map((line) => line.pricing.value), [1040, 375]);
  assert.deepEqual(out.material.sheets.map((line) => line.stockRow), [undefined, true]);
});

test('a main panel without a typed price reprices its rows from its catalog price by area', () => {
  const main = { material: 'mdf', width: 208, height: 278 };
  // A stale price on the line: only a reprice gives the expected value.
  const row = { widthCm: 75, heightCm: 278, material: 'mdf', stockRow: true, pricing: { mode: 'per_sheet', value: 1 }, areaM2: 2.085, quantity: 1 };
  const out = repriceCostingInput(costingWith([row]), { sheet: main });
  const catalogMain = sheetPricing(main).value;
  assert.ok(catalogMain > 0, 'not vacuous: the catalog prices the main panel');
  const expected = roundCurrency((catalogMain * (75 * 278)) / (208 * 278));
  assert.deepEqual(out.material.sheets[0].pricing, { mode: 'per_sheet', value: expected });
});

test('planHandleSides: a one-handle sheet shows its left band only', () => {
  assert.deepEqual(planHandleSides({ handleProfileWidth: 3, placedPieces: [{ sheetIndex: 1, handleSide: 'left' }], sheets: [{}, { handleProfiles: 'left' }] }, 1), ['left']);
});

test('planHandleSides: a sheet without handleProfiles keeps today\'s bands', () => {
  const plan = { handleProfileWidth: 3, placedPieces: [], sheets: [{ handleProfiles: 'left' }, { handleProfiles: 'both' }, {}] };
  assert.deepEqual([0, 1, 2].map((i) => planHandleSides(plan, i)), [['left'], ['left', 'right'], ['left', 'right']]);
  assert.deepEqual(planHandleSides({ placedPieces: [], sheets: [{ handleProfiles: 'left' }] }, 0), [], 'not a handle plan: no band');
  assert.deepEqual(planHandleSides({ handleProfileWidth: 3, placedPieces: [] }, 0), ['left', 'right'], 'a plan saved without sheets');
});

test('clearing the quantity gives back the key of today', () => {
  const today = planInputsKey({ pieces: P, sheets: [{ ...MAIN, quantity: 1 }], options: O, cutMode: '2d' });
  assert.equal(planInputsKey({ pieces: P, sheets: [MAIN_NO_QTY], options: O, cutMode: '2d' }), today);
});

test('limits change the key: a quantity, a row, its quantity, its handles', () => {
  const k = (sheets) => planInputsKey({ pieces: P, sheets, options: { ...O, stockLimits: true }, cutMode: '2d' });
  const base = k([{ ...MAIN_NO_QTY }, ROW]);
  assert.notEqual(k([{ ...MAIN_NO_QTY, quantity: 3 }, ROW]), base);
  assert.notEqual(k([MAIN_NO_QTY, { ...ROW, quantity: 2 }]), base);
  assert.notEqual(k([MAIN_NO_QTY]), base);
  assert.notEqual(planInputsKey({ pieces: P, sheets: [MAIN_NO_QTY, ROW], options: O, cutMode: '2d' }), base, 'stockLimits counts');
  assert.notEqual(k([MAIN_NO_QTY, { ...ROW, handleProfiles: 'left' }]), base, 'the row\'s handles count');
});

test('without stockLimits the key ignores stock row marks', () => {
  const k = (sheets) => planInputsKey({ pieces: P, sheets, options: O, cutMode: '2d' });
  assert.equal(k([MAIN_NO_QTY, { ...ROW, handleProfiles: 'left' }]), k([MAIN_NO_QTY, { ...ROW, stockRow: undefined }]));
});
