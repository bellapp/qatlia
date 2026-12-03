const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// Pièces sans poignée sur un panneau à poignée J. A piece marked `noHandle`
// is cut away from both profiles (x in [p, W - p], p = profile width): first
// in the free zones the handle bands leave on the sheets already open, then on
// extra sheets whose two profiles are ripped off. Pieces with a handle are laid
// out exactly as before, and a plain panel ignores the flag.

const ROOT = path.resolve(__dirname, '..');
const load = (rel) => loadTsModule(path.join(ROOT, rel));
const { optimizeCutting2D } = load('src/lib/cutting/binpacking.ts');
const { clipToProfileZone, handleProfileWidthOf } = load('src/lib/cutting/handle-panel.ts');
const { uncountedEdgeMetres } = load('src/lib/uncounted-edges.ts');
const { buildPieceList } = load('src/lib/exports/piece-list.ts');
const SNAPSHOT = require('./fixtures/handle-panel-plans-before-no-handle.json');

const EPS = 1e-9;
const OPTIONS = { considerMaterial: false, grainDirection: false };
// Reference J panel: 2750 x 1201 mm, 4 mm blade.
const J = { height: 275, width: 120.1, kerf: 0.4, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true };

function placed(result, id) {
  return result.placedPieces.filter((p) => String(p.pieceId).startsWith(`${id}_`));
}

function normalise(value) {
  return JSON.parse(JSON.stringify(value));
}

function overlaps(a, b) {
  const eps = 1e-6;
  return a.x < b.x + b.width - eps && b.x < a.x + a.width - eps && a.y < b.y + b.height - eps && b.y < a.y + a.height - eps;
}

function assertOutOfProfiles(piece, sheet, p) {
  assert.ok(piece.x >= p - EPS, `${piece.pieceId}: x ${piece.x} >= ${p}`);
  assert.ok(piece.x + piece.width <= sheet.width - p + EPS, `${piece.pieceId}: right ${piece.x + piece.width} <= ${sheet.width - p}`);
  assert.equal('handleSide' in piece, false, `${piece.pieceId}: no handleSide`);
}

function profileRips(sheetResult) {
  return sheetResult.cuts.filter((c) => c.axis === 'vertical' && Math.abs(c.lengthCm - sheetResult.height) < EPS).length;
}

test('clipToProfileZone trims only rects that reach a profile', () => {
  const rects = [
    { x: 0, y: 0, width: 60, height: 10 },
    { x: 61, y: 0, width: 59.1, height: 10 },
    { x: 10, y: 20, width: 50, height: 10 },
    { x: 0, y: 40, width: 3.2, height: 10 },
  ];
  const out = clipToProfileZone(rects, { width: 120.1, profileWidth: 3, kerf: 0.4 });
  assert.equal(out.length, 3, 'the 3.2 cm rect inside the left profile is removed');

  assert.equal(out[0].source, rects[0]);
  assert.ok(Math.abs(out[0].rect.x - 3.4) < EPS);
  assert.ok(Math.abs(out[0].rect.width - 56.6) < EPS);
  assert.equal(out[0].rect.y, 0);
  assert.equal(out[0].rect.height, 10);
  assert.equal(out[0].clipped, true);
  assert.equal(out[0].clippedLeft, true);
  assert.equal(out[0].clippedRight, false);

  assert.equal(out[1].source, rects[1]);
  assert.equal(out[1].rect.x, 61);
  assert.ok(Math.abs(out[1].rect.x + out[1].rect.width - 116.7) < EPS);
  assert.equal(out[1].clipped, true);
  assert.equal(out[1].clippedLeft, false);
  assert.equal(out[1].clippedRight, true);

  assert.equal(out[2].source, rects[2]);
  assert.deepEqual(out[2].rect, rects[2]);
  assert.equal(out[2].clipped, false);
  assert.equal(out[2].clippedLeft, false);
  assert.equal(out[2].clippedRight, false);

  // A rect that reaches both profiles is cut on both sides.
  const [both] = clipToProfileZone([{ x: 0, y: 0, width: 118, height: 10 }], { width: 120.1, profileWidth: 3, kerf: 0.4 });
  assert.ok(Math.abs(both.rect.x - 3.4) < EPS);
  assert.ok(Math.abs(both.rect.x + both.rect.width - 116.7) < EPS);
  assert.equal(both.clipped, true);
  assert.equal(both.clippedLeft, true);
  assert.equal(both.clippedRight, true);
});

