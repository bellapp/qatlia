const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Quantité panneaux (spec 2026-12-08, « Le calcul »): with `stockLimits`, each
// stock entry with a quantity is used at most that many times, the engine
// chooses which panel to open, a row too small is skipped, and what the stock
// cannot hold is unplaced `no_stock_left`. Rows are priced from the main panel
// by area. Without the option, nothing changes.

const { optimizeCutting2D, limitedSearchBreadth } = loadTsModule('src/lib/cutting/binpacking.ts');
const { OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');

const MAIN = { id: 'main', height: 278, width: 208, kerf: 0.4, margin: 0, material: 'mdf', pricePerSheet: 800 };
const ROW_A = { ...MAIN, id: 'ra', height: 278, width: 75, quantity: 1, stockRow: true };
const ROW_B = { ...MAIN, id: 'rb', height: 200, width: 90, quantity: 1, stockRow: true };

/** About five per main panel, two per ROW_A: a few panels' worth for n = 3. */
function manyPieces(n) {
  return [{ id: 'm', name: 'M', height: 120, width: 70, quantity: 4 * n }];
}

/** One piece only the main panel holds, two that fit ROW_A, one that fits ROW_B. */
function mixedJob() {
  return [
    { id: 'big', name: 'Big', height: 250, width: 190, quantity: 1 },
    { id: 'narrow', name: 'Narrow', height: 130, width: 70, quantity: 2 },
    { id: 'mid', name: 'Mid', height: 190, width: 85, quantity: 1 },
  ];
}

function bigJob(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `b${i}`, name: `B${i}`, height: 20 + ((i * 37) % 160), width: 15 + ((i * 53) % 110), quantity: 1,
  }));
}

function twentyRows() {
  return Array.from({ length: 20 }, (_, i) => ({
    ...MAIN, id: `r${i}`, height: 60 + ((i * 29) % 210), width: 30 + ((i * 17) % 170), quantity: 1 + (i % 2), stockRow: true,
  }));
}

test('without stockLimits nothing changes: a quantity-1 panel still repeats', () => {
  const r = optimizeCutting2D(manyPieces(3), [{ ...MAIN, quantity: 1 }], {});
  assert.ok(r.sheetsUsed > 1);
});

test('a limited main panel: what does not fit is unplaced, no_stock_left', () => {
  const r = optimizeCutting2D(manyPieces(3), [{ ...MAIN, quantity: 1 }], { stockLimits: true });
  assert.equal(r.sheetsUsed, 1);
  assert.ok(r.unplacedPieces.length > 0);
  assert.ok(r.unplacedPieces.every((u) => u.unplacedReasonCode === 'no_stock_left'));
  assert.ok(r.unplacedPieces.every((u) => u.unplacedReason === 'Pas assez de panneaux en stock'));
});

test('a row that holds the job is used before a new panel', () => {
  const pieces = [{ id: 'p', name: 'P', height: 200, width: 70, quantity: 1 }];
  const r = optimizeCutting2D(pieces, [MAIN, { ...MAIN, id: 'r1', width: 75, height: 278, quantity: 1, stockRow: true, pricePerSheet: undefined }], { stockLimits: true });
  assert.equal(r.sheetsUsed, 1);
  assert.deepEqual([r.sheets[0].width, r.sheets[0].height, r.sheets[0].stockRow, r.sheets[0].stockIndex], [75, 278, true, 1]);
});

test('a row too small for every piece is skipped, not the end of the plan', () => {
  const pieces = [{ id: 'p', name: 'P', height: 100, width: 100, quantity: 2 }];
  const r = optimizeCutting2D(pieces, [{ ...MAIN, quantity: 1 }, { ...MAIN, id: 'tiny', width: 20, height: 20, quantity: 1, stockRow: true }], { stockLimits: true });
  assert.equal(r.unplacedPieces.length, 0);
});

test('an empty panel between two useful ones is skipped: the row after it is still opened', () => {
  // The big piece needs the main panel, the narrow ones ROW_A; the tiny row
  // holds nothing and sits between them in every order tried.
  const pieces = [
    { id: 'big', name: 'Big', height: 250, width: 190, quantity: 1 },
    { id: 'narrow', name: 'Narrow', height: 130, width: 70, quantity: 2 },
  ];
  const tiny = { ...MAIN, id: 'tiny', width: 20, height: 20, quantity: 1, stockRow: true };
  const r = optimizeCutting2D(pieces, [{ ...MAIN, quantity: 1 }, tiny, ROW_A], { stockLimits: true });
  assert.equal(r.unplacedPieces.length, 0);
  assert.ok(r.sheets.some((s) => s.stockIndex === 2));
  assert.ok(!r.sheets.some((s) => s.stockIndex === 1));
});

