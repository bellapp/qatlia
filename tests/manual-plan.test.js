const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { seededLists, randomFrom, tooClose, inside } = require('./helpers/seeded-lists');

// The plan while it is changed by hand: the same object as a computed plan, so
// the screen, the PDF, the quote and the price all follow it.

const lib = loadTsModule('src/lib/cutting/manual-plan.ts');
const { openManualBoard, mayTurnUnit, placesFor, placeAt, newPanelFor, placeOnNewPanel, canSetAside, setAside, canFinish } = lib;
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { computeCostBreakdown } = loadTsModule('src/lib/costing.ts');
const { edgeSidesOnPlan } = loadTsModule('src/lib/cutting/edge-lines.ts');
const { isCuttable } = loadTsModule('src/lib/cutting/saw-cuts.ts');
const { pickRestorableResult } = loadTsModule('src/lib/projects/restore.ts');

const MAIN = { id: 's', width: 208, height: 278, kerf: 0.3, margin: 0, material: 'mdf', pricePerSheet: 500 };
const piece = (id, height, width, quantity = 1, extra = {}) => ({ id, name: id, height, width, quantity, rotatable: true, ...extra });

function board(pieces, { sheets = [MAIN], options = {} } = {}) {
  const base = optimizeCutting2D(pieces, sheets, { kerfWidth: 3, ...options });
  return openManualBoard(base, { sheets, options, pieces });
}
const numberOf = (state, id) => [...state.plan.placedPieces, ...state.aside].find((p) => p.pieceId === `${id}_0`).pieceNumber;
const unit = (state, number) => state.plan.placedPieces.find((p) => p.pieceNumber === number);
const firstPlace = (b, state, number, turned = false) => {
  const [place] = placesFor(b, state, number, turned);
  return place && [place.sheetIndex, place.zones[0].spots[0]];
};
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 0.02, `${message}: ${a} ≠ ${b}`);

/** The figures of a plan counted again from its panels alone. */
function checkFigures(plan, setup) {
  const { kerf, margin } = setup.sheets[0];
  assert.equal(plan.sheetsUsed, plan.sheets.length);
  assert.deepEqual(plan.placedPieces, plan.sheets.flatMap((s) => s.pieces));
  assert.deepEqual(plan.offcuts, plan.sheets.flatMap((s) => s.offcuts));
  let [used, available, sawn] = [0, 0, 0];
  plan.sheets.forEach((sheet, index) => {
    const area = { x: margin, y: margin, width: sheet.width - margin * 2, height: sheet.height - margin * 2 };
    assert.equal(sheet.index, index);
    assert.ok(sheet.pieces.length > 0, 'no empty panel');
    sheet.pieces.forEach((p, i) => {
      assert.equal(p.sheetIndex, index);
      assert.ok(inside(p, area), 'inside the panel');
      assert.ok(!sheet.pieces.slice(i + 1).some((other) => tooClose(p, other, kerf)), 'a blade between the pieces');
    });
    assert.ok(isCuttable(sheet.pieces, kerf));
    const own = sheet.pieces.reduce((sum, p) => sum + p.width * p.height, 0);
    near(sheet.usedArea, own, 'area used');
    near(sheet.wasteRate, Math.round((1 - own / (sheet.width * sheet.height)) * 1000) / 10, 'waste of the panel');
    const left = sheet.offcuts.reduce((sum, o) => sum + o.width * o.height, 0);
    assert.ok(own + left <= sheet.width * sheet.height + 0.01);
    for (const o of sheet.offcuts) assert.ok(o.sheetIndex === index && o.id.startsWith(`sheet${index}_`) && !sheet.pieces.some((p) => tooClose(o, p, 0)));
    for (const c of sheet.cuts) assert.ok(c.sheetIndex === index && c.id.startsWith(`sheet${index}_`));
    used += own;
    available += sheet.width * sheet.height;
    sawn += sheet.cuts.reduce((sum, c) => sum + c.lengthCm, 0);
  });
  near(plan.totalAreaUsed, used, 'total area used');
  near(plan.totalAreaAvailable, available, 'total area');
  near(plan.wastePercentage, Math.round((1 - used / available) * 1000) / 10, 'waste');
  near(plan.totalLinearCutMeters, Math.round(sawn / 10) / 10, 'metres');
  assert.equal(plan.costingInput.material.sheets.length, plan.sheets.length);
  plan.costingInput.material.sheets.forEach((line, i) => {
    assert.equal(line.widthCm, plan.sheets[i].width);
    assert.equal(line.heightCm, plan.sheets[i].height);
  });
  assert.deepEqual(plan.costBreakdown, computeCostBreakdown(plan.costingInput));
  assert.equal(plan.materialStats.reduce((sum, m) => sum + m.sheetsUsed, 0), plan.sheets.length);
  assert.equal(plan.materialStats.reduce((sum, m) => sum + m.totalPieces, 0), plan.placedPieces.length);
}

