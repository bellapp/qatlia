const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// Demi-panneau J coupé en long: the half keeps one profile only, at x = 0 (the
// sawn right side has none). A piece with a handle lies against x = 0, never on
// the right; a piece without a handle keeps out of the left profile and may run
// up to the sawn right side.

const ROOT = path.resolve(__dirname, '..');
const load = (rel) => loadTsModule(path.join(ROOT, rel));
const { layoutHandleSheets, clipToProfileZone } = load('src/lib/cutting/handle-panel.ts');
const { optimizeCutting2D } = load('src/lib/cutting/binpacking.ts');

const EPS = 1e-9;
const J = { height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true, handleProfileWidth: 3 };
const HALF = { ...J, height: 278, width: 104, half: 'vertical', hasHandleProfile: true };
const OPTIONS = { considerMaterial: false, grainDirection: false };

function items(count, height, width, prefix) {
  return Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, height, width }));
}

test('layoutHandleSheets, one profile: every band against x = 0, the free strip up to the width', () => {
  const sheet = { width: 104, height: 278, kerf: 0, margin: 0 };
  const input = items(3, 80, 40, 'a');
  const layout = layoutHandleSheets(input, { ...sheet, profiles: 'left' }, Infinity);
  assert.equal(layout.sheets.length, 1);
  assert.deepEqual(layout.unplaced, []);
  const [laid] = layout.sheets;
  assert.equal(laid.placements.length, 3);
  for (const p of laid.placements) {
    assert.equal(p.side, 'left');
    assert.equal(p.x, 0);
  }
  const strip = laid.freeRects.filter((r) => r.x === 40);
  assert.equal(strip.length, 1);
  assert.equal(strip[0].width, 64);

  // Both profiles: the same as without the option.
  assert.deepEqual(layoutHandleSheets(input, { ...sheet, profiles: 'both' }, Infinity), layoutHandleSheets(input, sheet, Infinity));
});

test('layoutHandleSheets, one profile: never a band on the right, a second band opens a sheet', () => {
  const sheet = { width: 104, height: 278, kerf: 0, margin: 0, profiles: 'left' };
  const layout = layoutHandleSheets(items(6, 80, 40, 'a'), sheet, Infinity);
  assert.equal(layout.sheets.length, 2);
  for (const laid of layout.sheets) {
    assert.ok(laid.placements.every((p) => p.side === 'left' && p.x === 0));
    assert.equal(laid.cuts.filter((c) => c.axis === 'vertical' && c.lengthCm === 278).length, 1);
  }
  // One sheet only: the second band is out of room.
  const single = layoutHandleSheets(items(6, 80, 40, 'a'), sheet, 1);
  assert.equal(single.sheets.length, 1);
  assert.equal(single.unplaced.length, 3);
  assert.ok(single.unplaced.every((u) => u.reason === 'no_room'));
  // Both profiles: the two bands share one sheet.
  assert.equal(layoutHandleSheets(items(6, 80, 40, 'a'), { ...sheet, profiles: 'both' }, Infinity).sheets.length, 1);
});

test('clipToProfileZone, one profile: only the left side is cut back', () => {
  const rect = { x: 0, y: 0, width: 104, height: 50 };
  const [zone] = clipToProfileZone([rect], { width: 104, profileWidth: 3, kerf: 0, profiles: 'left' });
  assert.deepEqual(zone.rect, { x: 3, y: 0, width: 101, height: 50 });
  assert.equal(zone.clipped, true);
  assert.equal(zone.clippedLeft, true);
  assert.equal(zone.clippedRight, false);
  // A rect against the sawn side only is kept as is.
  const [right] = clipToProfileZone([{ x: 50, y: 0, width: 54, height: 10 }], { width: 104, profileWidth: 3, kerf: 0.3, profiles: 'left' });
  assert.deepEqual(right.rect, { x: 50, y: 0, width: 54, height: 10 });
  assert.equal(right.clipped, false);
  // Both profiles: the same as without the option.
  const spec = { width: 104, profileWidth: 3, kerf: 0.3 };
  assert.deepEqual(clipToProfileZone([rect], { ...spec, profiles: 'both' }), clipToProfileZone([rect], spec));
});

test('a J half cut lengthwise: handle pieces at x = 0, a piece without a handle up to the sawn side', () => {
  const pieces = [
    { id: 'door', name: 'Porte', height: 40, width: 80, quantity: 6, material: 'mdf' },
    { id: 'shelf', name: 'Étagère', height: 100, width: 64, quantity: 1, material: 'mdf', noHandle: true },
  ];
  const result = optimizeCutting2D(pieces, [HALF], OPTIONS);
  assert.equal(result.unplacedPieces.length, 0);
  const handles = result.placedPieces.filter((p) => String(p.pieceId).startsWith('door_'));
  assert.equal(handles.length, 6);
  for (const p of handles) {
    assert.equal(p.handleSide, 'left', p.pieceId);
    assert.equal(p.x, 0, p.pieceId);
  }
  const [shelf] = result.placedPieces.filter((p) => String(p.pieceId).startsWith('shelf_'));
  assert.ok(shelf, 'placed');
  assert.equal('handleSide' in shelf, false);
  assert.ok(shelf.x >= 3 - EPS, `x ${shelf.x}`);
  assert.ok(Math.abs(shelf.x + shelf.width - 104) < 1e-6, `right ${shelf.x + shelf.width}`);
  // On a band sheet, not an extra one.
  assert.equal(result.sheetsUsed, 2);
});

test('a J half cut lengthwise, no handle piece: one profile rip over the whole height', () => {
  const shelf = { id: 'shelf', name: 'Étagère', height: 60, width: 90, quantity: 1, material: 'mdf', noHandle: true };
  const half = { ...HALF, kerf: 0.3 };
  const result = optimizeCutting2D([shelf], [half], OPTIONS);
  assert.equal(result.sheetsUsed, 1);
  assert.equal(result.unplacedPieces.length, 0);
  const [piece] = result.placedPieces;
  assert.ok(piece.x >= 3 - EPS, `x ${piece.x}`);
  const sheet = result.sheets[0];
  assert.deepEqual([sheet.cuts[0].axis, sheet.cuts[0].lengthCm], ['vertical', 278]);
  // The rest are the cuts of the plain virtual panel, 104 − (3 + 0.3) wide.
  const virtual = optimizeCutting2D([shelf], [{ ...half, hasHandleProfile: false, half: undefined, width: 104 - 3.3 }], OPTIONS);
  const shape = (cuts) => cuts.map((c) => [c.axis, c.lengthCm]);
  assert.deepEqual(shape(sheet.cuts.slice(1)), shape(virtual.sheets[0].cuts));
  assert.ok(Math.abs(piece.x - (virtual.placedPieces[0].x + 3.3)) < 1e-9);
});
