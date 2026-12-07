const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// 07/12/2026 (user request): labour can be priced per panel, beside the flat
// fee and the price per metre of cut. The charge is the price times the
// panels the plan actually uses.

const costing = loadTsModule('src/lib/costing.ts');
const { buildCostDetail } = loadTsModule('src/lib/cost-detail.ts');
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
const { CostBreakdownInputSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');
const { pdfCatalogFor } = loadTsModule('src/lib/exports/pdf-catalog.ts');
const { translate } = loadTsModule('src/i18n/index.ts');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('per panel: the price times the panels used, measured from the plan', () => {
  assert.equal(costing.computeLaborCost({ pricing: { mode: 'per_sheet', value: 25 }, sheetCount: 3, basis: 'measured' }), 75);
  assert.equal(costing.computeLaborCost({ pricing: { mode: 'per_sheet', value: 12.5 }, sheetCount: 0, basis: 'measured' }), 0);
  const breakdown = costing.computeCostBreakdown({
    material: { sheets: [], basis: 'measured' },
    edge: { segments: [], basis: 'measured' },
    labor: { pricing: { mode: 'per_sheet', value: 20 }, sheetCount: 4, basis: 'measured' },
  });
  assert.equal(breakdown.laborCost, 80);
  assert.equal(breakdown.laborCostBasis, 'measured');
  assert.equal(breakdown.subtotal, 80);
});

test('per panel without a panel count, or a bad one, is refused, never silently zero', () => {
  assert.throws(() => costing.computeLaborCost({ pricing: { mode: 'per_sheet', value: 20 } }), RangeError);
  assert.throws(() => costing.computeLaborCost({ pricing: { mode: 'per_sheet', value: 20 }, sheetCount: 1.5 }), RangeError);
  assert.throws(() => costing.computeLaborCost({ pricing: { mode: 'per_sheet', value: 20 }, sheetCount: -1 }), RangeError);
  assert.throws(
    () =>
      costing.computeCostBreakdown({
        material: { sheets: [], basis: 'measured' },
        edge: { segments: [], basis: 'measured' },
        labor: { pricing: { mode: 'per_sheet', value: 20 }, sheetCount: 2 },
      }),
    RangeError
  );
});

test('the optimizer charges each panel of the plan once', () => {
  const sheet = { width: 100, height: 50, kerf: 0, margin: 0, material: 'mdf', quantity: 3 };
  // Each piece fills one whole sheet: two pieces, two panels used.
  const pieces = [{ id: 'p1', width: 100, height: 50, quantity: 2, rotatable: false }];
  const result = optimizeCutting2D(pieces, [sheet], { laborPricing: { mode: 'per_sheet', value: 30 } });
  assert.equal(result.sheetsUsed, 2);
  assert.equal(result.costBreakdown.laborCost, 60);
  assert.equal(result.costBreakdown.laborCostBasis, 'measured');
  assert.deepEqual(result.costingInput.labor, { pricing: { mode: 'per_sheet', value: 30 }, sheetCount: 2, basis: 'measured' });
  // The price detail names the count behind the charge.
  assert.deepEqual(buildCostDetail(result.costingInput).labor, { pricing: { mode: 'per_sheet', value: 30 }, sheetCount: 2, total: 60 });
});

test('the request and the PDF/quote inputs accept the mode, with its panel count', () => {
  const body = {
    sheet: { width: 200, height: 100, kerf: 0.3, margin: 1 },
    pieces: [{ id: 'p1', width: 50, height: 50, quantity: 1 }],
    options: { laborPricing: { mode: 'per_sheet', value: 15 } },
  };
  const parsed = OptimizeSchema.safeParse(body);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  assert.deepEqual(parsed.data.options.laborPricing, { mode: 'per_sheet', value: 15 });

  const input = (labor) => ({ material: { sheets: [], basis: 'measured' }, edge: { segments: [], basis: 'measured' }, labor });
  assert.equal(CostBreakdownInputSchema.safeParse(input({ pricing: { mode: 'per_sheet', value: 15 }, sheetCount: 2, basis: 'measured' })).success, true);
  assert.equal(CostBreakdownInputSchema.safeParse(input({ pricing: { mode: 'per_sheet', value: 15 } })).success, false);
  assert.equal(CostBreakdownInputSchema.safeParse(input({ pricing: { mode: 'per_sheet', value: 15 }, sheetCount: 2 })).success, false);
  assert.equal(CostBreakdownInputSchema.safeParse(input({ pricing: { mode: 'per_sheet', value: 15 }, sheetCount: 1.5, basis: 'measured' })).success, false);
});

test('the option, the price detail and the PDF name the mode in every language', () => {
  const words = { fr: /panneau/, en: /panel/, ar: /لوح/ };
  for (const locale of ['fr', 'en', 'ar']) {
    assert.match(translate(locale, 'options.pricing.laborPerSheet', { currency: 'DH' }), words[locale], locale);
    assert.match(translate(locale, 'atelier.cost.detail.laborPerSheet'), words[locale], locale);
    assert.match(pdfCatalogFor(locale).detail.laborPerSheet, words[locale], locale);
  }
  assert.match(read('src/components/OptionsPanel.tsx'), /<option value="per_sheet">\{t\(LABOR_PRICING_MODE_KEYS\.per_sheet\)\}<\/option>/);
  assert.match(read('src/app/(site)/atelier/page.tsx'), /'atelier\.cost\.detail\.laborPerSheet'/);
  assert.match(read('src/app/api/export-pdf/route.ts'), /cat\.detail\.laborPerSheet/);
});
