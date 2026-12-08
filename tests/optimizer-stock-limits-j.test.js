const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Quantité panneaux on a handle panel (J), spec 2026-12-08 « Panneau J »: with
// `stockLimits`, each J stock entry is used at most its quantity, a row keeps
// both handle profiles (cut across) or the left one only (cut along), and the
// engine chooses which panel to open as on a plain panel.
//
// A handle piece is typed `height x width`: its height across the panel, its
// width along the profile.

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { planHandleSides } = loadTsModule('src/lib/cutting/handle-panel.ts');

const J_MAIN = {
  id: 'main', height: 278, width: 208, kerf: 0.4, margin: 0, material: 'mdf', pricePerSheet: 800,
  hasHandleProfile: true, handleProfileWidth: 3,
};
const J_ROW_BOTH = { ...J_MAIN, id: 'a', width: 208, height: 139, quantity: 1, stockRow: true, handleProfiles: 'both' };
const J_ROW_LEFT = { ...J_MAIN, id: 'b', width: 104, height: 278, quantity: 1, stockRow: true, handleProfiles: 'left' };

/** Handle pieces 50 across, 70 along the profile: three to a band, six to a J panel. */
function handlePieces(n) {
  return [{ id: 'door', name: 'Porte', height: 50, width: 70, quantity: n, material: 'mdf' }];
}

/** Handle pieces 50 across, `length` along the profile. */
function handlePiecesOfLength(length, n) {
  return [{ id: 'drawer', name: 'Tiroir', height: 50, width: length, quantity: n, material: 'mdf' }];
}

function noHandlePieces(n) {
  return [{ id: 'shelf', name: 'Étagère', height: 60, width: 100, quantity: n, material: 'mdf', noHandle: true }];
}

/** Longer along the profile than any J panel. */
const TOO_LONG_HANDLE_PIECE = { id: 'long', name: 'Long', height: 40, width: 290, quantity: 1, material: 'mdf' };
/** As wide as the panel across: it would reach both profiles. */
const BOTH_SIDES_TOO_WIDE_PIECE = { id: 'wide', name: 'Large', height: 208, width: 50, quantity: 1, material: 'mdf' };

/**
 * One piece only the main panel holds (too wide for the left row, too long for
 * the short one) and two too long for the short row: the left row takes one,
 * one main panel the rest (two main panels cost more). One without a handle.
 */
function mixedHandleJob() {
  return [
    { id: 'big', name: 'Grand', height: 120, width: 200, quantity: 1, material: 'mdf' },
    { id: 'tall', name: 'Colonne', height: 80, width: 270, quantity: 2, material: 'mdf' },
    ...noHandlePieces(1),
  ];
}

// J without stockLimits stays pinned by tests/optimizer-j-unticked.test.js, run unchanged in Step 4.
test('a J row with one handle takes handle pieces on its left profile only', () => {
  const r = optimizeCutting2D(handlePieces(2), [J_MAIN, { ...J_MAIN, id: 'b', width: 104, height: 278, quantity: 1, stockRow: true, handleProfiles: 'left' }], { stockLimits: true });
  const row = r.sheets.find((s) => s.stockRow);
  assert.equal(row.handleProfiles, 'left');
  assert.ok(row.pieces.every((p) => !p.handleSide || p.handleSide === 'left'));
});

test('a J row with both handles is used like a short J panel', () => {
  // Departure from the brief's 60: two pieces 60 long share one band on a
  // 139-long row (60 + 0.4 + 60 ≤ 139), always the left one. Two pieces 100
  // long need a band each: one per side, and the row still holds the job.
  const r = optimizeCutting2D(handlePiecesOfLength(100, 2), [{ ...J_MAIN, quantity: 1 }, { ...J_MAIN, id: 'a', width: 208, height: 139, quantity: 1, stockRow: true, handleProfiles: 'both' }], { stockLimits: true });
  const row = r.sheets.find((s) => s.stockRow);
  assert.equal(row.handleProfiles, 'both');
  assert.deepEqual(new Set(row.pieces.map((p) => p.handleSide)), new Set(['left', 'right']));
  assert.ok(!r.sheets.some((s) => s.stockIndex === 0), 'the cheaper row holds the job');
});