test('no noHandle piece: the J plan is unchanged', () => {
  const jCases = SNAPSHOT.cases.filter((c) => c.sheet.hasHandleProfile);
  assert.ok(jCases.length >= 4);
  for (const c of jCases) {
    for (const pieces of [c.pieces, c.pieces.map((p) => ({ ...p, noHandle: false }))]) {
      const result = normalise(optimizeCutting2D(pieces, [c.sheet], c.options));
      assert.equal(result.handleProfileWidth, handleProfileWidthOf(c.sheet), c.name);
      delete result.handleProfileWidth;
      assert.deepEqual(result, c.result, c.name);
    }
  }
});

test('the J reference case still spreads over several sheets, every piece placed', () => {
  const ref = SNAPSHOT.cases.find((c) => c.name.startsWith('J: reference panel'));
  assert.ok(ref);
  // The two tall pieces are written 30 x 200: the first measure goes across the
  // panel, a 200 first measure would touch both handles and be refused.
  const tall = ref.pieces.find((p) => p.name === 'Tall');
  assert.deepEqual([tall.height, tall.width, tall.quantity], [30, 200, 2]);
  assert.ok(ref.result.sheetsUsed >= 2, 'several sheets');
  assert.equal(ref.result.placedPieces.length, 10);
  assert.equal(ref.result.unplacedPieces.length, 0);
});

test('plain panel: noHandle changes nothing', () => {
  const plainCases = SNAPSHOT.cases.filter((c) => !c.sheet.hasHandleProfile);
  assert.ok(plainCases.length >= 3);
  for (const c of plainCases) {
    const without = optimizeCutting2D(c.pieces, [c.sheet], c.options);
    assert.deepEqual(normalise(without), c.result, `${c.name}: same as before`);
    assert.equal('handleProfileWidth' in without, false, c.name);
    const flagged = optimizeCutting2D(c.pieces.map((p) => ({ ...p, noHandle: true })), [c.sheet], c.options);
    assert.deepEqual(flagged, without, c.name);
  }
});

test('a noHandle piece goes into the free middle, never into a profile', () => {
  const doors = { id: 'door', name: 'Door', height: 86.6, width: 40, quantity: 3, material: 'mdf' };
  const pieces = [doors, { id: 'free', name: 'Free', height: 65, width: 35, quantity: 1, material: 'mdf', noHandle: true }];
  const result = optimizeCutting2D(pieces, [J], OPTIONS);
  assert.equal(result.sheetsUsed, 1);
  assert.equal(result.unplacedPieces.length, 0);
  assert.equal(result.handleProfileWidth, 3);
  const [free] = placed(result, 'free');
  assertOutOfProfiles(free, J, 3);
  assert.ok(free.x + free.width <= 117.1 + EPS);
  // The handle pieces are laid out exactly as without the free piece.
  const alone = optimizeCutting2D([doors], [J], OPTIONS);
  const shape = (list) => list.map((p) => [p.pieceId, p.x, p.y, p.width, p.height, p.handleSide, p.rotated]);
  assert.deepEqual(shape(placed(result, 'door')), shape(alone.placedPieces));
  assert.deepEqual(result.placedPieces.map((p) => p.pieceNumber), [1, 2, 3, 4]);
  for (const sheet of result.sheets) {
    sheet.cuts.forEach((cut, n) => assert.equal(cut.id, `sheet${sheet.index}_cut_${n}`));
  }
});