test('rows are priced from the main panel by area', () => {
  const pieces = [{ id: 'p', name: 'P', height: 200, width: 70, quantity: 1 }];
  const r = optimizeCutting2D(pieces, [MAIN, { ...MAIN, id: 'r1', width: 75, height: 278, quantity: 1, stockRow: true }], { stockLimits: true });
  const line = r.costingInput.material.sheets[0];
  assert.deepEqual([line.pricing, line.stockRow, line.widthCm], [{ mode: 'per_sheet', value: 288.46 }, true, 75]);
});

/** What the stock lines of a plan cost. */
function stockCost(r) {
  return r.costingInput.material.sheets.reduce((sum, line) => sum + line.pricing.value * (line.quantity ?? 1), 0);
}

test('a job a bit bigger than the main panel takes the main panel and one row, not two main panels', () => {
  // Four 130 x 100 to a main panel, two to a half-width row: one main (800)
  // and one row (400) hold the five; two main panels would cost 1600.
  const pieces = [{ id: 'c', name: 'C', height: 130, width: 100, quantity: 5 }];
  const halfRow = (id) => ({ ...MAIN, id, width: 104, height: 278, quantity: 1, stockRow: true, pricePerSheet: undefined });
  for (const main of [MAIN, { ...MAIN, quantity: 2 }]) {
    const r = optimizeCutting2D(pieces, [main, halfRow('h1'), halfRow('h2')], { stockLimits: true });
    const label = `main quantity ${main.quantity ?? 'none'}`;
    assert.equal(r.unplacedPieces.length, 0, label);
    assert.deepEqual(r.sheets.map((s) => s.stockIndex), [0, 1], label);
    assert.equal(stockCost(r), 1200, label);
  }
});