test('J limits: handle pieces beyond the stock are no_stock_left; oversize and handle_both_sides keep their codes', () => {
  const r = optimizeCutting2D([...handlePieces(40), TOO_LONG_HANDLE_PIECE, BOTH_SIDES_TOO_WIDE_PIECE], [{ ...J_MAIN, quantity: 1 }], { stockLimits: true });
  const codes = new Set(r.unplacedPieces.map((u) => u.unplacedReasonCode));
  assert.ok(codes.has('no_stock_left') && codes.has('oversize') && codes.has('handle_both_sides'));
});

test('J limits: an unplaced handle piece is listed with the measures typed', () => {
  const r = optimizeCutting2D([...handlePieces(10), TOO_LONG_HANDLE_PIECE], [{ ...J_MAIN, quantity: 1 }], { stockLimits: true });
  const door = r.unplacedPieces.find((u) => u.unplacedReasonCode === 'no_stock_left');
  assert.deepEqual([door.height, door.width], [50, 70]);
  const long = r.unplacedPieces.find((u) => u.unplacedReasonCode === 'oversize');
  assert.deepEqual([long.height, long.width], [40, 290]);
});

test('J limits: a handle piece too wide for the left row but held by the main panel is placed there', () => {
  // 120 across: handle_both_sides on the 104 row, fine on the main panel.
  const r = optimizeCutting2D([{ id: 'w', name: 'W', height: 120, width: 70, quantity: 1, material: 'mdf' }], [{ ...J_MAIN, quantity: 1 }, J_ROW_LEFT], { stockLimits: true });
  assert.equal(r.unplacedPieces.length, 0);
  assert.equal(r.sheets[0].stockIndex, 0);
});

test('pieces without a handle fill the J sheets, then unused stock entries, never beyond the quantities', () => {
  const r = optimizeCutting2D([...handlePieces(1), ...noHandlePieces(30)], [{ ...J_MAIN, quantity: 2 }, { ...J_MAIN, id: 'b', width: 104, height: 278, quantity: 1, stockRow: true, handleProfiles: 'left' }], { stockLimits: true });
  assert.ok(r.sheets.filter((s) => s.stockIndex === 0).length <= 2);
  assert.ok(r.sheets.filter((s) => s.stockIndex === 1).length <= 1);
  assert.ok(r.unplacedPieces.length > 0, 'not vacuous: the stock runs out');
  assert.ok(r.unplacedPieces.every((u) => u.unplacedReasonCode === 'no_stock_left'));
});

test('J limits: a stock entry opened for pieces without a handle keeps its entry\'s profiles', () => {
  const r = optimizeCutting2D([...handlePieces(1), ...noHandlePieces(30)], [{ ...J_MAIN, quantity: 2 }, J_ROW_LEFT], { stockLimits: true });
  const bare = r.sheets.filter((s) => !s.pieces.some((p) => p.handleSide));
  assert.ok(bare.length > 0, 'not vacuous: a sheet holds no handle piece');
  for (const sheet of bare) {
    assert.equal(typeof sheet.stockIndex, 'number');
    assert.equal(sheet.handleProfiles, ['both', J_ROW_LEFT.handleProfiles][sheet.stockIndex]);
  }
  const withHandle = r.sheets.filter((s) => s.pieces.some((p) => p.handleSide));
  assert.ok(withHandle.length > 0 && withHandle.every((s) => s.handleProfiles !== undefined), 'a sheet with handle pieces keeps its profiles');
});

