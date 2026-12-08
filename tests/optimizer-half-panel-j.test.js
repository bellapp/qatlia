const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { CASES } = require('./fixtures/optimizer-j-unticked-cases');
const SNAPSHOT = require('./fixtures/optimizer-j-unticked-before.json');

// Half panel on a J (handle) panel: the last sheet of the J plan is laid again
// on half the panel with the J layout. A horizontal half keeps both profiles,
// a vertical one the left profile only. What does not fit is unplaced
// `half_panel`, with the measures the artisan typed.
//
// A handle piece is typed `height x width`: its height across the panel, its
// width along the profile.

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const OPTIONS = { considerMaterial: false, grainDirection: false };
const J = { id: 'j', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true, handleProfileWidth: 3 };
const J_LYING = { ...J, height: 208, width: 278 };

function run(pieces, sheet, half, extra = {}) {
  return optimizeCutting2D(pieces, [sheet], { ...OPTIONS, ...extra, ...(half ? { halfLastPanel: half } : {}) });
}

// Four per sheet (two bands of two), 100 across and 139 along the profile.
const doors = (quantity) => ({ id: 'door', name: 'Porte', height: 100, width: 139, quantity, material: 'mdf' });

function overlap(a, b, epsilon = 1e-9) {
  return a.x < b.x + b.width - epsilon && a.x + a.width > b.x + epsilon
    && a.y < b.y + b.height - epsilon && a.y + a.height > b.y + epsilon;
}

function assertSound(result, label) {
  for (const sheet of result.sheets) {
    for (const piece of sheet.pieces) {
      assert.ok(piece.x >= -1e-9 && piece.y >= -1e-9, `${label}: ${piece.pieceId} starts outside sheet ${sheet.index}`);
      assert.ok(piece.x + piece.width <= sheet.width + 1e-9, `${label}: ${piece.pieceId} runs past the width of sheet ${sheet.index}`);
      assert.ok(piece.y + piece.height <= sheet.height + 1e-9, `${label}: ${piece.pieceId} runs past the height of sheet ${sheet.index}`);
      assert.equal(piece.sheetIndex, sheet.index, `${label}: ${piece.pieceId} carries its sheet`);
    }
    for (let i = 0; i < sheet.pieces.length; i += 1) {
      for (let k = i + 1; k < sheet.pieces.length; k += 1) {
        assert.equal(overlap(sheet.pieces[i], sheet.pieces[k]), false, `${label}: overlap on sheet ${sheet.index}`);
      }
    }
  }
}

function ids(result) {
  return [...result.placedPieces.map((p) => p.pieceId), ...result.unplacedPieces.map((p) => p.id)].sort();
}

test('horizontal: the 4th sheet is a 139 x 208 half with both profiles, the 3 first are the unticked plan\'s', () => {
  const pieces = [doors(14)];
  const base = run(pieces, J);
  const result = run(pieces, J, 'horizontal');
  assert.equal(base.sheetsUsed, 4);
  assert.equal(result.sheetsUsed, 4);
  const last = result.sheets[3];
  assert.equal(last.height, 139);
  assert.equal(last.width, 208);
  assert.equal(last.half, 'horizontal');
  assert.deepEqual(result.halfPanel, { sheetIndex: 3, width: 208, height: 139, cut: 'horizontal' });
  assert.equal(last.pieces.length, 2);
  assert.ok(last.pieces.every((p) => p.handleSide === 'left' || p.handleSide === 'right'));
  assert.deepEqual(result.sheets.slice(0, 3), base.sheets.slice(0, 3));
  assert.equal(result.unplacedPieces.length, 0);
  assert.equal(result.handleProfileWidth, 3);
  assert.deepEqual(last.pieces.map((p) => p.pieceNumber), [13, 14]);
  assertSound(result, 'horizontal');
});

test('J typed lying down: horizontal gives 104 x 278 with both sides, vertical 208 x 139 left only', () => {
  const pieces = [{ id: 'door', height: 60, width: 50, quantity: 3, material: 'mdf' }];
  const horizontal = run(pieces, J_LYING, 'horizontal');
  assert.deepEqual(horizontal.halfPanel, { sheetIndex: 0, width: 278, height: 104, cut: 'horizontal' });
  assert.equal(horizontal.unplacedPieces.length, 0);
  assert.deepEqual([...new Set(horizontal.sheets[0].pieces.map((p) => p.handleSide))].sort(), ['left', 'right']);
  const vertical = run(pieces, J_LYING, 'vertical');
  assert.deepEqual(vertical.halfPanel, { sheetIndex: 0, width: 139, height: 208, cut: 'vertical' });
  assert.equal(vertical.unplacedPieces.length, 0);
  assert.ok(vertical.sheets[0].pieces.every((p) => p.handleSide === 'left' && p.x === 0));
  assertSound(horizontal, 'lying horizontal');
  assertSound(vertical, 'lying vertical');
});

