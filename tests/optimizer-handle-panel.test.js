const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// Panneau à poignée intégrée (J): the two sides of the stock panel along its
// height (x = 0 and x = width) carry a moulded handle. On such a panel every
// piece is laid against one of them, its second measure (width) along the
// edge, so always turned (owner, 2026-12-03: the handle is on a width side).
// Its width sides take one chant at most, on the side opposite the handle,
// whatever band the plan puts it in; its height sides stay as read. A plain
// panel is laid out exactly as before.

const ROOT = path.resolve(__dirname, '..');
const load = (rel) => loadTsModule(path.join(ROOT, rel));
const { optimizeCutting2D } = load('src/lib/cutting/binpacking.ts');
const { uncountedEdgeMetres } = load('src/lib/uncounted-edges.ts');
const { buildPieceList } = load('src/lib/exports/piece-list.ts');

const OPTIONS = { considerMaterial: false, grainDirection: false };
const PANEL = { width: 207, height: 280, kerf: 0, margin: 0, material: 'mdf', quantity: 1 };
const HANDLE = { ...PANEL, hasHandleProfile: true };

const MIXED = [
  { id: 'side', name: 'Side', height: 70, width: 50, quantity: 4, material: 'mdf' },
  { id: 'shelf', name: 'Shelf', height: 40, width: 90, quantity: 3, material: 'mdf' },
  { id: 'door', name: 'Door', height: 120, width: 45, quantity: 2, material: 'mdf', edges: { left: true, right: true, color: 'white' } },
];

function placed(result, id) {
  return result.placedPieces.filter((p) => String(p.pieceId).startsWith(`${id}_`));
}

test('on a handle panel every placed piece touches x=0 or x=width with its handleSide', () => {
  const result = optimizeCutting2D(MIXED, [HANDLE], OPTIONS);
  assert.equal(result.unplacedPieces.length, 0);
  assert.equal(result.placedPieces.length, 9);
  for (const p of result.placedPieces) {
    assert.equal(p.rotated, true);
    assert.equal(p.height, p.originalWidth, `${p.pieceId}: second measure along the panel height`);
    assert.equal(p.width, p.originalHeight);
    if (p.handleSide === 'left') assert.equal(p.x, 0, p.pieceId);
    else {
      assert.equal(p.handleSide, 'right', p.pieceId);
      assert.equal(p.x + p.width, 207, p.pieceId);
    }
  }
  // Numbered from 1 without a gap, across every sheet.
  assert.deepEqual(result.placedPieces.map((p) => p.pieceNumber), result.placedPieces.map((_, i) => i + 1));
  const cutIds = result.sheets.flatMap((s) => s.cuts.map((c) => c.id));
  assert.equal(new Set(cutIds).size, cutIds.length);
  for (const sheet of result.sheets) {
    sheet.cuts.forEach((cut, n) => {
      assert.equal(cut.id, `sheet${sheet.index}_cut_${n}`);
      assert.equal(cut.sheetIndex, sheet.index);
    });
  }
  assert.ok(result.totalLinearCutMeters > 0);
  assert.equal(result.explanation.candidatesEvaluated, 1);
});

test('a piece set free to turn, or with horizontal grain, still runs its second measure along the edge', () => {
  const pieces = [
    { id: 'free', name: 'Free', height: 60, width: 120, quantity: 1, material: 'mdf', grain: 'none', rotatable: true },
    { id: 'across', name: 'Across', height: 60, width: 120, quantity: 1, material: 'mdf', grain: 'horizontal' },
  ];
  const result = optimizeCutting2D(pieces, [HANDLE], OPTIONS);
  assert.equal(result.unplacedPieces.length, 0);
  for (const id of ['free', 'across']) {
    const [p] = placed(result, id);
    assert.equal(p.height, 120, id);
    assert.equal(p.width, 60, id);
    assert.equal(p.rotated, true, id);
  }
});

test('a grained handle panel lays pieces with vertical grain even if the sheet says horizontal', () => {
  const sheet = { ...HANDLE, hasGrain: true, grainOrientation: 'horizontal' };
  const pieces = [
    { id: 'unset', name: 'Unset', height: 100, width: 60, quantity: 2, material: 'mdf' },
    { id: 'across', name: 'Across', height: 60, width: 120, quantity: 1, material: 'mdf', grain: 'horizontal' },
    { id: 'free', name: 'Free', height: 50, width: 40, quantity: 1, material: 'mdf', grain: 'none' },
  ];
  const result = optimizeCutting2D(pieces, [sheet], OPTIONS);
  assert.equal(result.unplacedPieces.length, 0);
  for (const p of result.placedPieces) {
    assert.equal(p.grain, 'vertical', p.pieceId);
    assert.equal(p.height, p.originalWidth, p.pieceId);
    assert.equal(p.rotated, true, p.pieceId);
  }
  // Without ramage on the handle panel, no grain is drawn.
  const plain = optimizeCutting2D(pieces, [HANDLE], OPTIONS);
  for (const p of plain.placedPieces) assert.equal(p.grain, undefined, p.pieceId);
});

