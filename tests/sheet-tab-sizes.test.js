const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderSheetTabs } = require('./helpers/render-sheet-tabs');

// Owner request, 2026-12-09 (preview of « Quantité panneaux »): on a plan that
// mixes panel sizes, the tabs « لوح 1 », « لوح 2 » did not say which panel each
// one is. Each tab now carries its size, only when the sizes differ. Its yield
// is the share of that panel itself (an offcut's own area, not the main
// panel's), checked on the engine below.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const { mixedPlanSheetSizes } = loadTsModule('src/lib/cutting/plan-sheet-size.ts');

const CARD = { width: 210, height: 290 };
const count = (html, needle) => html.split(needle).length - 1;

test('mixedPlanSheetSizes: each sheet\'s own size when they differ', () => {
  const result = { cutMode: '2d', sheets: [{ width: 210, height: 290 }, { width: 105, height: 278 }] };
  assert.deepEqual(mixedPlanSheetSizes(result, 2, CARD), [{ width: 210, height: 290 }, { width: 105, height: 278 }]);
});

test('mixedPlanSheetSizes: one size for all, one sheet, or bars: nothing to say', () => {
  assert.equal(mixedPlanSheetSizes({ cutMode: '2d', sheets: [{ width: 210, height: 290 }, { width: 210.02, height: 290 }] }, 2, CARD), null);
  assert.equal(mixedPlanSheetSizes({ cutMode: '2d', sheets: [{ width: 105, height: 278 }] }, 1, CARD), null);
  assert.equal(mixedPlanSheetSizes({ cutMode: '1d', sheets: [{ width: 300, height: 1 }, { width: 200, height: 1 }] }, 2, CARD), null);
  // An old plan without sizes falls back to the card's for every sheet: one size.
  assert.equal(mixedPlanSheetSizes({ cutMode: '2d', sheets: [{}, {}] }, 2, CARD), null);
});

test('mixedPlanSheetSizes: a half panel counts as another size', () => {
  const result = { cutMode: '2d', sheets: [{}, {}], halfPanel: { sheetIndex: 1, width: 105, height: 290 } };
  assert.deepEqual(mixedPlanSheetSizes(result, 2, CARD), [{ width: 210, height: 290 }, { width: 105, height: 290 }]);
});

test('SheetTabs: each tab shows its size when given, and says it', () => {
  const html = renderSheetTabs({ wasteRates: [9, 84], activeIndex: 0, sizes: ['290 × 210', '278 × 105'] }, 'ar');
  assert.equal(count(html, 'data-testid="sheet-tab-size"'), 2);
  assert.ok(html.includes('>290 × 210<'));
  assert.ok(html.includes('>278 × 105<'));
  // The accessible name and the tooltip carry it too.
  assert.match(html, /aria-label="[^"]*278 × 105"/);
  // The yield figures stay.
  assert.ok(html.includes('91%') && html.includes('16%'));
});

test('SheetTabs: no size given, the tabs are as before', () => {
  const html = renderSheetTabs({ wasteRates: [9, 84], activeIndex: 0 });
  assert.ok(!html.includes('sheet-tab-size'));
  assert.ok(!html.includes(' × '));
});

test('page.tsx gives the tabs the sizes of a mixed plan, Y × X in the display unit', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  assert.match(src, /const mixedSizes = result \? mixedPlanSheetSizes\(result, result\.sheetsUsed, activeSheet\) : null;/);
  assert.match(src, /shortMeasure\(formatDisplayValue\(size\.height, displayUnit\)\)\} × \$\{shortMeasure\(formatDisplayValue\(size\.width, displayUnit\)\)/);
  const tabs = src.slice(src.indexOf('<SheetTabs'), src.indexOf('/>', src.indexOf('<SheetTabs')));
  assert.match(tabs, /sizes=\{sheetTabSizes\}/);
});

test('engine: an offcut\'s yield is measured on the offcut itself, not on the main panel', () => {
  const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
  const main = { id: 'main', width: 210, height: 290, kerf: 0, margin: 0, material: 'mdf', pricePerSheet: 680, quantity: 1 };
  const offcut = { ...main, id: 'row-1', width: 105, height: 278, quantity: 1, stockRow: true };
  delete offcut.pricePerSheet;
  // One panel's worth, then a piece too many: it goes on the offcut.
  const pieces = [
    { id: 'a', name: 'A', width: 210, height: 290, quantity: 1, rotatable: false },
    { id: 'b', name: 'B', width: 50, height: 70, quantity: 1, rotatable: false },
  ];
  const result = optimizeCutting2D(pieces, [main, offcut], { stockLimits: true, kerfWidth: 0 });
  const onOffcut = result.sheets.find((sheet) => sheet.width === 105);
  assert.ok(onOffcut, 'a sheet is cut from the offcut');
  const ownShare = (50 * 70) / (105 * 278);
  assert.equal(onOffcut.wasteRate, Math.round((1 - ownShare) * 1000) / 10);
});