// The handle pieces of the geometry tests below give their first measure as the
// band width: since 2026-12-03 a handle piece lies with its first measure across
// the panel and its second along the profile.

test('single left band: the middle is clipped on the right profile', () => {
  const pieces = [
    { id: 'door', name: 'Door', height: 40, width: 86.6, quantity: 1, material: 'mdf' },
    { id: 'big', name: 'Big', height: 100, width: 70, quantity: 1, material: 'mdf', noHandle: true },
  ];
  const result = optimizeCutting2D(pieces, [J], OPTIONS);
  assert.equal(result.sheetsUsed, 1);
  const [big] = placed(result, 'big');
  assert.ok(big, 'placed');
  assertOutOfProfiles(big, J, 3);
  assert.ok(big.x + big.width <= 120.1 - 3 + EPS);
  // The usable middle stops at W - p - kerf: the right profile strip is ripped
  // off along the whole height and is not an offcut.
  assert.ok(profileRips(result.sheets[0]) >= 2, 'band rip + right profile rip');
  const strip = { x: 116.7, y: 0, width: 3.4, height: 275 };
  for (const o of result.offcuts) assert.equal(overlaps(o, strip), false, o.id);
});

test('band-end offcut is clipped on the left profile', () => {
  // Left band 56 wide, 200 tall: its end (74.6 tall) is the only zone a 45 x 30
  // block fits; the middle is 8.3 wide and the right band is almost full.
  const pieces = [
    { id: 'left', name: 'Left', height: 56, width: 200, quantity: 1, material: 'mdf' },
    { id: 'right', name: 'Right', height: 55, width: 270, quantity: 1, material: 'mdf' },
    { id: 'block', name: 'Block', height: 30, width: 45, quantity: 1, material: 'mdf', noHandle: true, grain: 'vertical' },
  ];
  const result = optimizeCutting2D(pieces, [J], OPTIONS);
  assert.equal(result.sheetsUsed, 1);
  const [block] = placed(result, 'block');
  assert.ok(block, 'placed in the band end');
  assert.ok(block.x >= 3.4 - EPS, `x ${block.x} >= 3.4`);
  assert.ok(block.y >= 200.4 - EPS);
  assertOutOfProfiles(block, J, 3);
  // The rip that frees the profile runs the height of the band end.
  const sheet = result.sheets[0];
  assert.ok(sheet.cuts.some((c) => c.axis === 'vertical' && Math.abs(c.lengthCm - 74.6) < 1e-6), 'profile rip of the band end');
  // The ripped-off profile strip is not an offcut.
  const strip = { x: 0, y: 200.4, width: 3.4, height: 74.6 };
  for (const o of result.offcuts) assert.equal(overlaps(o, strip), false, o.id);
  assert.equal(sheet.usedArea, 200 * 56 + 270 * 55 + 30 * 45);
});