test('plan order: main sheets first, then rows in list order, pieces numbered 1..n', () => {
  const r = optimizeCutting2D(mixedJob(), [MAIN, ROW_A, ROW_B], { stockLimits: true });
  const order = r.sheets.map((s) => s.stockIndex);
  // Not vacuous: the job takes the main panel and at least one row.
  assert.ok(new Set(order).size >= 2, `plan uses several stock entries, got ${JSON.stringify(order)}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.deepEqual(r.placedPieces.map((p) => p.pieceNumber), r.placedPieces.map((_, i) => i + 1));
  assert.deepEqual(r.sheets.map((s) => s.index), r.sheets.map((_, i) => i));
  for (const sheet of r.sheets) {
    assert.ok(sheet.pieces.every((p) => p.sheetIndex === sheet.index));
    assert.ok(sheet.offcuts.every((o) => o.sheetIndex === sheet.index && o.id.startsWith(`sheet${sheet.index}_`)));
    assert.ok(sheet.cuts.every((c) => c.sheetIndex === sheet.index && c.id.startsWith(`sheet${sheet.index}_`)));
  }
});

test('quantities are never exceeded', () => {
  const r = optimizeCutting2D(manyPieces(6), [{ ...MAIN, quantity: 2 }, { ...ROW_A, quantity: 1 }], { stockLimits: true });
  assert.ok(r.sheets.filter((s) => s.stockIndex === 0).length <= 2);
  assert.ok(r.sheets.filter((s) => s.stockIndex === 1).length <= 1);
});

test('a piece larger than every stock entry is oversize, not no_stock_left', () => {
  const r = optimizeCutting2D([{ id: 'big', name: 'B', height: 300, width: 250, quantity: 1 }], [{ ...MAIN, quantity: 1 }, ROW_A], { stockLimits: true });
  assert.equal(r.unplacedPieces[0].unplacedReasonCode, 'oversize');
});

test('materials kept apart: another material finds no panel, the rest is placed', () => {
  const pieces = [{ id: 'a', name: 'A', height: 50, width: 50, quantity: 1, material: 'mdf' }, { id: 'v', name: 'V', height: 50, width: 50, quantity: 1, material: 'verre' }];
  const r = optimizeCutting2D(pieces, [{ ...MAIN, quantity: 1 }, ROW_A], { stockLimits: true, considerMaterial: true });
  assert.deepEqual(r.unplacedPieces.map((u) => u.unplacedReasonCode), ['no_matching_stock']);
});

test('singleSheetOnly with limits: one sheet in all, the entry that places the most', () => {
  const pieces = [{ id: 'p', name: 'P', height: 100, width: 100, quantity: 4 }];
  const r = optimizeCutting2D(pieces, [MAIN, { ...MAIN, id: 'r', width: 110, height: 110, quantity: 1, stockRow: true }], { stockLimits: true, singleSheetOnly: true });
  assert.equal(r.sheetsUsed, 1);
  assert.equal(r.sheets[0].stockIndex, 0);
  assert.equal(r.unplacedPieces.length, 0);
});

test('the half option is ignored in limited mode', () => {
  const r = optimizeCutting2D(manyPieces(3), [{ ...MAIN, quantity: 5 }], { stockLimits: true, halfLastPanel: 'vertical' });
  assert.equal(r.halfPanel, undefined);
});

test('deterministic, and within time on a big job', () => {
  // CPU time of the engine calls, not wall clock: the suite runs many files at once.
  const start = process.cpuUsage();
  const a = optimizeCutting2D(bigJob(80), [MAIN, ...twentyRows()], { stockLimits: true });
  const b = optimizeCutting2D(bigJob(80), [MAIN, ...twentyRows()], { stockLimits: true });
  const { user, system } = process.cpuUsage(start);
  // Two runs, each well within 10 s of CPU.
  assert.ok((user + system) / 1000 < 20000, `engine CPU ${Math.round((user + system) / 1000)} ms`);
  assert.deepEqual(b.placedPieces, a.placedPieces);
});

test('the search breadth follows the piece count: all orders up to 300, three up to 600, one beyond', () => {
  const all = { orders: ['rowsAscending', 'rowsDescending', 'mainFirst'], fewerMains: 3 };
  const three = { orders: ['rowsAscending', 'mainFirst'], fewerMains: 1 };
  const one = { orders: ['rowsAscending'], fewerMains: 0 };
  assert.deepEqual([1, 300, 301, 600, 601, 5000].map(limitedSearchBreadth), [all, all, three, three, one, one]);
});

test('beyond 600 pieces: one order, rows still used, quantities kept', () => {
  // Low-cost shape: four to a main panel, two to a row, the rest out of stock.
  const pieces = [{ id: 'q', name: 'Q', height: 100, width: 100, quantity: 601 }];
  const row = { ...MAIN, id: 'h', width: 104, height: 278, quantity: 2, stockRow: true };
  const r = optimizeCutting2D(pieces, [{ ...MAIN, quantity: 2 }, row], { stockLimits: true });
  // A main panel alone gives one stock order: what one order weighs.
  const oneOrder = optimizeCutting2D([{ ...pieces[0], quantity: 1 }], [{ ...MAIN, quantity: 1 }], { stockLimits: true }).explanation.candidatesEvaluated;
  assert.ok(oneOrder > 0);
  assert.equal(r.explanation.candidatesEvaluated, oneOrder, 'one stock order searched');
  assert.equal(r.sheets.filter((s) => s.stockIndex === 0).length, 2);
  assert.equal(r.sheets.filter((s) => s.stockIndex === 1).length, 2);
  assert.equal(r.placedPieces.length, 12);
  assert.ok(r.unplacedPieces.every((u) => u.unplacedReasonCode === 'no_stock_left'));
});

// ─── API schema ───────────────────────────────────────────────────

function body(sheet, options) {
  return { sheets: [sheet], pieces: [{ id: 'p', width: 50, height: 50, quantity: 1 }], options };
}

test('OptimizeSchema keeps stockRow, handleProfiles and options.stockLimits', () => {
  const parsed = OptimizeSchema.safeParse(body({ width: 75, height: 278, stockRow: true, handleProfiles: 'left' }, { stockLimits: true }));
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.sheets[0].stockRow, true);
  assert.equal(parsed.data.sheets[0].handleProfiles, 'left');
  assert.equal(parsed.data.options.stockLimits, true);
});

test('OptimizeSchema rejects handleProfiles other than both or left', () => {
  const parsed = OptimizeSchema.safeParse(body({ width: 75, height: 278, handleProfiles: 'right' }, {}));
  assert.equal(parsed.success, false);
});

test('OptimizeSchema rejects a non-boolean stockLimits', () => {
  const parsed = OptimizeSchema.safeParse(body({ width: 75, height: 278 }, { stockLimits: 'yes' }));
  assert.equal(parsed.success, false);
});
