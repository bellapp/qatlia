const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Panneau à poignée intégrée (J): both long sides of the stock panel (x = 0 and
// x = width) carry a moulded handle, so every piece must touch one of them with
// its first measure (height) running along the edge. The layout is two bands
// (one against each handle) side by side on a sheet.

const { layoutHandleSheets, handleSideEdges, isHandlePlanSheet } = loadTsModule('src/lib/cutting/handle-panel.ts');

const W = 207;
const H = 280;
const SHEET = { width: W, height: H, kerf: 0, margin: 0 };

function items(count, h, w, prefix) {
  return Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, height: h, width: w }));
}

function allPlacements(layout) {
  return layout.sheets.flatMap((s) => s.placements);
}

function overlaps(a, b) {
  const eps = 1e-6;
  return a.x < b.x + b.width - eps && b.x < a.x + a.width - eps && a.y < b.y + b.height - eps && b.y < a.y + a.height - eps;
}

test('every piece touches a profiled edge, unturned', () => {
  const input = [...items(4, 70, 45, 'a'), ...items(2, 60, 50, 'b')];
  const layout = layoutHandleSheets(input, SHEET, Infinity);
  const placements = allPlacements(layout);
  assert.equal(placements.length, 6);
  assert.deepEqual(layout.unplaced, []);
  for (const p of placements) {
    const source = input.find((i) => i.id === p.id);
    assert.equal(p.width, source.width);
    assert.equal(p.height, source.height);
    if (p.side === 'left') assert.equal(p.x, 0);
    else {
      assert.equal(p.side, 'right');
      assert.equal(p.x + p.width, W);
    }
  }
});

test('ten same-width drawers fill one band then the next, no overlap, within height', () => {
  const layout = layoutHandleSheets(items(10, 60, 45, 'd'), SHEET, Infinity);
  const placements = allPlacements(layout);
  assert.equal(placements.length, 10);
  assert.deepEqual(layout.unplaced, []);
  // 4 × 60 = 240 <= 280, 5 × 60 = 300 > 280: bands of 4, 4, 2.
  const bands = new Map();
  layout.sheets.forEach((sheet, si) => {
    for (const p of sheet.placements) {
      const key = `${si}:${p.side}`;
      bands.set(key, (bands.get(key) || 0) + 1);
    }
  });
  assert.deepEqual([...bands.values()].sort((a, b) => b - a), [4, 4, 2]);
  for (const sheet of layout.sheets) {
    for (let i = 0; i < sheet.placements.length; i++) {
      assert.ok(sheet.placements[i].y + sheet.placements[i].height <= H);
      for (let j = i + 1; j < sheet.placements.length; j++) {
        assert.equal(overlaps(sheet.placements[i], sheet.placements[j]), false);
      }
    }
  }
});

test('two bands share a sheet only when wL + kerf + wR fits', () => {
  const two = [{ id: 'p', height: 200, width: 103.5 }, { id: 'q', height: 200, width: 103.5 }];
  const withKerf = layoutHandleSheets(two, { ...SHEET, kerf: 0.4 }, Infinity);
  assert.equal(withKerf.sheets.length, 2);
  const noKerf = layoutHandleSheets(two, SHEET, Infinity);
  assert.equal(noKerf.sheets.length, 1);
  assert.equal(noKerf.sheets[0].placements.length, 2);
});

test('margin trims top and bottom only', () => {
  const layout = layoutHandleSheets(items(4, 100, 45, 'm'), { ...SHEET, margin: 1 }, Infinity);
  const placements = allPlacements(layout);
  assert.equal(placements.length, 4);
  const left = placements.filter((p) => p.side === 'left');
  assert.ok(left.length > 0);
  for (const p of left) assert.equal(p.x, 0);
  assert.equal(Math.min(...placements.map((p) => p.y)), 1);
  for (const p of placements) assert.ok(p.y + p.height <= 279);
});

test('a piece as wide as the panel is refused as touching both handles', () => {
  const layout = layoutHandleSheets(
    [{ id: 'wide', height: 50, width: 207 }, { id: 'tall', height: 300, width: 40 }, { id: 'ok', height: 50, width: 40 }],
    SHEET,
    Infinity,
  );
  assert.equal(allPlacements(layout).length, 1);
  assert.deepEqual(layout.unplaced.find((u) => u.id === 'wide'), { id: 'wide', reason: 'handle_both_sides' });
  assert.deepEqual(layout.unplaced.find((u) => u.id === 'tall'), { id: 'tall', reason: 'oversize' });
});

test('a piece with no size, or a size that is not a number, is left out with no_room', () => {
  const layout = layoutHandleSheets(
    [
      { id: 'zero', height: 0, width: 40 },
      { id: 'flat', height: 50, width: 0 },
      { id: 'neg', height: 50, width: -1 },
      { id: 'nanH', height: NaN, width: 40 },
      { id: 'nanW', height: 50, width: NaN },
      { id: 'inf', height: Infinity, width: 40 },
      { id: 'ok', height: 50, width: 40 },
      { id: 'ok2', height: 50, width: 40 },
    ],
    { ...SHEET, kerf: 0.4 },
    Infinity,
  );
  const placements = allPlacements(layout);
  assert.deepEqual(placements.map((p) => p.id).sort(), ['ok', 'ok2']);
  assert.deepEqual(
    layout.unplaced.map((u) => [u.id, u.reason]).sort(),
    [['flat', 'no_room'], ['inf', 'no_room'], ['nanH', 'no_room'], ['nanW', 'no_room'], ['neg', 'no_room'], ['zero', 'no_room']],
  );
  for (const p of placements) assert.ok(p.y + p.height <= H);
});