test('a zone clipped on both profiles costs one rip per profile', () => {
  // A 118 wide band (handle pieces go up to W) leaves a band end that reaches
  // both profiles: the piece placed in it frees the left profile (rip at x = p)
  // and the right one (rip at x = W - p), each over the band end's height.
  const pieces = [
    { id: 'wide', name: 'Wide', height: 118, width: 150, quantity: 1, material: 'mdf' },
    { id: 'box', name: 'Box', height: 100, width: 100, quantity: 1, material: 'mdf', noHandle: true },
  ];
  const result = optimizeCutting2D(pieces, [J], OPTIONS);
  assert.equal(result.sheetsUsed, 1);
  assert.equal(result.unplacedPieces.length, 0);
  const [box] = placed(result, 'box');
  assert.ok(Math.abs(box.x - 3.4) < 1e-6, `x ${box.x}`);
  assert.ok(Math.abs(box.y - 150.4) < 1e-6, `y ${box.y}`);
  assertOutOfProfiles(box, J, 3);
  const sheet = result.sheets[0];
  const round = (v) => Math.round(v * 1000) / 1000;
  // Cuts carry no position: the band's cuts, then the left profile rip, then
  // the right profile rip (both 275 - 150.4 = 124.6 long), then the packer's.
  assert.deepEqual(sheet.cuts.map((c) => [c.axis, round(c.lengthCm)]), [
    ['vertical', 275],
    ['horizontal', 118],
    ['vertical', 124.6],
    ['vertical', 124.6],
    ['vertical', 100],
    ['horizontal', 113.3],
  ]);
  sheet.cuts.forEach((cut, n) => assert.equal(cut.id, `sheet0_cut_${n}`));
  // Both rips are counted in the linear metres of cut.
  const totalCm = result.sheets.flatMap((s) => s.cuts).reduce((sum, c) => sum + c.lengthCm, 0);
  assert.equal(result.totalLinearCutMeters, Math.round((totalCm / 100) * 10) / 10);
  assert.ok(Math.abs(result.totalLinearCutMeters - 8.555) <= 0.05 + 1e-9, `${result.totalLinearCutMeters} m`);
  // Neither ripped-off profile strip of the band end is an offcut.
  for (const strip of [
    { x: 0, y: 150.4, width: 3.4, height: 124.6 },
    { x: 116.7, y: 150.4, width: 1.3, height: 124.6 },
  ]) {
    for (const o of result.offcuts) assert.equal(overlaps(o, strip), false, `${o.id} over ${strip.x}`);
  }
});

test('noHandle pieces only: every sheet is an extra sheet with two profile rips', () => {
  const pieces = [
    { id: 'side', name: 'Side', height: 161, width: 61, quantity: 1, material: 'mdf', noHandle: true },
    { id: 'plinth', name: 'Plinth', height: 7, width: 263.2, quantity: 1, material: 'mdf', noHandle: true, grain: 'none' },
  ];
  const result = optimizeCutting2D(pieces, [J], OPTIONS);
  assert.equal(result.handleProfileWidth, 3);
  assert.equal(result.unplacedPieces.length, 0);
  assert.ok(result.sheetsUsed >= 1);
  for (const sheet of result.sheets) {
    assert.equal(sheet.width, 120.1);
    assert.equal(sheet.height, 275);
    assert.ok(profileRips(sheet) >= 2, `sheet ${sheet.index}: two profile rips`);
    for (const p of sheet.pieces) {
      assert.ok(p.x >= 3.4 - EPS && p.x + p.width <= 116.7 + EPS, `${p.pieceId} inside [3.4, 116.7]`);
      assertOutOfProfiles(p, J, 3);
    }
    for (const o of sheet.offcuts) assert.ok(o.x >= 3.4 - EPS && o.x + o.width <= 116.7 + EPS, `${o.id}: not a profile`);
    assert.equal(sheet.wasteRate, Math.round((1 - sheet.usedArea / (120.1 * 275)) * 1000) / 10);
  }
  assert.equal(result.totalAreaAvailable, result.sheetsUsed * 120.1 * 275);
  const [plinth] = placed(result, 'plinth');
  assert.equal(plinth.rotated, true, 'turned: 263.2 along the height');
  assert.equal(plinth.height, 263.2);
  assert.equal(plinth.width, 7);
  // Priced as the real panel.
  for (const line of result.costingInput.material.sheets) assert.equal(line.widthCm, 120.1);
});

const FULL_BANDS = [
  { id: 'full', name: 'Full', height: 55, width: 275, quantity: 2, material: 'mdf' },
  { id: 'side', name: 'Side', height: 161, width: 61, quantity: 1, material: 'mdf', noHandle: true },
];