// A filler of the same first measure sorts first: one door joins its band, the
// other opens the band against the right handle. Both width sides marked: each
// door keeps the one away from its handle.
const SPLIT = [
  { id: 'filler', name: 'Filler', height: 45, width: 180, quantity: 1, material: 'mdf' },
  { id: 'door', name: 'Door', height: 45, width: 100, quantity: 2, material: 'mdf', edges: { top: true, bottom: true, color: 'white' } },
];

test('edge cost: one width side counted per piece, the same in either band', () => {
  const result = optimizeCutting2D(SPLIT, [HANDLE], OPTIONS);
  assert.equal(result.unplacedPieces.length, 0);
  const doors = placed(result, 'door');
  assert.equal(doors.length, 2);
  assert.deepEqual(doors.map((d) => d.handleSide).sort(), ['left', 'right'], 'the two doors sit in different bands');
  for (const d of doors) {
    assert.equal(d.edges.top !== d.edges.bottom, true, `${d.pieceId} keeps exactly one width side`);
    // Turned: its bottom lies against the left profile, its top against the right one.
    assert.equal(d.edges[d.handleSide === 'left' ? 'bottom' : 'top'], false, `${d.pieceId}: no chant on the handle side`);
    assert.equal(d.edges.color, 'white');
  }
  const segments = result.costingInput.edge.segments;
  assert.equal(segments.length, 2);
  assert.deepEqual(segments.map((s) => s.lengthM), [1, 1]);
  assert.equal(segments[0].pricePerMeter, segments[1].pricePerMeter);
});

test('uncountedEdgeMetres and the exported piece list agree with the quote', () => {
  const result = optimizeCutting2D(SPLIT, [HANDLE], OPTIONS);
  assert.equal(uncountedEdgeMetres(result), 0);
  const list = buildPieceList(result.placedPieces);
  const doorRows = list.rows.filter((r) => r.name === 'Door');
  assert.equal(doorRows.length, 1, 'both doors stay one line');
  assert.equal(doorRows[0].quantity, 2);
  assert.equal(doorRows[0].edgesHeight, 0);
  assert.equal(doorRows[0].edgesWidth, 1);
  const quoted = result.costingInput.edge.segments.reduce((sum, s) => sum + s.lengthM, 0);
  assert.equal(list.edgeMetres, quoted);
});

test('a piece whose height is as wide as the panel is unplaced with handle_both_sides', () => {
  // The first measure goes across the panel, the second along the handle.
  const pieces = [
    { id: 'wide', name: 'Wide', height: 207, width: 50, quantity: 1, material: 'mdf' },
    { id: 'tall', name: 'Tall', height: 40, width: 300, quantity: 1, material: 'mdf' },
    { id: 'ok', name: 'Ok', height: 50, width: 40, quantity: 1, material: 'mdf' },
  ];
  const result = optimizeCutting2D(pieces, [HANDLE], OPTIONS);
  assert.equal(result.placedPieces.length, 1);
  const wide = result.unplacedPieces.find((u) => u.id === 'wide_0');
  assert.equal(wide.unplacedReasonCode, 'handle_both_sides');
  assert.equal(wide.unplacedReason, 'Sa hauteur est aussi grande ou plus grande que la largeur du panneau : elle toucherait les deux poignées. Si la poignée est sur le grand côté, écrivez cette mesure en second.');
  const tall = result.unplacedPieces.find((u) => u.id === 'tall_0');
  assert.equal(tall.unplacedReasonCode, 'oversize');
  // A piece with a handle lies one way only: no « même pivotée ».
  assert.equal(tall.unplacedReason, 'Sa largeur, qui longe la poignée, est plus longue que le panneau en stock. Augmentez les dimensions du panneau.');
});

