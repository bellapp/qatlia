const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { seededLists, HEAVY_LIST, tooClose, inside } = require('./helpers/seeded-lists');

// The saw cuts of a panel whose pieces were moved by hand: found again from the
// pieces alone, counted like the engine counts its own, with as much care.

const { isCuttable, sawLayout } = loadTsModule('src/lib/cutting/saw-cuts.ts');
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const PANEL = { x: 0, y: 0, width: 208, height: 278 };
const rect = (x, y, width, height) => ({ x, y, width, height });
const areaOf = (r) => r.width * r.height;
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.01, `${message ?? ''} ${actual} ≠ ${expected}`);

test('one piece in a corner: two cuts, and nothing of the panel is lost', () => {
  const layout = sawLayout([rect(0, 0, 100, 50)], PANEL, 0.3, null);
  assert.equal(layout.cuts.length, 2);
  // Across the panel under the piece (208), then the piece off its strip (50).
  near(layout.lengthCm, 258);
  near(layout.lengthCm, layout.cuts.reduce((sum, cut) => sum + cut.lengthCm, 0));
  const sawdust = layout.lengthCm * 0.3;
  near(layout.offcuts.reduce((sum, o) => sum + areaOf(o), 0) + 100 * 50 + sawdust, areaOf(PANEL));
  near(layout.largestOffcut, 208 * (278 - 50 - 0.3));
});

test('the other corners cost the same', () => {
  const corners = [rect(108, 0, 100, 50), rect(0, 228, 100, 50), rect(108, 228, 100, 50)];
  for (const piece of corners) near(sawLayout([piece], PANEL, 0.3, null).lengthCm, 258);
});

test('pieces turning around a hole cannot be sawn edge to edge', () => {
  const wheel = [rect(0, 0, 60, 30), rect(60.3, 0, 30, 60), rect(30.3, 60.3, 60, 30), rect(0, 30.3, 30, 60), rect(30.3, 30.3, 29.7, 29.7)];
  assert.equal(isCuttable(wheel, 0.3), false);
  assert.equal(sawLayout(wheel, PANEL, 0.3, null), null);
  assert.equal(isCuttable(wheel.slice(1), 0.3), true, 'one arm less');
});

test('two pieces need the width of the blade between them', () => {
  assert.equal(isCuttable([rect(0, 0, 50, 50), rect(50.2, 0, 50, 50)], 0.3), false);
  assert.equal(isCuttable([rect(0, 0, 50, 50), rect(50.3, 0, 50, 50)], 0.3), true);
  assert.equal(isCuttable([rect(0, 0, 50, 50), rect(50, 0, 50, 50)], 0), true);
  assert.equal(isCuttable([], 0.3), true);
});

test('an edge narrower than the blade is neither a cut nor an offcut, as in the engine', () => {
  const layout = sawLayout([rect(0, 0, 207.8, 278)], PANEL, 0.3, null);
  assert.deepEqual(layout.cuts, []);
  assert.deepEqual(layout.offcuts, []);
});

test('the shortest sawing, unless the panel had a larger offcut that can be kept', () => {
  // Across first: 208 + 150 cm, and 208 × 127,7 is left. Along first: 6 % more, and 107,7 × 278 is left.
  const pieces = [rect(0, 0, 100, 150)];
  const [short, long] = [208 * 127.7, 107.7 * 278];
  const layout = (keep) => sawLayout(pieces, PANEL, 0.3, keep);
  near(layout(null).lengthCm, 358);
  near(layout(null).largestOffcut, short);
  near(layout(short).lengthCm, 358, 'nothing larger to keep');
  near(layout(long).lengthCm, 378);
  near(layout(long).largestOffcut, long);
  near(layout(40000).largestOffcut, long, 'out of reach: the largest one a little more sawing gives');
});

const planOf = (pieces, { kerf, margin, pieceDirection }) => optimizeCutting2D(
  pieces, [{ id: 's', width: 208, height: 278, kerf, margin, material: 'mdf', quantity: 1 }], { kerfWidth: kerf * 10, pieceDirection },
);

function checkAgainstEngine(pieces, settings) {
  const { kerf, margin } = settings;
  const area = { x: margin, y: margin, width: 208 - margin * 2, height: 278 - margin * 2 };
  for (const sheet of planOf(pieces, settings).sheets) {
    const engineLength = sheet.cuts.reduce((sum, cut) => sum + cut.lengthCm, 0);
    const engineLargest = Math.max(0, ...sheet.offcuts.map(areaOf));
    const layout = sawLayout(sheet.pieces, area, kerf, engineLargest);
    const where = `${JSON.stringify(settings)} panel ${sheet.index}`;
    assert.ok(layout, `${where}: no cuts found`);
    assert.ok(layout.lengthCm <= engineLength * 1.03 + 0.01, `${where}: ${layout.lengthCm} cm for ${engineLength}`);
    assert.ok(layout.largestOffcut >= engineLargest * 0.95 - 0.01, `${where}: offcut ${layout.largestOffcut} for ${engineLargest}`);
    layout.offcuts.forEach((offcut, i) => {
      assert.ok(inside(offcut, area), `${where}: offcut outside`);
      assert.ok(!sheet.pieces.some((piece) => tooClose(offcut, piece, 0)), `${where}: an offcut covers a piece`);
      assert.ok(!layout.offcuts.slice(i + 1).some((other) => tooClose(offcut, other, 0)), `${where}: two offcuts overlap`);
    });
  }
}

for (const kerf of [0.3, 0]) {
  for (const margin of [0, 1]) {
    test(`automatic plans sawn again: as few metres and as large an offcut (blade ${kerf}, margin ${margin})`, () => {
      for (const pieceDirection of [undefined, 'vertical', 'horizontal']) {
        for (const pieces of seededLists(12, 7 + kerf * 10 + margin)) checkAgainstEngine(pieces, { kerf, margin, pieceDirection });
      }
    });
  }
}

test('150 small pieces on a panel keep the same care', () => {
  for (const kerf of [0.3, 0]) {
    for (const pieceDirection of [undefined, 'vertical', 'horizontal']) checkAgainstEngine(HEAVY_LIST, { kerf, margin: 0, pieceDirection });
  }
});
