const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// What the taps of « Modifier à la main » do: a piece chosen, a place, and back.

const { openSession, stateOf, placesOf, tapPiece, turnSelected, tapPlan, setSelectedAside, openNewPanel, showSheet, undo, hasMoved, holdPiece, dropSpot, dropPiece } = loadTsModule('src/lib/manual-session.ts');
const { openManualBoard } = loadTsModule('src/lib/cutting/manual-plan.ts');
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const MAIN = { id: 's', width: 208, height: 278, kerf: 0.3, margin: 0, material: 'mdf', pricePerSheet: 500 };
const piece = (id, height, width, quantity = 1, extra = {}) => ({ id, name: id, height, width, quantity, rotatable: true, ...extra });
function session(pieces, options = {}) {
  const base = optimizeCutting2D(pieces, [MAIN], { kerfWidth: 3, ...options });
  return openSession(openManualBoard(base, { sheets: [MAIN], options, pieces }), 0);
}
const numberOf = (s, id) => stateOf(s).plan.placedPieces.find((p) => p.pieceId === `${id}_0`).pieceNumber;
const where = (s, number) => {
  const p = stateOf(s).plan.placedPieces.find((q) => q.pieceNumber === number);
  return p && [p.sheetIndex, p.x, p.y, p.width, p.height];
};

test('a tap chooses a piece, a second tap on it lets it go, and nothing moves', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  assert.deepEqual(placesOf(s), [], 'no piece chosen, no place lit');
  const once = tapPiece(s, 1);
  assert.equal(once.selected, 1);
  assert.ok(placesOf(once).length > 0);
  const twice = tapPiece(once, 1);
  assert.equal(twice.selected, null);
  assert.equal(stateOf(twice).plan, s.board.base);
  assert.equal(tapPiece(once, 2).selected, 2);
  assert.equal(tapPiece(s, 99).selected, null, 'no such piece');
});

test('a tap on a place moves the piece and lets it go', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(s, 'b');
  const moved = tapPlan(tapPiece(s, n), { x: 207, y: 277 });
  const [, x, y, width, height] = where(moved, n);
  assert.ok(Math.abs(x + width - 208) < 1e-6 && Math.abs(y + height - 278) < 1e-6, 'in the corner under the finger');
  assert.equal(moved.selected, null);
  assert.equal(hasMoved(moved), true);
});

test('a tap outside the places, or without a piece chosen, does nothing', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  assert.equal(tapPlan(s, { x: 207, y: 277 }), s);
  const chosen = tapPiece(s, numberOf(s, 'b'));
  const other = where(s, numberOf(s, 'a'));
  assert.equal(tapPlan(chosen, { x: other[1] + 1, y: other[2] + 1 }), chosen);
});

test('« Tourner » lights the places of the other way, and back', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40), piece('c', 30, 20, 1, { rotatable: false })]);
  const n = numberOf(s, 'b');
  const [, , , width, height] = where(s, n);
  const turned = turnSelected(tapPiece(s, n));
  assert.equal(turned.turned, true);
  assert.equal(turnSelected(turned).turned, false);
  const moved = tapPlan(turned, { x: 207, y: 277 });
  assert.deepEqual(where(moved, n).slice(3), [height, width]);
  assert.equal(moved.turned, false);
  const fixed = tapPiece(s, numberOf(s, 'c'));
  assert.equal(turnSelected(fixed), fixed, 'fixed by the list');
  assert.equal(turnSelected(s), s);
  assert.equal(tapPiece(turned, numberOf(s, 'a')).turned, false, 'another piece starts as it lies');
});

test('the panel shown is the one that received the piece, and always exists', () => {
  const s = session([piece('a', 270, 200), piece('b', 260, 200), piece('c', 250, 200)]);
  const last = showSheet(s, 2);
  assert.equal(last.sheetIndex, 2);
  assert.equal(showSheet(s, 9).sheetIndex, 2);
  const n = stateOf(s).plan.sheets[2].pieces[0].pieceNumber;
  const aside = setSelectedAside(tapPiece(last, n));
  assert.equal(stateOf(aside).plan.sheetsUsed, 2);
  assert.equal(aside.sheetIndex, 1);
  assert.equal(aside.selected, null);
  const back = openNewPanel(tapPiece(showSheet(aside, 0), n));
  assert.equal(back.sheetIndex, 2);
  assert.equal(where(back, n)[0], 2);
});

