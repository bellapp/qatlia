const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { seededLists, HEAVY_LIST, tooClose, inside } = require('./helpers/seeded-lists');

// Where a piece may go on a panel (« Modifier à la main »): the empty places
// that light up, and the corner a tap puts the piece in.

const { freeZones, spotNear, spotUnder } = loadTsModule('src/lib/cutting/free-zones.ts');
const { isCuttable } = loadTsModule('src/lib/cutting/saw-cuts.ts');
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const rect = (x, y, width, height) => ({ x, y, width, height });
const PANEL = rect(0, 0, 208, 278);
const places = (zone) => zone.spots.map((s) => [s.x, s.y].map((v) => Math.round(v * 100) / 100).join()).sort();

test('an empty panel is one zone with four corners, inside the margin', () => {
  const zones = freeZones([], rect(1, 1, 206, 276), 0.3, { width: 60, height: 40 });
  assert.equal(zones.length, 1);
  assert.deepEqual(places(zones[0]), ['1,1', '1,237', '147,1', '147,237']);
});

test('a piece as large as the place has one way to lie there', () => {
  const zones = freeZones([], PANEL, 0.3, { width: 208, height: 278 });
  assert.deepEqual(zones.map(places), [['0,0']]);
});

test('the blade is counted between two pieces', () => {
  const pieces = [rect(0, 0, 208, 200)];
  assert.equal(freeZones(pieces, PANEL, 0.3, { width: 50, height: 77.7 }).length, 1);
  assert.equal(freeZones(pieces, PANEL, 0.3, { width: 50, height: 78 }).length, 0);
  assert.equal(freeZones(pieces, PANEL, 0, { width: 50, height: 78 }).length, 1);
});

test('a corner that would make the panel impossible to saw is not offered', () => {
  // Three arms of a wheel and its hub: the fourth arm, against them, locks everything.
  const pieces = [rect(60.3, 0, 30, 60), rect(30.3, 60.3, 60, 30), rect(0, 30.3, 30, 60), rect(30.3, 30.3, 29.7, 29.7)];
  const zones = freeZones(pieces, rect(0, 0, 90.3, 90.3), 0.3, { width: 60, height: 30 });
  assert.deepEqual(zones, []);
});

test('the place the piece already has is not offered again', () => {
  const zones = freeZones([], PANEL, 0.3, { width: 60, height: 40 }, { x: 0, y: 0 });
  assert.deepEqual(places(zones[0]), ['0,238', '148,0', '148,238']);
  assert.deepEqual(freeZones([], PANEL, 0.3, { width: 208, height: 278 }, { x: 0, y: 0 }), []);
});

test('a place a few millimetres from its own is not offered: it would lie under the piece', () => {
  const wall = [rect(0, 0, 147.5, 278)];
  const own = { x: 147.8, y: 0 };
  const zones = freeZones(wall, PANEL, 0.3, { width: 60, height: 40 }, own);
  assert.deepEqual(places(zones[0]), ['147.8,238', '148,238'], 'only at the other end of the strip');
});

test('a tap takes the nearest allowed corner of the zones under the finger', () => {
  const zones = freeZones([rect(0, 0, 100, 100)], PANEL, 0.3, { width: 60, height: 40 });
  assert.equal(zones.length, 2, 'beside the piece and under it, overlapping in the far corner');
  const at = (x, y) => { const s = spotNear(zones, { x, y }); return s && [s.x, s.y]; };
  assert.deepEqual(at(110, 5), [100.3, 0]);
  assert.deepEqual(at(5, 110), [0, 100.3]);
  assert.deepEqual(at(200, 270), [148, 238], 'both zones have this corner');
  assert.equal(at(50, 50), null, 'on the piece, outside every zone');
});

test('a piece let go over a zone takes the corner nearest to where it is held', () => {
  const zones = freeZones([rect(0, 0, 100, 278)], PANEL, 0.3, { width: 60, height: 40 });
  // Held by its middle unless said otherwise.
  const drop = (x, y, point = { x: x + 30, y: y + 20 }, own = null) => {
    const s = spotUnder(zones, rect(x, y, 60, 40), point, own);
    return s && [s.x, s.y];
  };
  assert.deepEqual(drop(110, 10), [100.3, 0]);
  assert.deepEqual(drop(140, 220), [148, 238]);
  assert.deepEqual(drop(95, 5, { x: 98, y: 8 }), [100.3, 0], 'held by its corner: its middle is over the zone');
  assert.deepEqual(drop(60, 5, { x: 118, y: 8 }), [100.3, 0], 'or the mouse is');
  assert.equal(drop(20, 10), null, 'neither is');
});

test('a piece let go nearest to its own place stays there', () => {
  const own = { x: 0, y: 0 };
  const zones = freeZones([], PANEL, 0.3, { width: 60, height: 40 }, own);
  const drop = (x, y) => spotUnder(zones, rect(x, y, 60, 40), { x: x + 30, y: y + 20 }, own);
  assert.equal(drop(3, 2), null, 'a hand that shakes moves nothing');
  assert.deepEqual([drop(140, 4).x, drop(140, 4).y], [148, 0]);
});

const sheetsOf = (pieces, kerf, margin) => optimizeCutting2D(
  pieces, [{ id: 's', width: 208, height: 278, kerf, margin, material: 'mdf', quantity: 1 }], { kerfWidth: kerf * 10 },
).sheets;

test('every place offered on a computed plan is free, inside, and leaves a panel that can be sawn', () => {
  let offered = 0;
  for (const [kerf, margin] of [[0.3, 0], [0.3, 1], [0, 0]]) {
    const area = rect(margin, margin, 208 - margin * 2, 278 - margin * 2);
    for (const pieces of seededLists(12, 21)) {
      const sheets = sheetsOf(pieces, kerf, margin);
      for (const moved of sheets[0].pieces.slice(0, 6)) {
        for (const sheet of sheets) {
          const others = sheet.pieces.filter((p) => p !== moved);
          for (const zone of freeZones(others, area, kerf, moved, sheet === sheets[0] ? moved : null)) {
            assert.ok(zone.spots.length > 0);
            for (const spot of zone.spots) {
              const placed = rect(spot.x, spot.y, moved.width, moved.height);
              offered += 1;
              assert.ok(inside(placed, area) && inside(placed, zone));
              assert.ok(!others.some((other) => tooClose(placed, other, kerf)));
              assert.ok(isCuttable([...others, placed], kerf));
            }
          }
        }
      }
    }
  }
  assert.ok(offered > 500, `${offered} places checked`);
});

test('a panel of 150 small pieces is searched, every zone found once', () => {
  const [sheet] = sheetsOf(HEAVY_LIST, 0.3, 0);
  const others = sheet.pieces.slice(1);
  const zones = freeZones(others, PANEL, 0.3, sheet.pieces[0], null);
  assert.ok(zones.length > 0);
  assert.equal(new Set(zones.map((z) => [z.x, z.y, z.width, z.height].map((v) => v.toFixed(2)).join())).size, zones.length);
});
