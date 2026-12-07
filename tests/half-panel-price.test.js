const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Half panel (spec 2026-12-07, « Le prix »): the half costs half the whole
// panel, rounded to the cent, never the price of its own area. The cost line
// says it is a half so the price detail and a new panel price can tell it apart.

const { optimizeCutting2D, repriceCostingInput } = loadTsModule('src/lib/cutting/binpacking.ts');
const { halfPanelPrice } = loadTsModule('src/lib/cutting/half-panel.ts');
const { buildCostDetail } = loadTsModule('src/lib/cost-detail.ts');
const { CostBreakdownInputSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');

const SHEET = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1 };
const pieces = [{ id: 'full', height: 278, width: 208, quantity: 3 }, { id: 'a', height: 230, width: 50, quantity: 2 }];

test('artisan price 450: three panels at 450 and a half at 225', () => {
  const result = optimizeCutting2D(pieces, [{ ...SHEET, pricePerSheet: 450 }], { halfLastPanel: 'vertical' });
  const lines = result.costingInput.material.sheets;
  assert.deepEqual(lines.map((l) => l.pricing.value), [450, 450, 450, 225]);
  assert.deepEqual(lines.map((l) => l.half), [undefined, undefined, undefined, true]);
  assert.equal(lines[3].widthCm, 104);
  assert.equal(result.costBreakdown.materialCost, 1575);
});

test('catalog price: the half is half the whole panel, not its area price, blade or not', () => {
  for (const kerf of [0, 0.3]) {
    const result = optimizeCutting2D(pieces, [{ ...SHEET, kerf }], { halfLastPanel: 'vertical' });
    const [whole, , , half] = result.costingInput.material.sheets;
    assert.equal(half.pricing.mode, 'per_sheet');
    assert.equal(half.pricing.value, halfPanelPrice(whole.pricing.value));
  }
});

test('a per-m2 price override prices the half from the whole panel area', () => {
  const result = optimizeCutting2D(pieces, [SHEET], {
    halfLastPanel: 'vertical',
    stockPricingOverrides: { mdf: { mode: 'per_m2', value: 100 } },
  });
  const [whole, , , half] = result.costingInput.material.sheets;
  assert.equal(whole.pricing.mode, 'per_m2');
  assert.equal(half.pricing.mode, 'per_sheet');
  assert.equal(half.pricing.value, halfPanelPrice(100 * ((208 * 278) / 10000)));
});

test('the price detail has a line for the whole panels and one for the half', () => {
  const result = optimizeCutting2D(pieces, [{ ...SHEET, pricePerSheet: 450 }], { halfLastPanel: 'vertical' });
  const { panels } = buildCostDetail(result.costingInput);
  assert.deepEqual(panels.map((p) => [p.count, p.half === true, p.total]), [[3, false, 1350], [1, true, 225]]);
});

test('a new panel price reprices the half at half of it, without a new run', () => {
  const sheet = { ...SHEET, pricePerSheet: 450 };
  const result = optimizeCutting2D(pieces, [sheet], { halfLastPanel: 'vertical' });
  const repriced = repriceCostingInput(result.costingInput, { sheet: { ...sheet, pricePerSheet: 500 } });
  assert.deepEqual(repriced.material.sheets.map((l) => l.pricing.value), [500, 500, 500, 250]);
  assert.deepEqual(repriced.material.sheets.map((l) => l.half), [undefined, undefined, undefined, true]);
});

test('another panel of the same material, of another size, leaves the half alone like the whole lines', () => {
  const sheet = { ...SHEET, pricePerSheet: 450 };
  const result = optimizeCutting2D(pieces, [sheet], { halfLastPanel: 'vertical' });
  const preset = { material: 'mdf', width: 122, height: 244, pricePerSheet: 300, color: 'Noyer' };
  const repriced = repriceCostingInput(result.costingInput, { sheet: preset });
  assert.deepEqual(repriced.material.sheets.map((l) => l.pricing.value), [450, 450, 450, 225]);
  assert.deepEqual(repriced.material.sheets.map((l) => l.color), [undefined, undefined, undefined, undefined]);
});

test('the half is found again on its panel whichever way it was cut, with a blade', () => {
  for (const cut of ['vertical', 'horizontal']) {
    const sheet = { ...SHEET, kerf: 0.3, pricePerSheet: 450 };
    const result = optimizeCutting2D(
      [{ id: 'full', height: 278, width: 208, quantity: 3 }, { id: 'a', height: 100, width: 50, quantity: 2 }],
      [sheet],
      { halfLastPanel: cut },
    );
    const lines = result.costingInput.material.sheets;
    assert.equal(lines.length, 4);
    assert.equal(lines[3].half, true);
    const repriced = repriceCostingInput(result.costingInput, { sheet: { ...sheet, pricePerSheet: 500 } });
    assert.deepEqual(repriced.material.sheets.map((l) => l.pricing.value), [500, 500, 500, 250], cut);
  }
});

test('a new panel colour reaches the half line too', () => {
  const sheet = { ...SHEET, pricePerSheet: 450 };
  const result = optimizeCutting2D(pieces, [sheet], { halfLastPanel: 'vertical' });
  const repriced = repriceCostingInput(result.costingInput, { sheet: { ...sheet, color: 'Noyer' } });
  assert.deepEqual(repriced.material.sheets.map((l) => l.color), ['Noyer', 'Noyer', 'Noyer', 'Noyer']);
});

test('unticked: the cost lines carry no half key', () => {
  const result = optimizeCutting2D(pieces, [SHEET], {});
  assert.ok(result.costingInput.material.sheets.every((l) => !('half' in l)));
});

test('the PDF schema keeps the half flag of a cost line', () => {
  const parsed = CostBreakdownInputSchema.parse(optimizeCutting2D(pieces, [SHEET], { halfLastPanel: 'vertical' }).costingInput);
  assert.equal(parsed.material.sheets[3].half, true);
  assert.equal('half' in parsed.material.sheets[0], false);
});