test('kerf and margin: pieces stay inside the margin, against a handle edge, offcuts inside the sheet', () => {
  const sheet = { ...HANDLE, kerf: 0.4, margin: 1 };
  const result = optimizeCutting2D(MIXED, [sheet], OPTIONS);
  assert.equal(result.unplacedPieces.length, 0);
  assert.ok(result.placedPieces.length > 0);
  for (const p of result.placedPieces) {
    assert.ok(p.y >= 1 - 1e-9, `${p.pieceId}: y ${p.y} >= 1`);
    assert.ok(p.y + p.height <= sheet.height - 1 + 1e-9, `${p.pieceId}: bottom within margin`);
    assert.ok(Math.abs(p.x) < 1e-9 || Math.abs(p.x + p.width - sheet.width) < 1e-9, `${p.pieceId}: against a handle edge`);
  }
  assert.ok(result.offcuts.length > 0);
  for (const o of result.offcuts) {
    assert.ok(o.x >= -1e-9 && o.y >= -1e-9, `${o.id}: origin inside the sheet`);
    assert.ok(o.x + o.width <= sheet.width + 1e-9, `${o.id}: right edge inside the sheet`);
    assert.ok(o.y + o.height <= sheet.height + 1e-9, `${o.id}: bottom edge inside the sheet`);
  }
});

test('singleSheetOnly with too many pieces leaves the rest unplaced without a reason code', () => {
  const pieces = [{ id: 'box', name: 'Box', height: 100, width: 100, quantity: 12, material: 'mdf' }];
  const result = optimizeCutting2D(pieces, [HANDLE], { ...OPTIONS, singleSheetOnly: true });
  assert.equal(result.sheetsUsed, 1);
  assert.equal(result.placedPieces.length, 4);
  assert.ok(result.placedPieces.every((p) => p.handleSide), 'laid out by the handle panel path');
  assert.equal(result.unplacedPieces.length, 8);
  for (const u of result.unplacedPieces) {
    assert.equal(u.unplacedReasonCode, undefined);
    assert.equal(u.unplacedReason, undefined);
  }
});

// « Séparer les matériaux »: a plain panel refuses a piece of another
// material; a handle panel does the same, before laying out the rest.
const GLASS_AND_MDF = [
  { id: 'glass', name: 'Glass', height: 60, width: 40, quantity: 1, material: 'verre' },
  { id: 'door', name: 'Door', height: 100, width: 45, quantity: 2, material: 'mdf' },
  { id: 'side', name: 'Side', height: 70, width: 50, quantity: 1 },
];

test('materials kept apart: a piece of another material is unplaced no_matching_stock, the rest on the handles', () => {
  const result = optimizeCutting2D(GLASS_AND_MDF, [HANDLE], { ...OPTIONS, considerMaterial: true, defaultMaterial: 'mdf' });
  assert.equal(result.unplacedPieces.length, 1);
  const [glass] = result.unplacedPieces;
  assert.equal(glass.id, 'glass_0');
  assert.equal(glass.unplacedReasonCode, 'no_matching_stock');
  assert.equal(glass.unplacedReason, 'Aucun panneau en stock ne correspond au matériau de cette pièce.');
  // The MDF pieces (the one without a material takes the default) are laid against the handles.
  assert.deepEqual(result.placedPieces.map((p) => p.pieceId).sort(), ['door_0', 'door_1', 'side_0']);
  assert.ok(result.placedPieces.every((p) => p.handleSide), 'laid out by the handle panel path');
  assert.deepEqual(result.placedPieces.map((p) => p.pieceNumber), [1, 2, 3]);
});

test('materials not kept apart: the glass piece is laid on the handle panel as before', () => {
  const result = optimizeCutting2D(GLASS_AND_MDF, [HANDLE], { ...OPTIONS, defaultMaterial: 'mdf' });
  assert.equal(result.unplacedPieces.length, 0);
  assert.equal(result.placedPieces.length, 4);
  assert.ok(result.placedPieces.every((p) => p.handleSide));
});