test('vertical: a 278 x 104 half, every handle piece against the left profile, the rest half_panel', () => {
  const pieces = [doors(15)];
  const result = run(pieces, J, 'vertical');
  assert.equal(result.sheetsUsed, 4);
  assert.deepEqual(result.halfPanel, { sheetIndex: 3, width: 104, height: 278, cut: 'vertical' });
  const last = result.sheets[3];
  assert.equal(last.pieces.length, 2);
  assert.ok(last.pieces.every((p) => p.handleSide === 'left' && p.x === 0));
  assert.ok(!result.placedPieces.some((p) => p.sheetIndex === 3 && p.handleSide === 'right'));
  assert.equal(result.unplacedPieces.length, 1);
  assert.equal(result.unplacedPieces[0].unplacedReasonCode, 'half_panel');
  assert.equal(result.unplacedPieces[0].height, 100);
  assert.equal(result.unplacedPieces[0].width, 139);
  assert.equal(result.placedPieces.length + result.unplacedPieces.length, 15);
  assertSound(result, 'vertical');
});

test('a handle piece too wide for a vertical half is half_panel, not handle_both_sides', () => {
  const pieces = [
    { id: 'wide', height: 105, width: 50, quantity: 1, material: 'mdf' },
    { id: 'small', height: 40, width: 50, quantity: 1, material: 'mdf' },
  ];
  assert.equal(run(pieces, J).unplacedPieces.length, 0);
  const result = run(pieces, J, 'vertical');
  assert.equal(result.halfPanel.sheetIndex, 0);
  assert.equal(result.unplacedPieces.length, 1);
  const [wide] = result.unplacedPieces;
  assert.equal(wide.id, 'wide_0');
  assert.equal(wide.unplacedReasonCode, 'half_panel');
  assert.equal(wide.height, 105);
  assert.equal(wide.width, 50);
});

test('half too short: a 200-long handle piece is half_panel with its typed measures, the half stays', () => {
  const pieces = [
    doors(12),
    { id: 'long', height: 50, width: 200, quantity: 1, material: 'mdf' },
    { id: 'small', height: 40, width: 60, quantity: 1, material: 'mdf' },
  ];
  const base = run(pieces, J);
  assert.equal(base.sheetsUsed, 4);
  const result = run(pieces, J, 'horizontal');
  assert.equal(result.sheetsUsed, 4);
  assert.equal(result.halfPanel.sheetIndex, 3);
  assert.deepEqual(result.sheets[3].pieces.map((p) => p.pieceId), ['small_0']);
  assert.equal(result.unplacedPieces.length, 1);
  const [long] = result.unplacedPieces;
  assert.equal(long.id, 'long_0');
  assert.equal(long.unplacedReasonCode, 'half_panel');
  assert.match(long.unplacedReason, /demi-panneau/);
  assert.equal(long.height, 50);
  assert.equal(long.width, 200);
});

test('nothing fits the half: N - 1 sheets, no halfPanel, the piece half_panel', () => {
  const pieces = [doors(12), { id: 'long', height: 50, width: 200, quantity: 1, material: 'mdf' }];
  const base = run(pieces, J);
  assert.equal(base.sheetsUsed, 4);
  const result = run(pieces, J, 'horizontal');
  assert.equal(result.sheetsUsed, 3);
  assert.equal(result.halfPanel, undefined);
  assert.deepEqual(result.sheets, base.sheets.slice(0, 3));
  assert.equal(result.unplacedPieces.length, 1);
  assert.equal(result.unplacedPieces[0].unplacedReasonCode, 'half_panel');
  assert.equal(result.totalAreaAvailable, 3 * 278 * 208);
});

test('last sheet without profiles: its no-handle pieces are laid on the half, none lost', () => {
  const pieces = [doors(4), { id: 'shelf', height: 60, width: 100, quantity: 6, material: 'mdf', noHandle: true }];
  const base = run(pieces, J);
  assert.equal(base.sheetsUsed, 2);
  assert.ok(base.sheets[1].pieces.every((p) => !p.handleSide));
  for (const cut of ['horizontal', 'vertical']) {
    const result = run(pieces, J, cut);
    assert.equal(result.sheetsUsed, 2, cut);
    assert.equal(result.sheets[1].half, cut);
    assert.deepEqual(result.sheets[0], base.sheets[0], cut);
    assert.ok(result.sheets[1].pieces.length > 0, cut);
    assert.equal(result.placedPieces.length + result.unplacedPieces.length, 10, cut);
    assert.deepEqual(ids(result), ids(base), cut);
    assert.ok(result.unplacedPieces.every((p) => p.unplacedReasonCode === 'half_panel'), cut);
    // Clear of the profiles the half keeps.
    const right = cut === 'vertical' ? Infinity : result.sheets[1].width - 3;
    assert.ok(result.sheets[1].pieces.every((p) => p.x >= 3 && p.x + p.width <= right + 1e-9), cut);
    assertSound(result, `no profile ${cut}`);
  }
});