test('opening changes nothing: the very plan on screen', () => {
  const b = board([piece('a', 100, 50, 3)]);
  assert.equal(b.start.plan, b.base);
  assert.deepEqual(b.start.aside, []);
  assert.equal(canFinish(b, b.start), true);
});

test('a plan the mode cannot work on has no board', () => {
  const pieces = [piece('a', 100, 50, 3)];
  const base = optimizeCutting2D(pieces, [MAIN], { kerfWidth: 3 });
  const open = (plan, sheets = [MAIN]) => openManualBoard(plan, { sheets, options: {}, pieces });
  assert.ok(open(base));
  assert.equal(open({ ...base, cutMode: '1d' }), null, 'bars');
  assert.equal(open({ ...base, handleProfileWidth: 3 }), null, 'J plan');
  assert.equal(open(base, [{ ...MAIN, hasHandleProfile: true }]), null, 'J panel');
  assert.equal(open({ ...base, costingInput: undefined }), null, 'no price detail');
  assert.equal(open({ ...base, sheets: base.sheets.map(({ cuts, ...rest }) => rest) }), null, 'saved before the cuts were');
  assert.equal(open({ ...base, sheets: base.sheets.map(({ pieces: _p, ...rest }) => rest) }), null, 'no pieces by panel');
  const twice = base.sheets.map((s) => ({ ...s, pieces: s.pieces.map((p) => ({ ...p, pieceNumber: 1 })) }));
  assert.equal(open({ ...base, sheets: twice, placedPieces: twice.flatMap((s) => s.pieces) }), null, 'two pieces of one number');
  assert.equal(open(base, [{ ...MAIN, kerf: 0.5 }]), null, 'computed with another blade');
  assert.equal(open(null), null);
});

test('a panel filled by one piece has no cut, and opens', () => {
  assert.ok(board([piece('a', 278, 208), piece('b', 50, 50)]));
});

