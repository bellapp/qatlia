const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Voir sur le plan » (owner, 2026-12-04): a workshop cutting 100 to 300
// pieces a day asks « where is my piece 7? » at the machine. A placed piece of
// a 2D plan carries `pieceId` = `${listPiece.id}_${copyIndex}` (expandPieces,
// src/lib/cutting/binpacking.ts); these helpers go from a list line to its
// placed copies and back.

const {
  placedOf,
  locatablePieceIds,
  listPieceIdOfPlaced,
  sheetsHolding,
  sheetToShow,
  stepSheet,
  nextLocated,
  stripLocateLayer,
  LOCATE_LAYER_ATTR,
} = loadTsModule('src/lib/plan-locate.ts');
const { optimizeCutting, optimizeCutting1D } = loadTsModule('src/lib/cutting/binpacking.ts');

const placed = (pieceId, sheetIndex = 0, extra = {}) => ({
  pieceId, pieceNumber: 1, sheetIndex, x: 0, y: 0, width: 10, height: 10, originalWidth: 10, originalHeight: 10, rotated: false, ...extra,
});
const plan = (placedPieces, extra = {}) => ({ cutMode: '2d', placedPieces, ...extra });
const ids = (list) => list.map((p) => p.pieceId).sort();

test('placedOf finds every copy of one list line, and only its own', () => {
  const result = plan([placed('a_0'), placed('a_1', 1), placed('a_10', 2), placed('a_1_0'), placed('ab_0'), placed('b_0')]);
  assert.deepEqual(ids(placedOf(result, 'a')), ['a_0', 'a_1', 'a_10']);
  // A list id that is the prefix of another one never takes its copies.
  assert.deepEqual(ids(placedOf(result, 'a_1')), ['a_1_0']);
  assert.deepEqual(ids(placedOf(result, 'ab')), ['ab_0']);
  assert.deepEqual(placedOf(result, 'c'), []);
  // The copy index is digits only.
  assert.deepEqual(placedOf(plan([placed('a_x'), placed('a_'), placed('a_1a')]), 'a'), []);
});

test('ids carrying regular-expression characters are matched literally', () => {
  const result = plan([placed('p.1_0'), placed('pX1_0'), placed('a+b_0'), placed('aab_0'), placed('(x)_3'), placed('[1]_0'), placed('a*_0')]);
  assert.deepEqual(ids(placedOf(result, 'p.1')), ['p.1_0']);
  assert.deepEqual(ids(placedOf(result, 'a+b')), ['a+b_0']);
  assert.deepEqual(ids(placedOf(result, '(x)')), ['(x)_3']);
  assert.deepEqual(ids(placedOf(result, '[1]')), ['[1]_0']);
  assert.deepEqual(ids(placedOf(result, 'a*')), ['a*_0']);
  assert.deepEqual(placedOf(result, 'a'), []);
});

// The collision that does happen: duplicating « a » names the copy « a_2 »
// (ensureUniquePieceId), while « a » with a quantity of 3 already places an « a_2 ».
test('a duplicated line (a_2) and the third copy of « a » (a_2) are told apart', () => {
  const pieces = [
    { id: 'a', name: 'Côté', height: 60, width: 40, quantity: 3 },
    { id: 'a_2', name: 'Côté', height: 60, width: 40, quantity: 1 },
  ];
  const result = optimizeCutting(pieces, { id: 's', height: 280, width: 207, kerf: 0, margin: 0, material: 'mdf' });
  assert.equal(result.placedPieces.length, 4);
  assert.deepEqual(ids(placedOf(result, 'a')), ['a_0', 'a_1', 'a_2']);
  assert.deepEqual(ids(placedOf(result, 'a_2')), ['a_2_0']);

  for (const p of result.placedPieces) {
    const expected = p.pieceId === 'a_2_0' ? 'a_2' : 'a';
    assert.equal(listPieceIdOfPlaced(p, pieces), expected, p.pieceId);
  }
  assert.deepEqual([...locatablePieceIds(result, pieces)].sort(), ['a', 'a_2']);
});

test('locatablePieceIds keeps the list lines with at least one placed copy, in 2D only', () => {
  const pieces = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { name: 'no id' }];
  const result = plan([placed('a_0'), placed('a_1', 2), placed('c_0', 1), placed('zzz_0')]);
  assert.deepEqual([...locatablePieceIds(result, pieces)].sort(), ['a', 'c']);
  assert.equal(locatablePieceIds(null, pieces).size, 0);
  assert.equal(locatablePieceIds(undefined, pieces).size, 0);
  // A plan of bars has no pieceId: nothing can be located.
  const bars = optimizeCutting1D([{ id: 'a', name: 'Montant', height: 1, width: 120, quantity: 2 }], 600, 3);
  assert.equal(bars.cutMode, '1d');
  assert.ok(bars.placedPieces.length > 0);
  assert.equal(locatablePieceIds(bars, [{ id: 'a' }]).size, 0);
  assert.deepEqual(placedOf(bars, 'a'), []);
  // Even a 1D plan that would carry ids is never located.
  assert.equal(locatablePieceIds(plan([placed('a_0')], { cutMode: '1d' }), pieces).size, 0);
  assert.deepEqual(placedOf(plan([placed('a_0')], { cutMode: '1d' }), 'a'), []);
});