test('materials kept apart: a piece of another material stays no_matching_stock', () => {
  const pieces = [doors(5), { id: 'glass', height: 30, width: 40, quantity: 1, material: 'verre' }];
  const result = run(pieces, J, 'horizontal', { considerMaterial: true });
  assert.equal(result.halfPanel.sheetIndex, 1);
  const glass = result.unplacedPieces.find((p) => p.id === 'glass_0');
  assert.equal(glass.unplacedReasonCode, 'no_matching_stock');
  assert.equal(result.unplacedPieces.length, 1);
});

test('price: artisan price 450 on the J panel, the half line is 225', () => {
  const result = run([doors(6)], { ...J, pricePerSheet: 450 }, 'horizontal');
  const lines = result.costingInput.material.sheets;
  assert.deepEqual(lines.map((l) => l.pricing.value), [450, 225]);
  assert.deepEqual(lines.map((l) => l.half), [undefined, true]);
});

test('unticked J cases: unchanged; ticked, their N - 1 first sheets are the unticked ones', () => {
  CASES.forEach((c, n) => {
    const before = SNAPSHOT.cases[n].result;
    assert.deepEqual(JSON.parse(JSON.stringify(optimizeCutting2D(c.pieces, [c.sheet], c.options))), before, c.name);
    for (const cut of ['horizontal', 'vertical']) {
      const result = JSON.parse(JSON.stringify(optimizeCutting2D(c.pieces, [c.sheet], { ...c.options, halfLastPanel: cut })));
      const kept = before.sheets.length - 1;
      assert.ok(result.sheets.length <= before.sheets.length, `${c.name} ${cut}`);
      assert.deepEqual(result.sheets.slice(0, kept), before.sheets.slice(0, kept), `${c.name} ${cut}`);
      assert.deepEqual(ids(result), ids(before), `${c.name} ${cut}`);
    }
  });
});

// Fixed seed: the same 60 jobs on every run.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('60 random J jobs: no more sheets, N - 1 first unchanged, nothing lost, sound, no right profile on a vertical half', () => {
  const random = mulberry32(20261207);
  const int = (min, max) => min + Math.floor(random() * (max - min + 1));
  const pick = (list) => list[Math.floor(random() * list.length)];
  const seen = { halves: 0, vertical: 0, halfLeft: 0, noHandleOnHalf: 0, dropped: 0 };
  for (let n = 0; n < 60; n += 1) {
    const lying = random() < 0.5;
    const sheet = { ...(lying ? J_LYING : J), kerf: pick([0, 0.3]), margin: pick([0, 1]) };
    const pieces = [];
    const handleRows = int(1, 4);
    for (let r = 0; r < handleRows; r += 1) {
      pieces.push({ id: `h${r}`, height: int(20, 90), width: int(30, 150), quantity: int(1, 6), material: 'mdf' });
    }
    if (random() < 0.5) {
      const rows = int(1, 3);
      for (let r = 0; r < rows; r += 1) {
        pieces.push({ id: `n${r}`, height: int(20, 90), width: int(20, 120), quantity: int(1, 4), material: 'mdf', noHandle: true });
      }
    }
    const cut = pick(['horizontal', 'vertical']);
    const label = `job ${n} (${lying ? 'lying' : 'standing'}, kerf ${sheet.kerf}, margin ${sheet.margin}, ${cut})`;
    const base = run(pieces, sheet);
    const result = run(pieces, sheet, cut);
    assert.ok(result.sheetsUsed <= base.sheetsUsed, label);
    const kept = base.sheets.length - 1;
    assert.deepEqual(result.sheets.slice(0, kept), base.sheets.slice(0, kept), label);
    assert.deepEqual(ids(result), ids(base), label);
    assertSound(result, label);
    if (result.halfPanel) {
      assert.equal(result.halfPanel.sheetIndex, result.sheets.length - 1, label);
      if (cut === 'vertical') {
        assert.ok(result.sheets[result.sheets.length - 1].pieces.every((p) => p.handleSide !== 'right'), label);
      }
    }
    // Only the pieces of the last sheet are left by the half, as half_panel.
    const halfLeft = result.unplacedPieces.filter((p) => p.unplacedReasonCode === 'half_panel');
    assert.equal(result.unplacedPieces.length - halfLeft.length, base.unplacedPieces.length, label);
    const lastIds = new Set(base.sheets[base.sheets.length - 1].pieces.map((p) => p.pieceId));
    assert.ok(halfLeft.every((p) => lastIds.has(p.id)), label);
    if (result.halfPanel) seen.halves += 1;
    if (!result.halfPanel) seen.dropped += 1;
    if (halfLeft.length > 0) seen.halfLeft += 1;
    if (result.halfPanel && cut === 'vertical') seen.vertical += 1;
    if (result.halfPanel && result.sheets[result.sheets.length - 1].pieces.some((p) => !p.handleSide)) seen.noHandleOnHalf += 1;
  }
  // The battery reaches every branch.
  assert.ok(seen.halves >= 20 && seen.vertical >= 5 && seen.halfLeft >= 5 && seen.noHandleOnHalf >= 3 && seen.dropped >= 1, JSON.stringify(seen));
});