test('a noHandle piece that does not fit the middle opens an extra sheet', () => {
  const result = optimizeCutting2D(FULL_BANDS, [J], OPTIONS);
  assert.equal(result.sheetsUsed, 2);
  assert.equal(result.unplacedPieces.length, 0);
  const [side] = placed(result, 'side');
  assert.equal(side.sheetIndex, 1);
  assertOutOfProfiles(side, J, 3);
  assert.ok(side.x >= 3.4 - EPS);
  const extra = result.sheets[1];
  assert.equal(extra.index, 1);
  assert.equal(extra.width, 120.1);
  assert.ok(profileRips(extra) >= 2);
  assert.deepEqual(result.placedPieces.map((p) => p.pieceNumber), [1, 2, 3]);
  extra.cuts.forEach((cut, n) => {
    assert.equal(cut.id, `sheet1_cut_${n}`);
    assert.equal(cut.sheetIndex, 1);
  });
  for (const o of extra.offcuts) {
    assert.equal(o.sheetIndex, 1);
    assert.ok(o.id.startsWith('sheet1_offcut_'), o.id);
  }
  assert.equal(result.totalAreaAvailable, 2 * 120.1 * 275);
});

test('singleSheetOnly never exceeds one sheet', () => {
  const result = optimizeCutting2D(FULL_BANDS, [J], { ...OPTIONS, singleSheetOnly: true });
  assert.equal(result.sheetsUsed, 1);
  assert.equal(placed(result, 'full').length, 2);
  assert.equal(result.unplacedPieces.length, 1);
  const [side] = result.unplacedPieces;
  assert.equal(side.id, 'side_0');
  assert.equal(side.unplacedReasonCode, undefined);
  assert.equal(side.unplacedReason, undefined);

  // No handle piece at all: one extra sheet, never more.
  const many = [{ id: 'box', name: 'Box', height: 100, width: 60, quantity: 8, material: 'mdf', noHandle: true }];
  const only = optimizeCutting2D(many, [J], { ...OPTIONS, singleSheetOnly: true });
  assert.equal(only.sheetsUsed, 1);
  assert.ok(only.placedPieces.length > 0);
  assert.equal(only.placedPieces.length + only.unplacedPieces.length, 8);
});

test('profile width 5 narrows the usable zone', () => {
  const sheet = { ...J, handleProfileWidth: 5 };
  const pieces = [
    { id: 'door', name: 'Door', height: 86.6, width: 40, quantity: 1, material: 'mdf' },
    { id: 'big', name: 'Big', height: 100, width: 70, quantity: 1, material: 'mdf', noHandle: true },
    { id: 'small', name: 'Small', height: 30, width: 20, quantity: 4, material: 'mdf', noHandle: true },
    { id: 'side', name: 'Side', height: 161, width: 61, quantity: 2, material: 'mdf', noHandle: true },
  ];
  const result = optimizeCutting2D(pieces, [sheet], OPTIONS);
  assert.equal(result.handleProfileWidth, 5);
  assert.equal(result.unplacedPieces.length, 0);
  const free = result.placedPieces.filter((p) => !String(p.pieceId).startsWith('door_'));
  assert.equal(free.length, 7);
  for (const p of free) {
    assert.ok(p.x >= 5 - EPS && p.x + p.width <= 115.1 + EPS, `${p.pieceId}: inside [5, 115.1]`);
    assertOutOfProfiles(p, sheet, 5);
  }
});

test('noHandle piece keeps its four edges', () => {
  const edges = { left: true, right: true, top: true, bottom: true, color: 'white' };
  const pieces = [
    { id: 'door', name: 'Door', height: 86.6, width: 40, quantity: 1, material: 'mdf' },
    { id: 'panel', name: 'Panel', height: 65, width: 35, quantity: 1, material: 'mdf', noHandle: true, edges },
  ];
  const result = optimizeCutting2D(pieces, [J], OPTIONS);
  const [panel] = placed(result, 'panel');
  assert.deepEqual(panel.edges, edges);
  assert.equal('handleSide' in panel, false);
  const quoted = result.costingInput.edge.segments.reduce((sum, s) => sum + s.lengthM, 0);
  assert.ok(Math.abs(quoted - 2) < 1e-9, `quoted ${quoted} m`);
  assert.equal(uncountedEdgeMetres(result), 0);
  const list = buildPieceList(result.placedPieces);
  assert.equal(list.edgeMetres, quoted);
});

