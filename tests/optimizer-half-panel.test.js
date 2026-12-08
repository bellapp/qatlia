const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Half panel (spec 2026-12-07, « Le demi-panneau » and « Calcul »): with the
// option ticked, the optimizer lays the last sheet of the plain plan again on
// half a panel. The first N - 1 sheets stay those of the plain plan; what does
// not fit the half is listed as unplaced, never lost.

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const SHEET = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1 };

function plan(pieces, half) {
  return optimizeCutting2D(pieces, [SHEET], half ? { halfLastPanel: half } : {});
}

// The customer's cut list of tests/remnant-whole.test.js, as typed in the atelier: [height, width, quantity].
const CUSTOMER_ROWS = [
  [158.8, 55.8, 2], [251, 55.8, 2], [251, 45, 2], [50.6, 45, 10], [50.4, 44.9, 2], [35, 44.9, 4],
  [50.4, 10, 4], [40, 12, 8], [40.6, 12, 4], [46.4, 14.3, 4], [247.3, 52.2, 2], [104.8, 55.8, 2],
  [44.4, 53.8, 2], [44.4, 52, 1], [52.1, 43.8, 2], [69.8, 32.8, 2], [15, 30.8, 2], [69.8, 14.4, 1],
  [30, 10, 2], [60.4, 10, 1], [139.8, 32.8, 2], [35, 32.8, 2], [31.4, 31, 4],
];
const CUSTOMER_PIECES = CUSTOMER_ROWS.map(([height, width, quantity], index) => ({
  id: `row${index}`, height, width, quantity, material: 'mdf',
}));
const CUSTOMER_SHEET = { id: 's0', height: 279, width: 206, kerf: 0.3, margin: 1, material: 'mdf', quantity: 1 };

function overlap(a, b, epsilon = 1e-9) {
  return a.x < b.x + b.width - epsilon && a.x + a.width > b.x + epsilon
    && a.y < b.y + b.height - epsilon && a.y + a.height > b.y + epsilon;
}

/** Every piece inside its panel's margins, nothing overlapping, offcuts clear of pieces and of each other. */
function assertSoundPlan(result, sheet) {
  const margin = Math.max(0, sheet.margin || 0);
  for (const panel of result.sheets) {
    for (const piece of panel.pieces) {
      assert.ok(piece.x >= margin - 1e-9 && piece.y >= margin - 1e-9, `piece ${piece.pieceId} is inside the edge margin`);
      assert.ok(piece.x + piece.width <= panel.width - margin + 1e-9, `piece ${piece.pieceId} runs past the usable width`);
      assert.ok(piece.y + piece.height <= panel.height - margin + 1e-9, `piece ${piece.pieceId} runs past the usable height`);
    }
    for (let i = 0; i < panel.pieces.length; i += 1) {
      for (let j = i + 1; j < panel.pieces.length; j += 1) {
        assert.equal(overlap(panel.pieces[i], panel.pieces[j]), false, `pieces ${panel.pieces[i].pieceId} and ${panel.pieces[j].pieceId} overlap on panel ${panel.index}`);
      }
    }
    for (const offcut of panel.offcuts) {
      assert.ok(offcut.x >= margin - 1e-9 && offcut.y >= margin - 1e-9, `offcut ${offcut.id} is inside the edge margin`);
      assert.ok(offcut.x + offcut.width <= panel.width - margin + 1e-9, `offcut ${offcut.id} runs past the usable width`);
      assert.ok(offcut.y + offcut.height <= panel.height - margin + 1e-9, `offcut ${offcut.id} runs past the usable height`);
      for (const piece of panel.pieces) {
        assert.equal(overlap(offcut, piece), false, `offcut ${offcut.id} overlaps piece ${piece.pieceId}`);
      }
    }
    for (let i = 0; i < panel.offcuts.length; i += 1) {
      for (let j = i + 1; j < panel.offcuts.length; j += 1) {
        assert.equal(overlap(panel.offcuts[i], panel.offcuts[j]), false, `offcuts ${panel.offcuts[i].id} and ${panel.offcuts[j].id} overlap`);
      }
    }
  }
}

// 3 full panels' worth of full-size pieces, then a remainder for the last panel.
const FULL = { id: 'full', height: 278, width: 208, quantity: 3 };