test('an old saved plan without pieceId locates nothing, and breaks nothing', () => {
  const old = plan([placed(undefined), placed(undefined, 1)], { cutMode: undefined });
  assert.equal(locatablePieceIds(old, [{ id: 'a' }]).size, 0);
  assert.deepEqual(placedOf(old, 'a'), []);
  assert.equal(listPieceIdOfPlaced(old.placedPieces[0], [{ id: 'a' }]), null);
  // A plan without placedPieces at all.
  assert.equal(locatablePieceIds({ cutMode: '2d' }, [{ id: 'a' }]).size, 0);
  // No cutMode on a 2D plan (saved before the field): still 2D.
  assert.deepEqual([...locatablePieceIds(plan([placed('a_0')], { cutMode: undefined }), [{ id: 'a' }])], ['a']);
});

test('listPieceIdOfPlaced gives the list line a placed piece comes from, or null', () => {
  const pieces = [{ id: 'a' }, { id: 'a_1' }];
  assert.equal(listPieceIdOfPlaced(placed('a_0'), pieces), 'a');
  assert.equal(listPieceIdOfPlaced(placed('a_1'), pieces), 'a');
  assert.equal(listPieceIdOfPlaced(placed('a_1_0'), pieces), 'a_1');
  // The line was deleted since the run, or never had this id.
  assert.equal(listPieceIdOfPlaced(placed('b_0'), pieces), null);
  assert.equal(listPieceIdOfPlaced(placed('a'), pieces), null);
  assert.equal(listPieceIdOfPlaced(placed(undefined), pieces), null);
});

test('sheetsHolding lists each panel holding the piece once, in order', () => {
  const result = plan([placed('a_0', 3), placed('a_1', 0), placed('a_2', 3), placed('b_0', 1), placed('a_3', 2)]);
  assert.deepEqual(sheetsHolding(result, 'a'), [0, 2, 3]);
  assert.deepEqual(sheetsHolding(result, 'b'), [1]);
  assert.deepEqual(sheetsHolding(result, 'c'), []);
  assert.deepEqual(sheetsHolding(null, 'a'), []);
});

test('the plan keeps its panel when it holds the piece, else shows the first one that does', () => {
  assert.equal(sheetToShow([0, 2, 3], 2), 2);
  assert.equal(sheetToShow([0, 2, 3], 1), 0);
  assert.equal(sheetToShow([4], 0), 4);
  assert.equal(sheetToShow([], 5), 5);
});

test('◀ ▶ go through the panels holding the piece only, round and round', () => {
  const sheets = [0, 2, 5];
  assert.equal(stepSheet(sheets, 0, 1), 2);
  assert.equal(stepSheet(sheets, 2, 1), 5);
  assert.equal(stepSheet(sheets, 5, 1), 0);
  assert.equal(stepSheet(sheets, 0, -1), 5);
  assert.equal(stepSheet(sheets, 5, -1), 2);
  // From a panel that does not hold it (tabs used meanwhile): the next / previous holder.
  assert.equal(stepSheet(sheets, 3, 1), 5);
  assert.equal(stepSheet(sheets, 3, -1), 2);
  assert.equal(stepSheet(sheets, 6, 1), 0);
  assert.equal(stepSheet(sheets, -1, -1), 5);
  // One panel: it stays.
  assert.equal(stepSheet([4], 4, 1), 4);
  assert.equal(stepSheet([4], 4, -1), 4);
  assert.equal(stepSheet([], 1, 1), 1);
});

test('a tap on the plan locates its line, a second tap on it clears, anything else keeps the current one', () => {
  const locatable = new Set(['a', 'b']);
  // Nothing located yet: the tapped line.
  assert.equal(nextLocated(null, 'a', locatable), 'a');
  // Another line: it takes over.
  assert.equal(nextLocated('a', 'b', locatable), 'b');
  // The same line again: cleared.
  assert.equal(nextLocated('a', 'a', locatable), null);
  // A piece whose line is gone, or not on this plan (or a stale plan, where
  // nothing is locatable): the tap changes nothing.
  assert.equal(nextLocated('a', null, locatable), 'a');
  assert.equal(nextLocated(null, null, locatable), null);
  assert.equal(nextLocated('a', 'c', locatable), 'a');
  assert.equal(nextLocated(null, 'a', new Set()), null);
});

// --- exports ---------------------------------------------------------------

/** The least of a DOM the stripper uses: querySelectorAll and remove. */
function fakeSvg(children) {
  const nodes = children.map((attrs) => {
    const node = { attrs, removed: false, remove() { node.removed = true; } };
    return node;
  });
  return {
    nodes,
    querySelectorAll(selector) {
      const match = selector.match(/^\[([\w-]+)\]$/);
      assert.ok(match, `a plain attribute selector: ${selector}`);
      return nodes.filter((node) => !node.removed && match[1] in node.attrs);
    },
  };
}

test('stripLocateLayer takes the highlight out of the exported clone, and nothing else', () => {
  assert.equal(LOCATE_LAYER_ATTR, 'data-locate-layer');
  const svg = fakeSvg([{ 'data-testid': 'piece-svg-rect' }, { [LOCATE_LAYER_ATTR]: '' }, { 'data-testid': 'offcut-svg-group' }]);
  stripLocateLayer(svg);
  assert.deepEqual(svg.nodes.map((node) => node.removed), [false, true, false]);
  // Without a highlight it is a no-op.
  const plain = fakeSvg([{ 'data-testid': 'piece-svg-rect' }]);
  stripLocateLayer(plain);
  assert.deepEqual(plain.nodes.map((node) => node.removed), [false]);
});