test('noHandle piece follows the ordinary grain rule', () => {
  const grained = { ...J, hasGrain: true };
  const plinth = { id: 'plinth', name: 'Plinth', height: 7, width: 263.2, quantity: 1, material: 'mdf', noHandle: true };
  const locked = optimizeCutting2D([plinth], [grained], OPTIONS);
  assert.equal(locked.placedPieces.length, 0);
  assert.equal(locked.unplacedPieces.length, 1);
  // Same reason as the ordinary calculation gives on the panel without its profiles.
  const ordinary = optimizeCutting2D([{ ...plinth, noHandle: undefined }], [{ ...grained, hasHandleProfile: false, width: 120.1 - 6.8 }], OPTIONS);
  assert.equal(ordinary.unplacedPieces.length, 1);
  assert.equal(locked.unplacedPieces[0].unplacedReasonCode, ordinary.unplacedPieces[0].unplacedReasonCode);

  const free = optimizeCutting2D([{ ...plinth, grain: 'none' }], [grained], OPTIONS);
  assert.equal(free.unplacedPieces.length, 0);
  const [p] = free.placedPieces;
  assert.equal(p.rotated, true);
  assert.equal(p.height, 263.2);
  assert.equal(p.width, 7);
  assertOutOfProfiles(p, grained, 3);
});

test("a noHandle piece with 'horizontal' grain is fixed along the height on a J panel", () => {
  // Spec « Saisie »: set earlier on a plain panel, 'horizontal' reads on a J
  // panel as the fixed direction along the height, like 'vertical'.
  const door = { id: 'door', name: 'Door', height: 86.6, width: 40, quantity: 1, material: 'mdf' };
  const big = { id: 'big', name: 'Big', height: 100, width: 70, quantity: 1, material: 'mdf', noHandle: true };
  for (const sheet of [J, { ...J, hasGrain: true }]) {
    const label = sheet.hasGrain ? 'grained J' : 'J';
    const horizontal = optimizeCutting2D([door, { ...big, grain: 'horizontal' }], [sheet], OPTIONS);
    const vertical = optimizeCutting2D([door, { ...big, grain: 'vertical' }], [sheet], OPTIONS);
    assert.deepEqual(horizontal, vertical, label);
    const [p] = placed(horizontal, 'big');
    assert.ok(p, `${label}: placed`);
    assert.equal(p.height, 100, `${label}: first measure along the height`);
    assert.equal(p.width, 70, label);
    assert.equal(p.rotated, false, label);
    assertOutOfProfiles(p, sheet, 3);
  }

  // A plinth too long for the height is not turned to fit across the panel.
  const plinth = { id: 'plinth', name: 'Plinth', height: 7, width: 263.2, quantity: 1, material: 'mdf', noHandle: true };
  const lying = optimizeCutting2D([{ ...plinth, grain: 'horizontal' }], [J], OPTIONS);
  const standing = optimizeCutting2D([{ ...plinth, grain: 'vertical' }], [J], OPTIONS);
  assert.deepEqual(lying, standing);
  assert.equal(lying.placedPieces.length, 0);
});

test("plain panel: 'horizontal' grain is unchanged, with or without noHandle", () => {
  const plain = { ...J, hasHandleProfile: false, hasGrain: true };
  const big = { id: 'big', name: 'Big', height: 100, width: 70, quantity: 1, material: 'mdf', grain: 'horizontal' };
  const without = optimizeCutting2D([big], [plain], OPTIONS);
  const flagged = optimizeCutting2D([{ ...big, noHandle: true }], [plain], OPTIONS);
  assert.deepEqual(flagged, without);
  // As today: the grain runs across the piece, so it lies turned on the panel.
  const [p] = without.placedPieces;
  assert.equal(p.width, 100);
  assert.equal(p.height, 70);
  assert.equal(p.rotated, false);
});

