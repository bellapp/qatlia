const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Quantité panneaux (spec 2026-12-08): the stock rows the atelier lists next to
// the main panel, and how they become the `sheets` of a run.

const { rowHandleProfiles, stockRowPrice, stockForRun, restoreStock, MAX_STOCK_ROWS } = loadTsModule('src/lib/cutting/stock-rows.ts');

const MAIN_NO_QTY = {
  id: 'main', width: 208, height: 278, kerf: 0.4, margin: 0, material: 'mdf', color: 'Blanc',
  hasGrain: true, grainOrientation: 'vertical',
};
const pick = (object) => Object.fromEntries(
  ['id', 'width', 'height', 'quantity', 'stockRow', 'material', 'color', 'kerf', 'margin', 'hasGrain', 'grainOrientation']
    .filter((key) => key in object).map((key) => [key, object[key]]),
);

test('MAX_STOCK_ROWS is 20', () => {
  assert.equal(MAX_STOCK_ROWS, 20);
});

test('rowHandleProfiles: same width keeps both handles, narrower one, wider none', () => {
  assert.equal(rowHandleProfiles({ width: 208 }, { width: 208 }), 'both');
  assert.equal(rowHandleProfiles({ width: 208 }, { width: 208.04 }), 'both');
  assert.equal(rowHandleProfiles({ width: 208 }, { width: 104 }), 'left');
  assert.equal(rowHandleProfiles({ width: 208 }, { width: 209 }), null);
});

test('stockRowPrice: the main price by area', () => {
  assert.equal(stockRowPrice(800, { width: 208, height: 278 }, { width: 75, height: 278 }), 288.46); // 800*75/208
  assert.equal(stockRowPrice(800, { width: 208, height: 278 }, { width: 208, height: 278 }), 800);
});

test('stockForRun: one panel, no quantity, no row → today: no limit', () => {
  const r = stockForRun(MAIN_NO_QTY, [], '2d');
  assert.equal(r.stockLimits, false);
  assert.deepEqual(r.sheets, [MAIN_NO_QTY]);
});

test('stockForRun: a typed quantity or a row turns limits on; rows inherit the panel', () => {
  const r = stockForRun(MAIN_NO_QTY, [{ id: 'r1', width: 75, height: 278, quantity: 2 }], '2d');
  assert.equal(r.stockLimits, true);
  assert.equal(r.sheets.length, 2);
  assert.equal(r.sheets[0].quantity, undefined);
  assert.deepEqual(pick(r.sheets[1]), { id: 'r1', width: 75, height: 278, quantity: 2, stockRow: true,
    material: MAIN_NO_QTY.material, color: MAIN_NO_QTY.color, kerf: MAIN_NO_QTY.kerf, margin: MAIN_NO_QTY.margin, hasGrain: MAIN_NO_QTY.hasGrain, grainOrientation: MAIN_NO_QTY.grainOrientation });
  assert.equal(r.sheets[1].pricePerSheet, undefined, 'the engine prices rows from the main panel');
  assert.equal(stockForRun({ ...MAIN_NO_QTY, quantity: 3 }, [], '2d').stockLimits, true);
});

test('stockForRun: the unlimited sheet has no quantity key at all', () => {
  const r = stockForRun({ ...MAIN_NO_QTY, quantity: undefined }, [], '2d');
  assert.equal('quantity' in r.sheets[0], false);
});

test('stockForRun: J rows carry their handles', () => {
  const j = { ...MAIN_NO_QTY, hasHandleProfile: true, handleProfileWidth: 3 };
  const r = stockForRun(j, [{ id: 'a', width: 208, height: 139, quantity: 1 }, { id: 'b', width: 104, height: 278, quantity: 1 }], '2d');
  assert.deepEqual(r.sheets.slice(1).map((s) => [s.hasHandleProfile, s.handleProfileWidth, s.handleProfiles]), [[true, 3, 'both'], [true, 3, 'left']]);
});

test('stockForRun drops a J row wider than the panel', () => {
  const j = { ...MAIN_NO_QTY, hasHandleProfile: true };
  const r = stockForRun(j, [{ id: 'w', width: 250, height: 100, quantity: 1 }], '2d');
  assert.deepEqual(r.droppedRowIds, ['w']);
  assert.equal(r.sheets.length, 1);
  assert.equal(r.stockLimits, false);
});

test('stockForRun: 1D sends the main panel only, unlimited', () => {
  const r = stockForRun({ ...MAIN_NO_QTY, quantity: 3 }, [{ id: 'r', width: 75, height: 278, quantity: 1 }], '1d');
  assert.deepEqual(r, { sheets: [MAIN_NO_QTY], stockLimits: false, droppedRowIds: [] });
});

test('restoreStock reads an old project as unlimited', () => {
  const r = restoreStock({ sheets: [{ ...MAIN_NO_QTY, quantity: 1 }], options: {} });
  assert.equal(r.main.quantity, undefined);
  assert.equal('quantity' in r.main, false);
  assert.deepEqual(r.rows, []);
});

test('restoreStock keeps a limit and the rows of a new project, main first', () => {
  const r = restoreStock({ sheets: [{ ...MAIN_NO_QTY, quantity: 3 }, { ...MAIN_NO_QTY, id: 'r1', width: 75, quantity: 1, stockRow: true }],
    stockRows: [{ id: 'r1', width: 75, height: 278, quantity: 1 }], options: { stockLimits: true } });
  assert.equal(r.main.quantity, 3);
  assert.equal(r.main.stockRow, undefined);
  assert.deepEqual(r.rows, [{ id: 'r1', width: 75, height: 278, quantity: 1 }]);
});

test('restoreStock drops malformed rows and keeps 20 at most', () => {
  const rows = [{ id: 'x', width: -1, height: 10, quantity: 1 }, { id: 'y', width: 10, height: 10, quantity: 0 }, { id: 'z', width: 10, height: 10, quantity: 2.5 }, 'nope',
    ...Array.from({ length: 25 }, (_, i) => ({ id: `ok${i}`, width: 10, height: 10, quantity: 1 }))];
  assert.equal(restoreStock({ sheets: [MAIN_NO_QTY], stockRows: rows, options: { stockLimits: true } }).rows.length, 20);
});

test('restoreStock: falls back to the single `sheet`, and to no main when nothing is saved', () => {
  assert.equal(restoreStock({ sheet: MAIN_NO_QTY }).main.id, 'main');
  assert.deepEqual(restoreStock({}), { main: null, rows: [] });
});