// Captured from the optimizer before the handle panel existed (commit
// 59770e5, 2026-12-02): pieceId, pieceNumber, sheetIndex, x, y, width,
// height, rotated, grain, edges, whether `handleSide` is present.
const PLAIN_CASES = [
  {
    name: 'mixed pieces with quantities',
    pieces: MIXED,
    sheet: PANEL,
    expected: {
      sheetsUsed: 1, totalLinearCutMeters: 12, offcuts: 3, cuts: [11],
      placed: [
        ['door_0', 1, 0, 0, 0, 45, 120, false, null, '{"left":true,"right":true,"color":"white"}', false],
        ['door_1', 2, 0, 0, 120, 45, 120, false, null, '{"left":true,"right":true,"color":"white"}', false],
        ['shelf_0', 3, 0, 45, 0, 40, 90, true, null, null, false],
        ['shelf_1', 4, 0, 45, 90, 40, 90, true, null, null, false],
        ['shelf_2', 5, 0, 45, 180, 40, 90, true, null, null, false],
        ['side_0', 6, 0, 85, 0, 50, 70, false, null, null, false],
        ['side_1', 7, 0, 85, 70, 50, 70, false, null, null, false],
        ['side_2', 8, 0, 85, 140, 50, 70, false, null, null, false],
        ['side_3', 9, 0, 85, 210, 50, 70, false, null, null, false],
      ],
      unplaced: [],
    },
  },
  {
    name: 'grained panel, one piece freed and one across the grain',
    pieces: [
      { id: 'a', height: 100, width: 60, quantity: 2, material: 'mdf' },
      { id: 'free', height: 60, width: 120, quantity: 1, material: 'mdf', grain: 'none' },
      { id: 'across', height: 60, width: 120, quantity: 1, material: 'mdf', grain: 'horizontal' },
    ],
    sheet: { ...PANEL, hasGrain: true, grainOrientation: 'vertical' },
    expected: {
      sheetsUsed: 1, totalLinearCutMeters: 8, offcuts: 3, cuts: [6],
      placed: [
        ['across_0', 1, 0, 0, 0, 60, 120, false, 'vertical', null, false],
        ['free_0', 2, 0, 0, 120, 60, 120, true, null, null, false],
        ['a_0', 3, 0, 60, 0, 60, 100, false, 'vertical', null, false],
        ['a_1', 4, 0, 60, 100, 60, 100, false, 'vertical', null, false],
      ],
      unplaced: [],
    },
  },
  {
    name: 'margin and kerf over two panels, one piece too tall',
    pieces: [
      { id: 'tall', height: 200, width: 60, quantity: 6, material: 'mdf' },
      { id: 'small', height: 35.5, width: 42, quantity: 5, material: 'mdf' },
      { id: 'huge', height: 300, width: 250, quantity: 1, material: 'mdf' },
    ],
    sheet: { ...PANEL, kerf: 0.4, margin: 1, quantity: 3 },
    expected: {
      sheetsUsed: 2, totalLinearCutMeters: 21.5, offcuts: 9, cuts: [13, 5],
      placed: [
        ['tall_0', 1, 0, 1, 1, 200, 60, true, null, null, false],
        ['tall_1', 2, 0, 1, 61.4, 200, 60, true, null, null, false],
        ['tall_2', 3, 0, 1, 121.80000000000001, 200, 60, true, null, null, false],
        ['tall_3', 4, 0, 1, 182.20000000000002, 200, 60, true, null, null, false],
        ['small_0', 5, 0, 1, 242.60000000000002, 42, 35.5, false, null, null, false],
        ['small_1', 6, 0, 43.4, 242.60000000000002, 42, 35.5, false, null, null, false],
        ['small_2', 7, 0, 85.80000000000001, 242.60000000000002, 42, 35.5, false, null, null, false],
        ['small_3', 8, 0, 128.20000000000002, 242.60000000000002, 42, 35.5, false, null, null, false],
        ['tall_4', 9, 1, 1, 1, 60, 200, false, null, null, false],
        ['tall_5', 10, 1, 61.4, 1, 60, 200, false, null, null, false],
        ['small_4', 11, 1, 1, 201.4, 42, 35.5, false, null, null, false],
      ],
      unplaced: [['huge_0', null]],
    },
  },
];

function planShape(result) {
  return {
    sheetsUsed: result.sheetsUsed,
    totalLinearCutMeters: result.totalLinearCutMeters,
    offcuts: result.offcuts.length,
    cuts: result.sheets.map((s) => s.cuts.length),
    placed: result.placedPieces.map((p) => [
      p.pieceId, p.pieceNumber, p.sheetIndex, p.x, p.y, p.width, p.height, p.rotated,
      p.grain ?? null, p.edges ? JSON.stringify(p.edges) : null, 'handleSide' in p,
    ]),
    unplaced: result.unplacedPieces.map((u) => [u.id, u.unplacedReasonCode ?? null]),
  };
}

test('a plain panel plan is unchanged', () => {
  for (const c of PLAIN_CASES) {
    const result = optimizeCutting2D(c.pieces, [c.sheet], OPTIONS);
    assert.deepEqual(planShape(result), c.expected, c.name);
  }
});