// Small deterministic PRNG (mulberry32), so a failing case can be replayed.
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('fuzz: 2000 random J plans', () => {
  const rand = prng(20261203);
  const between = (lo, hi) => lo + rand() * (hi - lo);
  const round1 = (v) => Math.round(v * 10) / 10;
  for (let run = 0; run < 2000; run += 1) {
    const sheet = {
      width: round1(between(60, 250)),
      height: round1(between(100, 300)),
      kerf: round1(between(0, 0.5)),
      margin: round1(between(0, 1)),
      material: 'mdf',
      quantity: 1,
      hasHandleProfile: true,
      hasGrain: rand() < 0.3,
      handleProfileWidth: round1(between(0.5, 10)),
    };
    const count = 1 + Math.floor(rand() * 6);
    const pieces = Array.from({ length: count }, (_, i) => {
      const grainRoll = rand();
      const along = round1(between(3, sheet.height * 0.8));
      const across = round1(between(3, sheet.width * 0.6));
      const quantity = 1 + Math.floor(rand() * 2);
      const noHandle = rand() < 0.5;
      return {
        id: `r${i}`,
        // A piece with a handle lies with its second measure along the profile.
        height: noHandle ? along : across,
        width: noHandle ? across : along,
        quantity,
        material: 'mdf',
        ...(noHandle ? { noHandle: true } : {}),
        ...(grainRoll < 0.3 ? { grain: 'none' } : grainRoll < 0.5 ? { grain: 'vertical' } : {}),
      };
    });
    const singleSheetOnly = rand() < 0.1;
    const label = `run ${run}`;
    const result = optimizeCutting2D(pieces, [sheet], { ...OPTIONS, singleSheetOnly });
    const p = result.handleProfileWidth;
    assert.equal(p, handleProfileWidthOf(sheet), label);
    const total = pieces.reduce((sum, piece) => sum + piece.quantity, 0);
    assert.equal(result.placedPieces.length + result.unplacedPieces.length, total, label);
    assert.deepEqual(result.placedPieces.map((x) => x.pieceNumber), result.placedPieces.map((_, i) => i + 1), label);
    if (singleSheetOnly) assert.ok(result.sheetsUsed <= 1, label);
    for (const s of result.sheets) {
      assert.equal(s.width, sheet.width, label);
      assert.equal(s.height, sheet.height, label);
      for (let i = 0; i < s.pieces.length; i += 1) {
        const a = s.pieces[i];
        assert.equal(a.sheetIndex, s.index, label);
        assert.ok(a.x >= -EPS && a.x + a.width <= sheet.width + 1e-6, `${label} ${a.pieceId}: inside the width`);
        assert.ok(a.y >= sheet.margin - 1e-6 && a.y + a.height <= sheet.height - sheet.margin + 1e-6, `${label} ${a.pieceId}: inside the height`);
        for (let j = i + 1; j < s.pieces.length; j += 1) {
          assert.equal(overlaps(a, s.pieces[j]), false, `${label}: ${a.pieceId} overlaps ${s.pieces[j].pieceId}`);
        }
        const source = pieces[a.originalIndex];
        if (source.noHandle) {
          assert.ok(a.x >= p - 1e-6 && a.x + a.width <= sheet.width - p + 1e-6, `${label} ${a.pieceId}: out of the profiles`);
          assert.equal('handleSide' in a, false, `${label} ${a.pieceId}`);
        } else {
          assert.ok(a.handleSide, `${label} ${a.pieceId}: has a handle`);
          assert.equal(a.rotated, true, label);
          assert.equal(a.width, a.originalHeight, `${label} ${a.pieceId}: first measure across`);
          assert.equal(a.height, a.originalWidth, `${label} ${a.pieceId}: second measure along the profile`);
          const touches = Math.abs(a.x) < 1e-6 || Math.abs(a.x + a.width - sheet.width) < 1e-6;
          assert.ok(touches, `${label} ${a.pieceId}: against a profile`);
        }
      }
    }
  }
});