test('a piece moved and moved back gives the plan back, untouched', () => {
  const b = board([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(b.start, 'b');
  const before = unit(b.start, n);
  const moved = placeAt(b, b.start, n, false, ...firstPlace(b, b.start, n));
  assert.notEqual(moved.plan, b.base);
  assert.equal(moved.plan.handEdited, true);
  assert.equal(unit(moved, n).pieceNumber, n);
  checkFigures(moved.plan, b.setup);
  const back = placeAt(b, moved, n, false, 0, { x: before.x, y: before.y });
  assert.equal(back.plan, b.base);
});

test('a place that is not allowed changes nothing', () => {
  const b = board([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(b.start, 'b');
  const a = unit(b.start, numberOf(b.start, 'a'));
  assert.equal(placeAt(b, b.start, n, false, 0, { x: a.x, y: a.y }), b.start);
  assert.equal(placeAt(b, b.start, n, false, 0, { x: 200, y: 0 }), b.start);
  assert.equal(placeAt(b, b.start, n, false, 7, { x: 0, y: 0 }), b.start);
});

test('sixty moves at random: no piece lost, every panel sawable, every figure right, the other panels as they were', () => {
  for (const [list, pieces] of seededLists(10, 31).entries()) {
    const next = randomFrom(list + 1);
    const pick = (items) => items[Math.floor(next() * items.length)];
    const banded = pieces.map((p, i) => (i % 2 ? p : { ...p, edges: { top: true, color: 'white' } }));
    const b = board(banded, { options: { laborPricing: { mode: 'per_meter', value: 4 }, edgeBandPricePerM: 3 } });
    const all = b.start.plan.placedPieces.map((p) => p.pieceNumber).sort((x, y) => x - y);
    let state = b.start;
    for (let i = 0; i < 60; i += 1) {
      const number = pick(all);
      const turned = next() < 0.4;
      const from = state;
      const kind = next();
      if (kind < 0.15 && canSetAside(state, number)) state = setAside(b, state, number);
      else if (kind < 0.25 && newPanelFor(b, state, number, turned)) state = placeOnNewPanel(b, state, number, turned);
      else {
        const places = placesFor(b, state, number, turned);
        if (places.length === 0) continue;
        const place = pick(places);
        state = placeAt(b, state, number, turned, place.sheetIndex, pick(pick(place.zones).spots));
      }
      const now = [...state.plan.placedPieces, ...state.aside].map((p) => p.pieceNumber).sort((x, y) => x - y);
      assert.deepEqual(now, all, 'the same pieces, once each');
      checkFigures(state.plan, b.setup);
      // A panel nobody touched keeps its very values.
      if (state.plan.sheets.length === from.plan.sheets.length) {
        const changed = state.plan.sheets.filter((sheet, s) => sheet !== from.plan.sheets[s]).length;
        assert.ok(changed <= 2, `${changed} panels changed`);
      }
    }
    const ends = state.aside.reduce((s, p) => placeOnNewPanel(b, s, p.pieceNumber, false), state);
    assert.equal(canFinish(b, ends), true);
    near(ends.plan.costBreakdown.edgeCost, b.base.costBreakdown.edgeCost, 'the banding of all the pieces');
  }
});

test('an emptied panel goes, and those after it follow', () => {
  const b = board([piece('a', 270, 200), piece('b', 260, 200), piece('c', 250, 200)]);
  assert.equal(b.base.sheetsUsed, 3);
  const second = b.base.sheets[1].pieces[0].pieceNumber;
  const state = setAside(b, b.start, second);
  assert.equal(state.plan.sheetsUsed, 2);
  assert.equal(state.plan.costBreakdown.materialCost, 1000);
  checkFigures(state.plan, b.setup);
  assert.equal(canFinish(b, state), false, 'a piece of the plan is waiting');
  const again = placeOnNewPanel(b, state, second, false);
  assert.equal(again.plan.sheetsUsed, 3);
  assert.equal(again.plan.costBreakdown.materialCost, 1500);
  assert.equal(canFinish(b, again), true);
});

test('the last piece of the plan cannot be set aside', () => {
  const b = board([piece('a', 100, 50)]);
  assert.equal(canSetAside(b.start, 1), false);
  assert.equal(setAside(b, b.start, 1), b.start);
});

test('a half panel keeps its size and its price, wherever it is; emptied, it goes', () => {
  const pieces = [piece('a', 270, 200), piece('b', 60, 40), piece('c', 50, 30)];
  const b = board(pieces, { options: { halfLastPanel: 'horizontal' } });
  assert.deepEqual([b.base.sheetsUsed, b.base.halfPanel.sheetIndex, b.base.costBreakdown.materialCost], [2, 1, 750]);
  const [nb, nc] = ['b', 'c'].map((id) => numberOf(b.start, id));
  const added = placeOnNewPanel(b, b.start, nb, false);
  assert.deepEqual(added.plan.halfPanel, b.base.halfPanel);
  assert.equal(added.plan.costBreakdown.materialCost, 1250, 'a whole panel more');
  assert.equal(added.plan.sheets[2].height, 278);
  checkFigures(added.plan, b.setup);
  const first = setAside(b, added, numberOf(added, 'a'));
  assert.equal(first.plan.halfPanel.sheetIndex, 0, 'the half is now the first panel');
  const emptied = placeAt(b, added, nc, false, ...[2, placesFor(b, added, nc, false).find((p) => p.sheetIndex === 2).zones[0].spots[0]]);
  assert.equal('halfPanel' in emptied.plan, false);
  assert.equal(emptied.plan.costBreakdown.materialCost, 1000);
});

test('the chants turn with the piece, a square one included', () => {
  const edges = { top: true, color: 'white' };
  const b = board([piece('a', 100, 50, 1, { edges }), piece('b', 40, 40, 1, { edges })], { options: { edgeBandPricePerM: 10 } });
  for (const id of ['a', 'b']) {
    const n = numberOf(b.start, id);
    const before = unit(b.start, n);
    const state = placeAt(b, b.start, n, true, ...firstPlace(b, b.start, n, true));
    const after = unit(state, n);
    assert.equal(after.rotated, !before.rotated);
    assert.deepEqual([after.width, after.height], [before.height, before.width]);
    assert.deepEqual([after.originalWidth, after.originalHeight], [before.originalWidth, before.originalHeight]);
    assert.notDeepEqual(edgeSidesOnPlan(after), edgeSidesOnPlan(before));
    assert.equal(Object.values(edgeSidesOnPlan(after)).filter(Boolean).length, 1);
    assert.equal(state.plan.costBreakdown.edgeCost, b.base.costBreakdown.edgeCost);
  }
});

test('a square piece turned where it lies is a place like another', () => {
  const b = board([piece('a', 278, 208, 1), piece('b', 40, 40, 1, { edges: { top: true } })]);
  const n = numberOf(b.start, 'b');
  const own = unit(b.start, n);
  const spots = (turned) => placesFor(b, b.start, n, turned).flatMap((p) => p.zones.flatMap((z) => z.spots));
  const here = (s) => Math.abs(s.x - own.x) < 0.01 && Math.abs(s.y - own.y) < 0.01;
  assert.equal(spots(false).some(here), false);
  assert.equal(spots(true).some(here), true);
});

test('only a piece the list lets turn can turn', () => {
  const list = [piece('free', 100, 50), piece('fixed', 90, 40, 1, { rotatable: false }), piece('grain', 80, 30, 1, { grain: 'vertical' })];
  const may = (b, id) => mayTurnUnit(b, b.start, numberOf(b.start, id));
  const b = board(list);
  assert.deepEqual(['free', 'fixed', 'grain'].map((id) => may(b, id)), [true, false, false]);
  // The rows in another order: each piece is still read on its own line.
  const shuffled = openManualBoard(b.base, { ...b.setup, pieces: [list[2], list[0], list[1]] });
  assert.deepEqual(['free', 'fixed', 'grain'].map((id) => may(shuffled, id)), [true, false, false]);
  const retyped = openManualBoard(b.base, { ...b.setup, pieces: [{ ...list[0], id: 'other' }] });
  assert.equal(may(retyped, 'free'), false, 'its line is gone');
  const grained = board([piece('free', 100, 50)], { sheets: [{ ...MAIN, hasGrain: true, grainOrientation: 'vertical' }] });
  assert.equal(may(grained, 'free'), false);
  assert.equal(may(board([piece('free', 100, 50)], { options: { grainDirection: true } }), 'free'), false);
  assert.deepEqual(placesFor(b, b.start, numberOf(b.start, 'fixed'), true), [], 'never placed turned');
  assert.equal(newPanelFor(b, b.start, numberOf(b.start, 'fixed'), true), null);
});

test('with materials apart, a piece stays on the panels of its material', () => {
  const sheets = [MAIN, { ...MAIN, id: 'o', material: 'chene', pricePerSheet: 900 }];
  const b = board([piece('a', 100, 50, 1, { material: 'mdf' }), piece('b', 60, 40, 1, { material: 'chene' })], { sheets, options: { considerMaterial: true } });
  const n = numberOf(b.start, 'b');
  const own = unit(b.start, n).sheetIndex;
  assert.deepEqual(placesFor(b, b.start, n, false).map((p) => p.sheetIndex), [own]);
  const c = board([piece('a', 100, 50, 2, { material: 'mdf' }), piece('b', 60, 40, 2, { material: 'chene' })], { sheets, options: { considerMaterial: true } });
  const state = placeOnNewPanel(c, c.start, numberOf(c.start, 'b'), false);
  assert.equal(state.plan.sheets[2].material, 'chene');
  assert.equal(state.plan.costBreakdown.materialCost, 500 + 900 + 900);
  checkFigures(state.plan, c.setup);
});

test('limited stock: the main panel while there is one, then the smallest row the piece fits', () => {
  const row = (id, width, height, quantity) => ({ ...MAIN, id, width, height, quantity, stockRow: true, pricePerSheet: undefined });
  const sheets = [{ ...MAIN, quantity: 2 }, row('big', 104, 278, 1), row('small', 60, 70, 1)];
  const pieces = [piece('a', 270, 200), piece('b', 50, 40), piece('c', 45, 35), piece('d', 40, 30)];
  const b = board(pieces, { sheets, options: { stockLimits: true } });
  let state = b.start;
  const opened = [];
  for (const id of ['b', 'c', 'd']) {
    const n = numberOf(state, id);
    const panel = newPanelFor(b, state, n, false);
    if (!panel) { opened.push(null); continue; }
    opened.push(panel.stockIndex);
    state = placeOnNewPanel(b, state, n, false);
    checkFigures(state.plan, b.setup);
  }
  const used = state.plan.sheets.map((s) => s.stockIndex);
  for (const [index, sheet] of sheets.entries()) assert.ok(used.filter((i) => i === index).length <= sheet.quantity, 'never more than in stock');
  assert.ok(opened.includes(0) || b.base.sheets.filter((s) => s.stockIndex === 0).length === 2, 'the main panel first');
  const rows = state.plan.sheets.filter((s) => s.stockRow);
  const lines = state.plan.costingInput.material.sheets;
  for (const s of rows) assert.equal(lines[s.index].pricing.value, Math.round((500 * s.width * s.height) / (208 * 278) * 100) / 100);
  // Everything is used: no panel left. One comes back when it is emptied.
  const only = board([piece('a', 270, 200), piece('b', 50, 40)], { sheets: [{ ...MAIN, quantity: 1 }, row('small', 60, 70, 1)], options: { stockLimits: true } });
  const nb = numberOf(only.start, 'b');
  assert.equal(newPanelFor(only, only.start, nb, false), null);
  const freed = setAside(only, only.start, nb);
  assert.equal(newPanelFor(only, freed, nb, false).stockIndex, 2 - 1);
});

test('one panel for the whole job: no new one', () => {
  const b = board([piece('a', 100, 50), piece('b', 60, 40)], { options: { singleSheetOnly: true } });
  assert.equal(newPanelFor(b, b.start, 1, false), null);
});

test('a new panel for a piece alone on the same panel would change nothing: not offered', () => {
  const b = board([piece('a', 270, 200), piece('b', 260, 200)]);
  assert.equal(newPanelFor(b, b.start, 1, false), null);
});

test('a new panel takes the piece the other way when it only fits so', () => {
  const b = board([piece('a', 270, 200), piece('b', 200, 270)]);
  const n = numberOf(b.start, 'b');
  const state = setAside(b, b.start, n);
  const waiting = state.aside[0];
  const wide = waiting.width > 208;
  assert.equal(newPanelFor(b, state, n, wide ? false : true).turned, wide);
});

test('a piece the calculation could not place waits too, without holding the plan', () => {
  const sheets = [{ ...MAIN, quantity: 1 }];
  const pieces = [piece('a', 200, 200), piece('b', 150, 150, 1, { edges: { top: true, color: 'white' } }), piece('c', 300, 300)];
  const b = board(pieces, { sheets, options: { stockLimits: true, edgeBandPricePerM: 10 } });
  assert.equal(b.base.unplacedPieces.length, 2);
  assert.equal(b.start.aside.length, 2);
  assert.equal(new Set([...b.base.placedPieces, ...b.start.aside].map((p) => p.pieceNumber)).size, 3);
  assert.equal(canFinish(b, b.start), true);
  // The big one out of the way, the other fits.
  const a = numberOf(b.start, 'a');
  const nb = numberOf(b.start, 'b');
  const swapped = board([...pieces, piece('d', 20, 20)], { sheets, options: { stockLimits: true, edgeBandPricePerM: 10 } });
  let state = setAside(swapped, swapped.start, numberOf(swapped.start, 'a'));
  state = placeAt(swapped, state, numberOf(state, 'b'), false, ...firstPlace(swapped, state, numberOf(state, 'b')));
  assert.equal(canFinish(swapped, state), false, 'the one taken out must come back');
  assert.deepEqual(state.plan.unplacedPieces.map((p) => p.id), ['c_0']);
  assert.equal(state.plan.costBreakdown.edgeCost, 15, 'its chant is counted once placed');
  assert.ok(a !== nb);
});

test('a plan priced at other times keeps its prices, whatever the prices are today', () => {
  const pieces = [piece('a', 100, 50, 2, { edges: { top: true, color: 'white' } }), piece('b', 60, 40)];
  const base = optimizeCutting2D(pieces, [MAIN], { kerfWidth: 3, edgeBandPricePerM: 5 });
  const today = { sheets: [{ ...MAIN, pricePerSheet: 800 }], options: { edgeBandPricePerM: 9 }, pieces };
  const b = openManualBoard(base, today);
  const n = numberOf(b.start, 'b');
  const moved = placeAt(b, b.start, n, false, ...firstPlace(b, b.start, n));
  assert.deepEqual(moved.plan.costBreakdown, base.costBreakdown);
  assert.equal(placeOnNewPanel(b, b.start, n, false).plan.costBreakdown.materialCost, 1000);
});

test('chants nobody had priced stay out of the price', () => {
  const pieces = [piece('a', 100, 50, 1, { edges: { top: true } }), piece('b', 60, 40)];
  const base = optimizeCutting2D(pieces, [MAIN], { kerfWidth: 3 });
  const b = openManualBoard(base, { sheets: [MAIN], options: { edgeBandPricePerM: 9 }, pieces });
  const n = numberOf(b.start, 'b');
  assert.equal(placeAt(b, b.start, n, false, ...firstPlace(b, b.start, n)).plan.costBreakdown.edgeCost, 0);
});

test('a piece placed by hand has its chants counted, whatever the untouched sides of the others say', () => {
  // The list gives every line its four sides, none ticked: that is not a chant without a price.
  const none = { top: false, bottom: false, left: false, right: false };
  const pieces = [piece('a', 200, 200, 1, { edges: none }), piece('b', 150, 150, 1, { edges: { ...none, top: true } }), piece('d', 20, 20, 1, { edges: none })];
  const b = board(pieces, { sheets: [{ ...MAIN, quantity: 1 }], options: { stockLimits: true, edgeBandPricePerM: 10 } });
  const nb = b.start.aside[0].pieceNumber;
  const room = setAside(b, b.start, numberOf(b.start, 'a'));
  assert.equal(placeAt(b, room, nb, false, ...firstPlace(b, room, nb)).plan.costBreakdown.edgeCost, 15);
});

test('moving a piece changes no other chant price: an unknown colour, a price of its own', () => {
  const unknown = [piece('a', 100, 50, 1, { edges: { top: true, color: 'teal' } }), piece('b', 60, 40)];
  const own = [piece('a', 100, 50, 1, { edges: { top: true, color: 'white', pricePerM: 2 } }), piece('c', 90, 45, 1, { edges: { top: true, color: 'white' } }), piece('b', 60, 40)];
  for (const pieces of [unknown, own]) {
    const b = board(pieces, { options: { edgeBandPricePerM: 10 } });
    assert.ok(b.base.costBreakdown.edgeCost > 0);
    const n = numberOf(b.start, 'b');
    assert.equal(placeAt(b, b.start, n, false, ...firstPlace(b, b.start, n)).plan.costBreakdown.edgeCost, b.base.costBreakdown.edgeCost);
  }
});

test('a piece laid along the grain never turns, even when an old list gives two lines one id', () => {
  const pieces = [piece('a', 100, 50), piece('a', 80, 30, 1, { grain: 'vertical' })];
  const b = board(pieces);
  const grained = b.start.plan.placedPieces.find((p) => p.originalIndex === 1).pieceNumber;
  assert.equal(mayTurnUnit(b, b.start, grained), false);
});

test('the margin is kept, and a missing blade is the one the server counts', () => {
  const sheets = [{ ...MAIN, margin: 1.5 }];
  const b = board([piece('a', 100, 50), piece('b', 60, 40)], { sheets });
  const n = numberOf(b.start, 'b');
  for (const { zones } of placesFor(b, b.start, n, false)) for (const z of zones) assert.ok(z.x >= 1.5 - 1e-6 && z.x + z.width <= 206.5 + 1e-6);
  checkFigures(placeOnNewPanel(b, b.start, n, false).plan, b.setup);
  const { kerf: _kerf, ...old } = MAIN;
  const pieces = [piece('a', 100, 50), piece('b', 60, 40)];
  const saved = openManualBoard(optimizeCutting2D(pieces, [MAIN], { kerfWidth: 3 }), { sheets: [old], options: {}, pieces });
  const state = placeAt(saved, saved.start, 2, false, ...firstPlace(saved, saved.start, 2));
  const [p, q] = state.plan.placedPieces;
  assert.ok(!tooClose(p, q, 0.3));
});

test('a saved plan keeps its mark, and only a true one', () => {
  const b = board([piece('a', 100, 50), piece('b', 60, 40)]);
  const n = numberOf(b.start, 'b');
  const { plan } = placeAt(b, b.start, n, false, ...firstPlace(b, b.start, n));
  const reopened = pickRestorableResult(JSON.parse(JSON.stringify(plan)));
  assert.equal(reopened.handEdited, true);
  assert.ok(openManualBoard(reopened, b.setup), 'and can be changed again');
  assert.equal('handEdited' in pickRestorableResult({ ...plan, handEdited: 'yes' }), false);
  assert.equal('handEdited' in pickRestorableResult(b.base), false);
});