test('unticked: no half, four whole panels, nothing unplaced', () => {
  const result = plan([FULL, { id: 'a', height: 230, width: 50, quantity: 3 }]);
  assert.equal(result.halfPanel, undefined);
  assert.equal(result.sheetsUsed, 4);
  assert.equal(result.sheets[3].width, 208);
  assert.equal(result.unplacedPieces.length, 0);
  assert.ok(result.sheets.every((sheet) => !('half' in sheet)));
});
test('vertical: two 230 x 50 pieces go on a 278 x 104 half', () => {
  const result = plan([FULL, { id: 'a', height: 230, width: 50, quantity: 2 }], 'vertical');
  assert.equal(result.sheetsUsed, 4);
  assert.deepEqual(result.halfPanel, { sheetIndex: 3, width: 104, height: 278, cut: 'vertical' });
  assert.equal(result.sheets[3].width, 104);
  assert.equal(result.sheets[3].half, 'vertical');
  assert.equal(result.unplacedPieces.length, 0);
  assertSoundPlan(result, SHEET);
});
test('horizontal: a 120 x 120 piece goes on a 139 x 208 half', () => {
  const result = plan([FULL, { id: 'a', height: 120, width: 120, quantity: 1 }], 'horizontal');
  assert.deepEqual(result.halfPanel, { sheetIndex: 3, width: 208, height: 139, cut: 'horizontal' });
  assert.equal(result.unplacedPieces.length, 0);
});
test('rule 7: what does not fit the half is listed, and the half stays', () => {
  const result = plan([FULL, { id: 'a', height: 230, width: 50, quantity: 3 }], 'vertical');
  assert.equal(result.sheetsUsed, 4);
  assert.equal(result.halfPanel.sheetIndex, 3);
  assert.equal(result.sheets[3].pieces.length, 2);
  assert.equal(result.unplacedPieces.length, 1);
  assert.equal(result.unplacedPieces[0].unplacedReasonCode, 'half_panel');
  assert.match(result.unplacedPieces[0].unplacedReason, /demi-panneau/);
});
test('nothing fits the half: no last sheet, every piece of it listed', () => {
  const result = plan([FULL, { id: 'a', height: 120, width: 120, quantity: 1 }], 'vertical');
  assert.equal(result.sheetsUsed, 3);
  assert.equal(result.halfPanel, undefined);
  assert.equal(result.unplacedPieces.length, 1);
  assert.equal(result.unplacedPieces[0].unplacedReasonCode, 'half_panel');
});
test('the first N - 1 panels are the unticked plan\'s', () => {
  const pieces = CUSTOMER_PIECES;
  const base = optimizeCutting2D(pieces, [CUSTOMER_SHEET], {});
  const half = optimizeCutting2D(pieces, [CUSTOMER_SHEET], { halfLastPanel: 'vertical' });
  assert.deepEqual(half.sheets.slice(0, base.sheets.length - 1), base.sheets.slice(0, base.sheets.length - 1));
  assert.ok(half.sheets.length <= base.sheets.length);
  assert.equal(half.placedPieces.length + half.unplacedPieces.length, base.placedPieces.length + base.unplacedPieces.length);
  assertSoundPlan(half, CUSTOMER_SHEET);
});
test('waste is counted on N - 1 panels and a half', () => {
  const result = plan([FULL, { id: 'a', height: 230, width: 50, quantity: 2 }], 'vertical');
  assert.equal(result.totalAreaAvailable, 3 * 278 * 208 + 278 * 104);
});
test('single sheet only: the one panel is the half', () => {
  const result = optimizeCutting2D([{ id: 'a', height: 100, width: 50, quantity: 2 }], [SHEET], { halfLastPanel: 'vertical', singleSheetOnly: true });
  assert.equal(result.sheetsUsed, 1);
  assert.deepEqual(result.halfPanel, { sheetIndex: 0, width: 104, height: 278, cut: 'vertical' });
});
test('a handle panel takes the option too, laid by the J layout (tests/optimizer-half-panel-j.test.js)', () => {
  const sheet = { ...SHEET, hasHandleProfile: true };
  const pieces = [{ id: 'a', height: 60, width: 40, quantity: 4 }];
  const result = optimizeCutting2D(pieces, [sheet], { halfLastPanel: 'horizontal' });
  assert.deepEqual(result.halfPanel, { sheetIndex: 0, width: 208, height: 139, cut: 'horizontal' });
  assert.ok(result.placedPieces.every((p) => p.handleSide === 'left' || p.handleSide === 'right'));
});
test('two stock entries, or a value that is not a cut: the option is ignored', () => {
  const pieces = [{ id: 'a', height: 100, width: 50, quantity: 2 }];
  assert.equal(optimizeCutting2D(pieces, [SHEET, { ...SHEET, id: 's1' }], { halfLastPanel: 'vertical' }).halfPanel, undefined);
  assert.equal(optimizeCutting2D(pieces, [SHEET], { halfLastPanel: 'diagonal' }).halfPanel, undefined);
});
test('two rows sharing an id: no piece taken twice, none lost', () => {
  const pieces = [FULL, { id: 'dup', height: 100, width: 50, quantity: 1 }, { id: 'dup', height: 100, width: 40, quantity: 1 }];
  const result = plan(pieces, 'vertical');
  assert.equal(result.placedPieces.length + result.unplacedPieces.length, 5);
  assert.equal(result.sheets[3].pieces.length, 2);
  assert.deepEqual(result.sheets[3].pieces.map((p) => p.originalIndex).sort(), [1, 2]);
});
test('the same job gives the same plan twice', () => {
  const pieces = [FULL, { id: 'a', height: 230, width: 50, quantity: 3 }];
  assert.deepEqual(plan(pieces, 'vertical'), plan(pieces, 'vertical'));
});
test('grain: a locked piece is not turned to fit the half', () => {
  const sheet = { ...SHEET, hasGrain: true, grainOrientation: 'vertical' };
  const result = optimizeCutting2D([FULL, { id: 'a', height: 100, width: 180, quantity: 1, grain: 'vertical' }], [sheet], { halfLastPanel: 'horizontal' });
  const placed = result.sheets[3].pieces.find((p) => p.pieceId === 'a_0');
  assert.ok(placed, 'it fits the 139 x 208 half as typed');
  assert.equal(placed.rotated, false);
  // Vertical half (104 wide): it would only fit turned, so it is listed instead.
  const vertical = optimizeCutting2D([FULL, { id: 'a', height: 100, width: 180, quantity: 1, grain: 'vertical' }], [sheet], { halfLastPanel: 'vertical' });
  assert.equal(vertical.unplacedPieces[0].unplacedReasonCode, 'half_panel');
});