test('« Annuler », step by step, back to the very plan of the start', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40), piece('c', 270, 200)]);
  let now = s;
  now = tapPlan(tapPiece(showSheet(now, where(s, numberOf(s, 'b'))[0]), numberOf(now, 'b')), { x: 207, y: 277 });
  const moved = numberOf(s, 'b');
  now = setSelectedAside(tapPiece(now, moved));
  assert.equal(where(now, moved), undefined);
  now = openNewPanel(tapPiece(now, moved));
  now = undo(undo(now));
  assert.equal(now.sheetIndex, where(now, moved)[0], 'the panel where the piece is back');
  assert.equal(hasMoved(now), true);
  now = undo(now);
  assert.equal(stateOf(now).plan, s.board.base);
  assert.equal(hasMoved(now), false);
  assert.equal(undo(now), now);
});

/** The piece let go with its corner at (x, y), held by its middle. */
const drop = (hold, x, y) => dropSpot(hold, { x, y }, { x: x + hold.size.width / 2, y: y + hold.size.height / 2 });

test('a piece dragged with the mouse goes where a tap would put it', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(s, 'b');
  const [, x, y, width, height] = where(s, n);
  const hold = holdPiece(s, n);
  assert.equal(hold.session.selected, n, 'its places light up');
  assert.deepEqual(hold.size, { width, height });
  assert.equal(drop(hold, x + 2, y + 2), null, 'let go where it was');
  const moved = dropPiece(hold, drop(hold, 208 - width - 5, 278 - height - 5));
  assert.deepEqual(stateOf(moved), stateOf(tapPlan(tapPiece(s, n), { x: 207, y: 277 })));
  assert.equal(moved.selected, null);
  assert.equal(stateOf(undo(moved)).plan, s.board.base);
  assert.equal(holdPiece(s, 99), null, 'no such piece');
});

test('a piece let go half out of the panel is set against its edge', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(s, 'b');
  const hold = holdPiece(s, n);
  const { width, height } = hold.size;
  const spot = drop(hold, 208 - width / 3, 278 - height / 3);
  assert.ok(Math.abs(spot.x + width - 208) < 1e-6 && Math.abs(spot.y + height - 278) < 1e-6);
});

test('a waiting piece is dragged back into the plan', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(s, 'b');
  const waiting = setSelectedAside(tapPiece(s, n));
  const hold = holdPiece(waiting, n);
  const back = dropPiece(hold, drop(hold, 150, 200));
  assert.ok(where(back, n));
  assert.deepEqual(stateOf(back).aside, []);
});

test('a piece turned stays turned while it is dragged, and may be laid where it is', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(s, 'b');
  const [, x, y, width, height] = where(s, n);
  const hold = holdPiece(turnSelected(tapPiece(s, n)), n);
  assert.deepEqual(hold.size, { width: height, height: width });
  const there = dropPiece(hold, drop(hold, x, y));
  assert.deepEqual(where(there, n).slice(1), [x, y, height, width]);
  assert.equal(holdPiece(turnSelected(tapPiece(s, n)), numberOf(s, 'a')).session.turned, false, 'another piece starts as it lies');
});

test('« Annuler » with a piece chosen lets it go', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  const moved = tapPlan(tapPiece(s, 2), { x: 207, y: 277 });
  assert.equal(undo(tapPiece(moved, 1)).selected, null);
});

test('a piece put back by hand where it was: nothing has moved', () => {
  const s = session([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(s, 'b');
  const [, x, y] = where(s, n);
  const there = tapPlan(tapPiece(s, n), { x: 207, y: 277 });
  const back = tapPlan(tapPiece(there, n), { x: x + 0.1, y: y + 0.1 });
  assert.equal(stateOf(back).plan, s.board.base);
  assert.equal(hasMoved(back), false);
});