test('J limits: a one-handle row opened for pieces without a handle shows its left band only, no piece under it', () => {
  const r = optimizeCutting2D([{ id: 's', name: 'S', height: 90, width: 100, quantity: 2, material: 'mdf', noHandle: true }], [{ ...J_MAIN, quantity: 1 }, J_ROW_LEFT], { stockLimits: true });
  const index = r.sheets.findIndex((s) => s.stockIndex === 1);
  assert.ok(index >= 0, 'not vacuous: the left row is opened');
  const sheet = r.sheets[index];
  assert.deepEqual(planHandleSides(r, index), ['left']);
  const band = J_MAIN.handleProfileWidth;
  const eps = 1e-6;
  for (const side of planHandleSides(r, index)) {
    for (const p of sheet.pieces) {
      if (side === 'left') assert.ok(p.x >= band - eps, `piece at x ${p.x} under the left band`);
      else assert.ok(p.x + p.width <= sheet.width - band + eps, `piece to x ${p.x + p.width} under the right band`);
    }
  }
});

test('J limits: a job a bit bigger than the main panel takes the main panel and one row, not two main panels', () => {
  // Six handle pieces to a J panel, three to a one-handle row (400): one main
  // and one row hold the seven; two main panels, or two rows and a main, 1600.
  const leftRow = (id) => ({ ...J_ROW_LEFT, id });
  const r = optimizeCutting2D(handlePieces(7), [J_MAIN, leftRow('b1'), leftRow('b2')], { stockLimits: true });
  assert.equal(r.unplacedPieces.length, 0);
  assert.deepEqual(r.sheets.map((s) => s.stockIndex), [0, 1]);
  assert.equal(r.costingInput.material.sheets.reduce((sum, line) => sum + line.pricing.value * (line.quantity ?? 1), 0), 1200);
});

test('J limited plan order and numbering follow the stock list', () => {
  const r = optimizeCutting2D(mixedHandleJob(), [J_MAIN, J_ROW_BOTH, J_ROW_LEFT], { stockLimits: true });
  const order = r.sheets.map((s) => s.stockIndex);
  assert.ok(new Set(order).size >= 2, `plan uses several stock entries, got ${JSON.stringify(order)}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.deepEqual(r.placedPieces.map((p) => p.pieceNumber), r.placedPieces.map((_, i) => i + 1));
  assert.deepEqual(r.sheets.map((s) => s.index), r.sheets.map((_, i) => i));
  for (const sheet of r.sheets) {
    assert.ok(sheet.pieces.every((p) => p.sheetIndex === sheet.index));
    assert.ok(sheet.cuts.every((c) => c.sheetIndex === sheet.index && c.id.startsWith(`sheet${sheet.index}_`)));
  }
});

test('J limits: every J sheet says its stock entry and profiles', () => {
  const r = optimizeCutting2D(mixedHandleJob(), [J_MAIN, J_ROW_BOTH, J_ROW_LEFT], { stockLimits: true });
  for (const sheet of r.sheets) {
    assert.equal(typeof sheet.stockIndex, 'number');
    assert.equal(sheet.handleProfiles, ['both', J_ROW_BOTH.handleProfiles, J_ROW_LEFT.handleProfiles][sheet.stockIndex]);
  }
});

test('J limits with a single sheet: one sheet in all', () => {
  const r = optimizeCutting2D([...handlePieces(4), ...noHandlePieces(4)], [J_MAIN, J_ROW_BOTH, J_ROW_LEFT], { stockLimits: true, singleSheetOnly: true });
  assert.equal(r.sheetsUsed, 1);
});

test('J limits, materials kept apart: another material finds no panel', () => {
  const r = optimizeCutting2D([...handlePieces(2), { id: 'v', name: 'V', height: 30, width: 40, quantity: 1, material: 'verre' }], [{ ...J_MAIN, quantity: 1 }, J_ROW_LEFT], { stockLimits: true, considerMaterial: true });
  assert.deepEqual(r.unplacedPieces.map((u) => u.unplacedReasonCode), ['no_matching_stock']);
});

test('J limits are deterministic', () => {
  const a = optimizeCutting2D(mixedHandleJob(), [J_MAIN, J_ROW_BOTH, J_ROW_LEFT], { stockLimits: true });
  const b = optimizeCutting2D(mixedHandleJob(), [J_MAIN, J_ROW_BOTH, J_ROW_LEFT], { stockLimits: true });
  assert.deepEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
});
