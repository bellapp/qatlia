const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Sens des pièces » (owner request, 2026-12-28): the long side of every free
// piece follows the direction chosen, up the panel or across it. A piece that
// does not fit that way, or that is already fixed (grain), keeps its own rule,
// and no piece is left out because of the direction.

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const SHEET = { id: 's0', height: 278, width: 208, kerf: 0.3, margin: 0, material: 'mdf', quantity: 1 };
const DIRECTIONS = ['vertical', 'horizontal'];
const EPS = 1e-9;

const piece = (id, height, width, quantity = 1, extra = {}) => ({ id, name: id, height, width, quantity, material: 'mdf', rotatable: true, ...extra });
const run = (pieces, options = {}, sheets = [SHEET]) => optimizeCutting2D(pieces, sheets, { kerfWidth: 3, ...options });
const fixture = (name) => require(`./fixtures/benchmarks/${name}.json`).pieces;

function assertSound(result, requested) {
  for (const sheet of result.sheets) {
    sheet.pieces.forEach((a, i) => {
      assert.ok(a.x >= -EPS && a.y >= -EPS && a.x + a.width <= sheet.width + EPS && a.y + a.height <= sheet.height + EPS, `${a.pieceId} is on its panel`);
      for (const b of sheet.pieces.slice(i + 1)) {
        const apart = a.x + a.width <= b.x + EPS || b.x + b.width <= a.x + EPS || a.y + a.height <= b.y + EPS || b.y + b.height <= a.y + EPS;
        assert.ok(apart, `${a.pieceId} and ${b.pieceId} do not overlap`);
      }
    });
  }
  assert.equal(result.placedPieces.length + result.unplacedPieces.length, requested.reduce((sum, p) => sum + p.quantity, 0), 'no piece is lost');
}

for (const name of ['standard-16', 'standard-135']) {
  test(`${name}: every free piece has its long side in the direction chosen`, () => {
    const upright = run(fixture(name), { pieceDirection: 'vertical' });
    assert.equal(upright.unplacedPieces.length, 0);
    for (const p of upright.placedPieces) assert.ok(p.height >= p.width - EPS, `${p.pieceId} stands`);

    const lying = run(fixture(name), { pieceDirection: 'horizontal' });
    assert.equal(lying.unplacedPieces.length, 0);
    for (const p of lying.placedPieces) {
      if (Math.max(p.width, p.height) <= SHEET.width) assert.ok(p.width >= p.height - EPS, `${p.pieceId} lies`);
    }
  });
}

test('a piece too long for the direction keeps the right to turn, and is placed', () => {
  const result = run([piece('long', 244, 44), piece('short', 100, 40)], { pieceDirection: 'horizontal' });
  const byId = Object.fromEntries(result.placedPieces.map((p) => [p.pieceId.split('_')[0], p]));
  assert.equal(byId.long.height, 244);
  assert.equal(byId.short.width, 100);
  assert.equal(result.unplacedPieces.length, 0);
});

test('a piece the direction turned says so, and keeps its typed measures and its edges', () => {
  const [placed] = run([piece('a', 40, 100, 1, { edges: { top: true } })], { pieceDirection: 'vertical' }).placedPieces;
  assert.deepEqual([placed.height, placed.width], [100, 40]);
  assert.deepEqual([placed.originalHeight, placed.originalWidth], [40, 100]);
  assert.equal(placed.rotated, true);
  assert.deepEqual(placed.edges, { top: true });
  const [kept] = run([piece('b', 100, 40)], { pieceDirection: 'vertical' }).placedPieces;
  assert.equal(kept.rotated, false);
});

test('a piece already fixed is laid as without the direction', () => {
  const list = [piece('a', 120, 60, 4), piece('b', 50, 90, 3)];
  const cases = {
    grain: [list.map((p) => ({ ...p, grain: 'vertical' })), {}, [SHEET]],
    locked: [list.map((p) => ({ ...p, rotatable: false })), {}, [SHEET]],
    everyPiece: [list, { grainDirection: true }, [SHEET]],
    grainedPanel: [list, {}, [{ ...SHEET, hasGrain: true, grainOrientation: 'horizontal' }]],
    handlePanel: [list, {}, [{ ...SHEET, hasHandleProfile: true }]],
  };
  for (const [name, [pieces, options, sheets]] of Object.entries(cases)) {
    const before = run(pieces, options, sheets);
    for (const pieceDirection of DIRECTIONS) {
      assert.deepEqual(run(pieces, { ...options, pieceDirection }, sheets), before, `${name}, ${pieceDirection}`);
    }
  }
});

test('an unknown direction is no direction', () => {
  const list = fixture('standard-16');
  assert.deepEqual(run(list, { pieceDirection: 'diagonal' }), run(list));
});

test('limited stock: a piece the direction keeps off the last offcut is turned onto it', () => {
  const stock = [SHEET, { ...SHEET, id: 'row', height: 60, width: 200, quantity: 1, stockRow: true }];
  const list = [piece('full', 278, 208), piece('part', 150, 50)];
  const result = run(list, { stockLimits: true, pieceDirection: 'vertical' }, stock);
  assert.equal(result.unplacedPieces.length, 0);
  assert.equal(result.placedPieces.find((p) => p.pieceId.startsWith('part')).width, 150);
});

test('a big list is searched again fewer times, to stay within the time of a run', () => {
  const { directionRetries } = loadTsModule('src/lib/cutting/binpacking.ts');
  assert.deepEqual([1, 200, 201, 400, 401, 2000].map(directionRetries), [2, 2, 1, 1, 0, 0]);
});

test('one sheet only: no more pieces left out than in the optimised plan, with their typed measures', () => {
  const list = [piece('a', 90, 130, 3), piece('b', 40, 100, 9), piece('c', 70, 60, 6)];
  const optimised = run(list, { singleSheetOnly: true });
  assert.ok(optimised.unplacedPieces.length > 0, 'the list is too long for one panel');
  const typed = { a: [90, 130], b: [40, 100], c: [70, 60] };
  for (const pieceDirection of DIRECTIONS) {
    const result = run(list, { singleSheetOnly: true, pieceDirection });
    assertSound(result, list);
    assert.ok(result.unplacedPieces.length <= optimised.unplacedPieces.length, pieceDirection);
    for (const left of result.unplacedPieces) assert.deepEqual([left.height, left.width], typed[left.id.split('_')[0]]);
  }
});

test('random lists: sound plans, never more pieces left out than in the optimised plan', () => {
  let seed = 20261228;
  const next = (max) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % max;
  };
  for (let i = 0; i < 60; i += 1) {
    const list = Array.from({ length: 2 + next(6) }, (_, n) => piece(`p${n}`, 10 + next(260), 10 + next(190), 1 + next(4)));
    const options = i % 3 === 0 ? { singleSheetOnly: true } : {};
    const optimised = run(list, options);
    for (const pieceDirection of DIRECTIONS) {
      const result = run(list, { ...options, pieceDirection });
      assertSound(result, list);
      assert.ok(result.unplacedPieces.length <= optimised.unplacedPieces.length, `list ${i}, ${pieceDirection}`);
    }
  }
});