test('maxSheets 1 leaves the rest with no_room', () => {
  const layout = layoutHandleSheets(items(12, 100, 100, 'r'), SHEET, 1);
  assert.equal(layout.sheets.length, 1);
  assert.equal(layout.sheets[0].placements.length, 4);
  assert.equal(layout.unplaced.length, 8);
  assert.ok(layout.unplaced.every((u) => u.reason === 'no_room'));
});

test('a narrower piece goes into a wider band before a new band opens', () => {
  const layout = layoutHandleSheets(
    [{ id: 'wide', height: 100, width: 60 }, { id: 'narrow', height: 100, width: 50 }],
    SHEET,
    Infinity,
  );
  assert.equal(layout.sheets.length, 1);
  const placements = layout.sheets[0].placements;
  assert.equal(placements.length, 2);
  // One band only: both on the same side.
  assert.equal(new Set(placements.map((p) => p.side)).size, 1);
  assert.ok(layout.sheets[0].cuts.some((c) => c.axis === 'vertical' && c.lengthCm === 100));
});

const CUT_INPUT = [
  { id: 'a1', height: 100, width: 60 },
  { id: 'a2', height: 100, width: 60 },
  { id: 'b1', height: 100, width: 80 },
  { id: 'b2', height: 100, width: 80 },
];

test('cuts: one rip per band, crosscuts inside, cut length sums are positive', () => {
  const layout = layoutHandleSheets(CUT_INPUT, SHEET, Infinity);
  assert.equal(layout.sheets.length, 1);
  const sheet = layout.sheets[0];
  // Widest band on the left, the 60 band on the right.
  for (const p of sheet.placements) {
    if (p.width === 80) assert.equal(p.side, 'left');
    else assert.equal(p.side, 'right');
  }
  assert.equal(sheet.cuts.filter((c) => c.axis === 'vertical' && c.lengthCm === 280).length, 2);
  // One crosscut after each piece: band length remains below every one.
  const horizontals = sheet.cuts.filter((c) => c.axis === 'horizontal').map((c) => c.lengthCm);
  assert.deepEqual(horizontals.sort((a, b) => a - b), [60, 60, 80, 80]);
  for (const c of sheet.cuts) assert.ok(c.lengthCm > 0);
  assert.equal(sheet.usedArea, 2 * 100 * 60 + 2 * 100 * 80);
});

test('the middle strip is a free rect', () => {
  const layout = layoutHandleSheets(CUT_INPUT, SHEET, Infinity);
  const strip = layout.sheets[0].freeRects.find((r) => r.x === 80);
  assert.deepEqual(strip, { x: 80, y: 0, width: 67, height: 280 });
});

test('layout is deterministic for the same input', () => {
  const input = [...items(5, 60, 45, 'x'), ...items(3, 90, 70, 'y')];
  const first = layoutHandleSheets(input, SHEET, Infinity);
  const second = layoutHandleSheets([...input].reverse(), SHEET, Infinity);
  assert.deepEqual(second, first);
});

// The handle is on a width side (owner, 2026-12-03): the piece lies turned, its
// bottom against the left profile, its top against the right one.
test('handleSideEdges keeps one free width side whatever the band, the height sides as read', () => {
  assert.deepEqual(handleSideEdges({ top: true }, 'left'), { top: true, bottom: false });
  assert.deepEqual(handleSideEdges({ top: true }, 'right'), { top: false, bottom: true });
  assert.deepEqual(handleSideEdges({ left: true, right: true, top: true }, 'left'), { left: true, right: true, top: true, bottom: false });
  assert.deepEqual(handleSideEdges({ left: true }, 'right'), { left: true, top: false, bottom: false });
  assert.equal(handleSideEdges(undefined, 'left'), undefined);
  assert.deepEqual(
    handleSideEdges({ right: true, bottom: true, color: '#fff', pricePerM: 8 }, 'right'),
    { right: true, top: false, bottom: true, color: '#fff', pricePerM: 8 },
  );
});

// A plan sheet is a handle sheet when the plan laid a piece on it against a
// handle, whatever the panel card says now (it may have been ticked or
// unticked after the plan was computed).
test('isHandlePlanSheet reads the computed plan, sheet by sheet', () => {
  const plain = { placedPieces: [{ sheetIndex: 0 }, { sheetIndex: 0, handleSide: undefined }] };
  assert.equal(isHandlePlanSheet(plain, 0), false);
  assert.equal(isHandlePlanSheet({ placedPieces: [] }, 0), false);
  const handle = { placedPieces: [{ sheetIndex: 0 }, { sheetIndex: 1, handleSide: 'right' }] };
  assert.equal(isHandlePlanSheet(handle, 1), true);
  assert.equal(isHandlePlanSheet(handle, 0), false);
  assert.equal(isHandlePlanSheet(handle, 2), false);
});
