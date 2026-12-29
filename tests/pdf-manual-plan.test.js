const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');

// The PDF of a plan changed by hand (« Modifier à la main ») says what the
// screen says: its panels, their sizes and the price. Two plans the calculation
// never makes itself: a half panel that is not the last, and a main panel
// opened after an offcut of the stock.

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { openManualBoard, placeOnNewPanel, placesFor, placeAt } = loadTsModule('src/lib/cutting/manual-plan.ts');
const { buildPdfPayload } = loadTsModule('src/lib/pdf-payload.ts');
const { formatExportMoney } = loadTsModule('src/lib/exports/currency-labels.ts');

const MAIN = { id: 's0', height: 278, width: 208, kerf: 0.3, margin: 0, material: 'mdf', pricePerSheet: 500 };
const piece = (id, height, width) => ({ id, name: id, height, width, quantity: 1, rotatable: true });

function boardOf(pieces, sheets, options) {
  return openManualBoard(optimizeCutting2D(pieces, sheets, { kerfWidth: 3, ...options }), { sheets, options, pieces });
}
const numberOf = (state, id) => state.plan.placedPieces.find((p) => p.pieceId === `${id}_0`).pieceNumber;

async function runsOf(t, plan, pieces) {
  t.after(restoreStubs);
  stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => null });
  const { POST } = loadTsModule('src/app/api/export-pdf/route.ts');
  const body = JSON.stringify(buildPdfPayload('Test', MAIN, pieces, plan, 'cm', 'fr'));
  const res = await POST(new Request('http://localhost/api/export-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }));
  assert.equal(res.status, 200);
  const raw = Buffer.from(await res.arrayBuffer()).toString('latin1');
  return [...raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1]);
}
const after = (runs, first, length, from = 0) => {
  const index = runs.indexOf(first, from);
  assert.ok(index >= 0, `"${first}" must be drawn`);
  return runs.slice(index + 1, index + length);
};
const priceOf = (runs) => after(runs, 'Coût matière', 2)[0];

test('a half panel in the middle of the plan', async (t) => {
  const pieces = [piece('a', 270, 200), piece('b', 60, 40), piece('c', 50, 30)];
  const board = boardOf(pieces, [MAIN], { halfLastPanel: 'horizontal' });
  const { plan } = placeOnNewPanel(board, board.start, numberOf(board.start, 'b'), false);
  assert.deepEqual([plan.halfPanel.sheetIndex, plan.sheetsUsed], [1, 3], 'the half is second of three');
  const runs = await runsOf(t, plan, pieces);
  assert.equal(after(runs, 'Nombre de panneaux utilisés', 2)[0], '2,5');
  const start = runs.indexOf('Panneaux utilisés');
  assert.deepEqual(after(runs, 'Stock Brut', 3, start), ['278.0 × 208.0 cm', '2']);
  assert.deepEqual(after(runs, 'Demi-panneau', 3, start), ['138.8 × 208.0 cm', '1']);
  assert.equal(priceOf(runs), formatExportMoney(plan.costBreakdown.materialCost, 'MAD'));
});

test('a panel opened by hand after an offcut of the stock', async (t) => {
  const sheets = [{ ...MAIN, quantity: 3 }, { ...MAIN, id: 'r', width: 60, height: 70, quantity: 1, stockRow: true, pricePerSheet: undefined }];
  const pieces = [piece('a', 270, 200), piece('b', 65, 55), piece('c', 265, 190), piece('d', 7, 180)];
  const board = boardOf(pieces, sheets, { stockLimits: true });
  let state = board.start;
  // The piece of the offcut stays there; another one takes a new main panel.
  assert.ok(state.plan.sheets.some((sheet) => sheet.stockRow), 'the offcut is used');
  state = placeOnNewPanel(board, state, numberOf(state, 'd'), false);
  assert.equal(state.plan.sheetsUsed, 4);
  const runs = await runsOf(t, state.plan, pieces);
  assert.equal(after(runs, 'Nombre de panneaux utilisés', 2)[0], '4');
  assert.ok(runs.some((run) => run.includes('70.0 × 60.0 cm')), 'the offcut at its own size');
  assert.equal(priceOf(runs), formatExportMoney(state.plan.costBreakdown.materialCost, 'MAD'));
});

test('a piece moved is drawn where it was put', async (t) => {
  const pieces = [piece('a', 100, 50), piece('b', 60, 40)];
  const board = boardOf(pieces, [MAIN], {});
  const number = numberOf(board.start, 'b');
  const [place] = placesFor(board, board.start, number, false);
  const spot = place.zones[0].spots.find((s) => s.x > 100) ?? place.zones[0].spots[0];
  const { plan } = placeAt(board, board.start, number, false, place.sheetIndex, spot);
  const sent = JSON.parse(JSON.stringify(buildPdfPayload('Test', MAIN, pieces, plan, 'cm', 'fr'))).result;
  const moved = sent.placedPieces.find((p) => p.pieceNumber === number);
  assert.deepEqual([moved.x, moved.y], [spot.x, spot.y]);
  const runs = await runsOf(t, plan, pieces);
  assert.equal(priceOf(runs), formatExportMoney(plan.costBreakdown.materialCost, 'MAD'));
});
