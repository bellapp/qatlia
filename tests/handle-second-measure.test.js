const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');

// Panneau à poignée J: the handle of a piece is on its SECOND measure (owner,
// 2026-12-03, from a client's measure sheet). Pieces are written height ×
// width; the client draws the chants as a U whose open side is the handle, a
// width side. So a piece with a handle lies with its width against the profile
// (turned a quarter from the first version), the handle is one of its two
// width sides (top/bottom, never banded), the other width side is banded when
// either was marked, and the height sides (left/right) stay as read.
// Ordinary panels, pieces without a handle and saved plans are unchanged.

const ROOT = path.resolve(__dirname, '..');
const load = (rel) => loadTsModule(path.join(ROOT, rel));
const { optimizeCutting2D, bandedLengthM } = load('src/lib/cutting/binpacking.ts');
const { handleSideEdges } = load('src/lib/cutting/handle-panel.ts');
const { edgeLines, edgeSidesOnPlan } = load('src/lib/cutting/edge-lines.ts');
const { uncountedEdgeMetres } = load('src/lib/uncounted-edges.ts');
const { buildPieceList } = load('src/lib/exports/piece-list.ts');
const PLAIN_BEFORE = require('./fixtures/handle-second-measure-plain-before.json');

const EPS = 1e-6;
const OPTIONS = { considerMaterial: false, grainDirection: false };
// The client's Alvic J panel: 2750 x 1201 mm, 4 mm blade.
const J = { height: 275, width: 120.1, kerf: 0.4, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true };

// ⊓ on the doors, ⊔ on the drawers: read by the photo as 2 chants along the
// height and 1 along the width.
const U = { left: true, right: true, top: true, bottom: false, color: 'white' };
const handlePiece = (id, height, width, quantity) => ({ id, name: id, height, width, quantity, material: 'mdf', edges: { ...U } });
const CLIENT = [
  handlePiece('door', 86.6, 60.7, 2),
  handlePiece('door575', 86.6, 57.5, 1),
  handlePiece('filler', 86.6, 17, 1),
  handlePiece('wall', 69.6, 32.1, 2),
  handlePiece('drawer552', 55.2, 59.4, 1),
  handlePiece('drawer446', 44.6, 59.4, 1),
  handlePiece('drawer345', 34.5, 59.4, 4),
  { id: 'side', name: 'side', height: 161, width: 61, quantity: 1, material: 'mdf', noHandle: true, edges: { left: true, right: true, top: true, bottom: true, color: 'white' } },
  { id: 'plinth', name: 'plinth', height: 7, width: 263.2, quantity: 1, material: 'mdf', noHandle: true, edges: { left: false, right: false, top: true, bottom: false, color: 'white' } },
  { id: 'strip', name: 'strip', height: 70, width: 7, quantity: 2, material: 'mdf', noHandle: true, edges: { left: true, right: false, top: true, bottom: true, color: 'white' } },
  { id: 'shelf', name: 'shelf', height: 65, width: 35, quantity: 1, material: 'mdf', noHandle: true, edges: { left: false, right: false, top: true, bottom: true, color: 'white' } },
];
const HANDLE_COUNT = 12;
const NO_HANDLE_COUNT = 5;

function placed(result, id) {
  return result.placedPieces.filter((p) => String(p.pieceId).startsWith(`${id}_`));
}

function isHandle(p) {
  return !CLIENT[p.originalIndex].noHandle;
}

function overlaps(a, b) {
  return a.x < b.x + b.width - EPS && b.x < a.x + a.width - EPS && a.y < b.y + b.height - EPS && b.y < a.y + a.height - EPS;
}

function touchesProfile(p, sheet) {
  if (p.handleSide === 'left') return Math.abs(p.x) < EPS;
  if (p.handleSide === 'right') return Math.abs(p.x + p.width - sheet.width) < EPS;
  return false;
}

/** The plan side the handle is on, and the one opposite it. */
const OPPOSITE = { left: 'right', right: 'left' };

const clientPlan = () => optimizeCutting2D(CLIENT, [J], OPTIONS);

test('client sheet: every handle piece lies turned, its width along the profile, against its handleSide', () => {
  const result = clientPlan();
  assert.equal(result.unplacedPieces.length, 0);
  assert.equal(result.placedPieces.length, HANDLE_COUNT + NO_HANDLE_COUNT);
  const handles = result.placedPieces.filter(isHandle);
  assert.equal(handles.length, HANDLE_COUNT);
  for (const p of handles) {
    assert.equal(p.rotated, true, `${p.pieceId}: turned`);
    assert.equal(p.width, p.originalHeight, `${p.pieceId}: first measure across the sheet`);
    assert.equal(p.height, p.originalWidth, `${p.pieceId}: second measure along the profile`);
    assert.ok(p.handleSide === 'left' || p.handleSide === 'right', p.pieceId);
    assert.ok(touchesProfile(p, J), `${p.pieceId}: against the ${p.handleSide} profile`);
  }
  // The 86.6 × 60.7 doors: 86.6 across, 60.7 along the handle.
  for (const door of placed(result, 'door')) {
    assert.equal(door.width, 86.6);
    assert.equal(door.height, 60.7);
  }
});

test('client sheet: a ⊓ handle piece is banded on 3 sides, never on the handle', () => {
  const result = clientPlan();
  for (const p of result.placedPieces.filter(isHandle)) {
    assert.equal(p.edges.left, true, `${p.pieceId}: height side kept`);
    assert.equal(p.edges.right, true, `${p.pieceId}: height side kept`);
    assert.equal(p.edges.top !== p.edges.bottom, true, `${p.pieceId}: exactly one width side`);
    assert.equal(p.edges.color, 'white');
    // As drawn: nothing on the profile side, a chant on the other three.
    const sides = edgeSidesOnPlan(p);
    assert.equal(sides[p.handleSide], false, `${p.pieceId}: no chant against the profile`);
    assert.equal(sides[OPPOSITE[p.handleSide]], true, `${p.pieceId}: chant on the width side opposite the handle`);
    assert.equal(sides.top && sides.bottom, true, `${p.pieceId}: both height sides`);
    const expected = (2 * p.originalHeight + p.originalWidth) / 100;
    assert.ok(Math.abs(bandedLengthM(p) - expected) < 1e-9, `${p.pieceId}: ${bandedLengthM(p)} m, expected ${expected}`);
  }
  const [door] = placed(result, 'door');
  assert.ok(Math.abs(bandedLengthM(door) - (2 * 86.6 + 60.7) / 100) < 1e-9);
  // The quote, the piece list and the uncounted metres agree.
  const quoted = result.costingInput.edge.segments.reduce((sum, s) => sum + s.lengthM, 0);
  const expectedTotal = result.placedPieces.reduce((sum, p) => sum + bandedLengthM(p), 0);
  assert.ok(Math.abs(quoted - expectedTotal) < 1e-9, `quoted ${quoted}, expected ${expectedTotal}`);
  assert.equal(uncountedEdgeMetres(result), 0);
  const list = buildPieceList(result.placedPieces);
  assert.ok(Math.abs(list.edgeMetres - quoted) < 1e-9);
  const doorRow = list.rows.find((r) => r.name === 'door');
  assert.deepEqual([doorRow.height, doorRow.width, doorRow.quantity, doorRow.edgesHeight, doorRow.edgesWidth], [86.6, 60.7, 2, 2, 1]);
});

test('edges on a handle piece: □ gives 3, the width side alone gives 1, a height side alone stays', () => {
  const run = (edges) => {
    const result = optimizeCutting2D([{ id: 'a', name: 'a', height: 86.6, width: 60.7, quantity: 2, material: 'mdf', edges }], [J], OPTIONS);
    assert.equal(result.placedPieces.length, 2);
    return result.placedPieces;
  };
  for (const p of run({ left: true, right: true, top: true, bottom: true })) {
    const sides = edgeSidesOnPlan(p);
    assert.equal(sides[p.handleSide], false, p.pieceId);
    assert.equal([sides.top, sides.right, sides.bottom, sides.left].filter(Boolean).length, 3, `${p.pieceId}: □ → 3`);
    assert.equal(p.edges.left && p.edges.right, true);
  }
  for (const p of run({ top: true })) {
    // The height sides stay as read: not marked, not banded.
    assert.equal(p.edges.left, undefined);
    assert.equal(p.edges.right, undefined);
    assert.equal(p.edges.top !== p.edges.bottom, true, `${p.pieceId}: one width side`);
    const sides = edgeSidesOnPlan(p);
    assert.deepEqual(
      Object.keys(sides).filter((k) => sides[k]),
      [OPPOSITE[p.handleSide]],
      `${p.pieceId}: the one chant is on the free width side`,
    );
    assert.ok(Math.abs(bandedLengthM(p) - 0.607) < 1e-9);
  }
  for (const p of run({ left: true })) {
    assert.equal(p.edges.left, true, p.pieceId);
    assert.equal(p.edges.right, undefined, p.pieceId);
    assert.equal(p.edges.top, false, p.pieceId);
    assert.equal(p.edges.bottom, false, p.pieceId);
    assert.ok(Math.abs(bandedLengthM(p) - 0.866) < 1e-9);
  }
  // Nothing marked: nothing banded.
  for (const p of run(undefined)) assert.equal(p.edges, undefined);
});

test('handleSideEdges: the handle is the width side against the profile, the height sides stay', () => {
  // A turned piece: its bottom lies against the left profile, its top against the right one.
  assert.deepEqual(handleSideEdges({ left: true, right: true, top: true }, 'left'), { left: true, right: true, top: true, bottom: false });
  assert.deepEqual(handleSideEdges({ left: true, right: true, top: true }, 'right'), { left: true, right: true, top: false, bottom: true });
  assert.deepEqual(handleSideEdges({ bottom: true }, 'left'), { top: true, bottom: false });
  assert.deepEqual(handleSideEdges({ top: true, bottom: true, color: 'white', pricePerM: 8 }, 'right'), { top: false, bottom: true, color: 'white', pricePerM: 8 });
  assert.deepEqual(handleSideEdges({ left: true }, 'left'), { left: true, top: false, bottom: false });
  assert.deepEqual(handleSideEdges({ right: true }, 'right'), { right: true, top: false, bottom: false });
  assert.equal(handleSideEdges(undefined, 'left'), undefined);
});

test('client sheet: no overlap, handle pieces only on the profiles, the rest never on one', () => {
  const result = clientPlan();
  const p = result.handleProfileWidth;
  assert.equal(p, 3);
  for (const sheet of result.sheets) {
    for (let i = 0; i < sheet.pieces.length; i += 1) {
      const a = sheet.pieces[i];
      assert.ok(a.x >= -EPS && a.x + a.width <= J.width + EPS, `${a.pieceId}: inside the width`);
      assert.ok(a.y >= -EPS && a.y + a.height <= J.height + EPS, `${a.pieceId}: inside the height`);
      for (let j = i + 1; j < sheet.pieces.length; j += 1) {
        assert.equal(overlaps(a, sheet.pieces[j]), false, `${a.pieceId} overlaps ${sheet.pieces[j].pieceId}`);
      }
      if (isHandle(a)) {
        assert.ok(touchesProfile(a, J), `${a.pieceId}: never in the middle of the sheet`);
      } else {
        assert.ok(a.x >= p - EPS && a.x + a.width <= J.width - p + EPS, `${a.pieceId}: out of the profiles`);
        assert.equal('handleSide' in a, false, a.pieceId);
      }
    }
  }
  // The pieces without a handle keep their chants and their own rules.
  const [side] = placed(result, 'side');
  assert.deepEqual(side.edges, CLIENT[7].edges);
  const [plinth] = placed(result, 'plinth');
  assert.equal(plinth.height, 263.2, 'the plinth turns, as before');
  assert.equal(plinth.rotated, true);
});

test('a 200 x 45 column door is refused with the way out; written 45 x 200 it is placed along the handle', () => {
  const refused = optimizeCutting2D([{ id: 'col', name: 'col', height: 200, width: 45, quantity: 1, material: 'mdf' }], [J], OPTIONS);
  assert.equal(refused.placedPieces.length, 0);
  const [col] = refused.unplacedPieces;
  assert.equal(col.unplacedReasonCode, 'handle_both_sides');
  assert.match(col.unplacedReason, /Si la poignée est sur le grand côté, écrivez cette mesure en second\.$/);
  assert.deepEqual([col.height, col.width], [200, 45]);

  const fixed = optimizeCutting2D([{ id: 'col', name: 'col', height: 45, width: 200, quantity: 1, material: 'mdf' }], [J], OPTIONS);
  assert.equal(fixed.unplacedPieces.length, 0);
  const [door] = fixed.placedPieces;
  assert.equal(door.rotated, true);
  assert.equal(door.width, 45, 'first measure across the sheet');
  assert.equal(door.height, 200, 'second measure along the profile');
  assert.ok(touchesProfile(door, J), 'against the profile');
});

test('too wide for the J panel is now the first measure; a long second measure fits', () => {
  const pieces = [
    { id: 'deep', name: 'deep', height: 120.1, width: 40, quantity: 1, material: 'mdf', edges: { ...U } },
    { id: 'long', name: 'long', height: 40, width: 125, quantity: 1, material: 'mdf' },
    { id: 'tall', name: 'tall', height: 50, width: 280, quantity: 1, material: 'mdf' },
  ];
  const result = optimizeCutting2D(pieces, [J], OPTIONS);
  const [deep] = result.unplacedPieces.filter((u) => u.id === 'deep_0');
  assert.ok(deep, 'a first measure as wide as the panel is unplaced');
  assert.equal(deep.unplacedReasonCode, 'handle_both_sides');
  assert.match(deep.unplacedReason, /hauteur/i);
  assert.match(deep.unplacedReason, /deux poignées/);
  // Unplaced pieces say their own size, not the size they would have been laid at.
  assert.equal(deep.height, 120.1);
  assert.equal(deep.width, 40);
  assert.deepEqual(deep.edges, U);

  const [long] = placed(result, 'long');
  assert.ok(long, 'a second measure wider than the panel lies along the profile');
  assert.equal(long.width, 40);
  assert.equal(long.height, 125);
  assert.equal(long.rotated, true);

  const [tall] = result.unplacedPieces.filter((u) => u.id === 'tall_0');
  assert.ok(tall, 'a second measure longer than the panel is unplaced');
  assert.equal(tall.unplacedReasonCode, 'oversize');
  assert.doesNotMatch(tall.unplacedReason, /pivotée/);
  assert.equal(tall.height, 50);
  assert.equal(tall.width, 280);

  // Out of stock (materials kept apart) or out of room: the size as read too.
  const kept = optimizeCutting2D(
    [{ id: 'glass', name: 'glass', height: 60, width: 40, quantity: 1, material: 'verre' }, { id: 'box', name: 'box', height: 100, width: 50, quantity: 12, material: 'mdf' }],
    [J], { ...OPTIONS, considerMaterial: true, defaultMaterial: 'mdf', singleSheetOnly: true },
  );
  const glass = kept.unplacedPieces.find((u) => u.id === 'glass_0');
  assert.equal(glass.unplacedReasonCode, 'no_matching_stock');
  assert.deepEqual([glass.height, glass.width], [60, 40]);
  const noRoom = kept.unplacedPieces.filter((u) => String(u.id).startsWith('box_'));
  assert.ok(noRoom.length > 0);
  for (const u of noRoom) {
    assert.equal(u.unplacedReasonCode, undefined);
    assert.deepEqual([u.height, u.width], [100, 50]);
  }
});

test('ordinary panel: the client sheet gives the very plan it gave before this change', () => {
  assert.ok(PLAIN_BEFORE.cases.length >= 3);
  for (const c of PLAIN_BEFORE.cases) {
    assert.equal(c.sheet.hasHandleProfile, undefined, c.name);
    assert.deepEqual(c.pieces, CLIENT, `${c.name}: same pieces as this test`);
    const result = JSON.parse(JSON.stringify(optimizeCutting2D(c.pieces, [c.sheet], c.options)));
    assert.deepEqual(result, c.result, c.name);
  }
});

// --- Screen and PDF ----------------------------------------------------

const PAGE = fs.readFileSync(path.join(ROOT, 'src/app/(site)/atelier/page.tsx'), 'utf8');
// The PDF's drawing lives in cut-plan-pdf.ts since 20/12/2026.
const PDF_ROUTE = fs.readFileSync(path.join(ROOT, 'src/lib/exports/cut-plan-pdf.ts'), 'utf8');

test('screen: the chants and the handle strip are drawn from the placed piece', () => {
  // The chants through edgeLines (the PDF and the WhatsApp picture too), the
  // strip from handleSide in sheet coordinates.
  assert.match(PAGE, /edgeLines\(p\)/);
  assert.match(PAGE, /x=\{p\.handleSide === 'left' \? p\.x : p\.x \+ p\.width - HANDLE_STRIP_CM\} y=\{p\.y\} width=\{HANDLE_STRIP_CM\} height=\{p\.height\}/);
  assert.match(PDF_ROUTE, /edgeLines\(p, EDGE_INSET_PDF_CM\)/);
  assert.match(PDF_ROUTE, /doc\.rect\(p\.handleSide === 'left' \? px : px \+ pw - stripW, py, stripW, ph, 'F'\)/);

  // On the computed client plan: no chant line on the profile side of a handle piece.
  const result = clientPlan();
  for (const p of result.placedPieces.filter(isHandle)) {
    const lines = edgeLines(p);
    const profileX = p.handleSide === 'left' ? p.x : p.x + p.width;
    const vertical = lines.filter((l) => Math.abs(l.x1 - l.x2) < EPS);
    assert.equal(vertical.length, 1, `${p.pieceId}: one chant along the profile direction`);
    const inset = Math.min(1, Math.min(p.width, p.height) * 0.12);
    assert.ok(Math.abs(Math.abs(vertical[0].x1 - profileX) - (p.width - inset)) < EPS, `${p.pieceId}: on the far side from the profile`);
    assert.equal(lines.length, 3, `${p.pieceId}: three chants`);
  }
});

// The PDF, read back: dashed segments (the chants), the piece rectangle and the strips.
function sheetOf(extra = {}) {
  return { width: 120.1, height: 275, kerf: 0.4, margin: 0, ...extra };
}

function routeWith(t) {
  t.after(restoreStubs);
  stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => null });
  return load('src/app/api/export-pdf/route.ts').POST;
}

async function pdfOf(POST, result, sheet = sheetOf({ hasHandleProfile: true, handleProfileWidth: 3 })) {
  const res = await POST(new Request('http://localhost/api/export-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectName: 'Projet J', material: 'mdf', sheet, result }),
  }));
  assert.equal(res.status, 200);
  return Buffer.from(await res.arrayBuffer()).toString('latin1');
}

function resultOf(placedPieces, extra = {}) {
  return { sheetsUsed: 1, wastePercentage: 10, totalAreaUsed: 1, totalAreaAvailable: 3.3, offcuts: [], placedPieces, ...extra };
}

/** The content stream of the schema page: from its sheet title to the end of the page. */
function schemaPage(raw) {
  const start = raw.indexOf('(1/1 -- MDF -- ');
  assert.ok(start > 0, 'the schema page is drawn');
  return raw.slice(start, raw.indexOf('endstream', start));
}

/** Segments (« x y m », « x y l », « S ») drawn while a dash pattern is on: the chants. */
function dashedSegments(raw) {
  const out = [];
  let dashed = false;
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const dash = /^\[([^\]]*)\] [\d.]+ d$/.exec(lines[i]);
    if (dash) { dashed = dash[1].trim().length > 0; continue; }
    const from = /^(-?[\d.]+) (-?[\d.]+) m$/.exec(lines[i]);
    const to = /^(-?[\d.]+) (-?[\d.]+) l$/.exec(lines[i + 1] || '');
    if (from && to && dashed) out.push([...from.slice(1), ...to.slice(1)].map(Number));
  }
  return out;
}

/** Rectangles filled and stroked (« re » then « B »): the sheet, then each piece. */
function strokedRects(raw) {
  return [...raw.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re\nB\n/g)].map((m) => m.slice(1, 5).map(Number));
}

function pieceRects(raw) {
  const rects = strokedRects(raw);
  const area = ([, , w, h]) => Math.abs(w * h);
  const sheetArea = Math.max(...rects.map(area));
  return rects.filter((r) => area(r) < sheetArea);
}

/** Plain filled rectangles (« re » then « f »): sheet profiles and piece strips. */
function filledRects(raw) {
  return [...raw.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re\nf\n/g)].map((m) => m.slice(1, 5).map(Number));
}

/** Where a one-piece PDF draws the piece's vertical chants and its strip, relative to the piece. */
function readBack(pdf) {
  const raw = schemaPage(pdf);
  const rects = pieceRects(raw);
  assert.equal(rects.length, 1, 'one piece drawn');
  const span = ([x, y, w, h]) => ({ left: Math.min(x, x + w), right: Math.max(x, x + w), low: Math.min(y, y + h), high: Math.max(y, y + h) });
  const piece = span(rects[0]);
  const inside = (x, y) => x >= piece.left - 0.01 && x <= piece.right + 0.01 && y >= piece.low - 0.01 && y <= piece.high + 0.01;
  // The chants of the piece (the legend's dash, on the header line, is not one).
  const chants = dashedSegments(raw).filter(([x1, y1, x2, y2]) => inside(x1, y1) && inside(x2, y2));
  const verticalChants = chants
    .filter(([x1, , x2]) => Math.abs(x1 - x2) < 0.01)
    .map(([x1]) => (x1 - piece.left < piece.right - x1 ? 'left' : 'right'));
  const horizontalChants = chants.filter(([, y1, , y2]) => Math.abs(y1 - y2) < 0.01).length;
  // The strip: as tall as the piece, against one of its sides.
  const strips = filledRects(raw)
    .map(span)
    .filter((r) => Math.abs(r.low - piece.low) < 0.01 && Math.abs(r.high - piece.high) < 0.01)
    .filter((r) => r.left >= piece.left - 0.01 && r.right <= piece.right + 0.01)
    .map((r) => (Math.abs(r.left - piece.left) < 0.01 ? 'left' : Math.abs(r.right - piece.right) < 0.01 ? 'right' : 'middle'));
  return { verticalChants, horizontalChants, strips };
}

test('PDF: a turned handle piece has no chant on its handle side, its strip against the profile', async (t) => {
  const POST = routeWith(t);
  const result = clientPlan();
  for (const side of ['left', 'right']) {
    const p = result.placedPieces.find((x) => isHandle(x) && x.handleSide === side && x.originalWidth !== x.originalHeight);
    assert.ok(p, `a piece in the ${side} band`);
    const one = { ...p, sheetIndex: 0 };
    const raw = await pdfOf(POST, resultOf([one], { handleProfileWidth: 3 }));
    const read = readBack(raw);
    assert.deepEqual(read.verticalChants, [OPPOSITE[side]], `${side} band: the vertical chant is away from the profile`);
    assert.equal(read.horizontalChants, 2, `${side} band: both height sides`);
    assert.deepEqual(read.strips, [side], `${side} band: the strip is against the profile`);
  }
});

// A plan saved before this change: pieces not turned, first measure along the
// profile, one long side banded. It is drawn from its stored data, as before.
const OLD_PLAN = [
  { pieceNumber: 1, name: 'A', sheetIndex: 0, x: 0, y: 0, width: 60.7, height: 86.6, rotated: false, originalWidth: 60.7, originalHeight: 86.6, handleSide: 'left', edges: { left: false, right: true, top: true } },
];
const OLD_PLAN_RIGHT = [
  { ...OLD_PLAN[0], x: 120.1 - 60.7, handleSide: 'right', edges: { left: true, right: false, top: true } },
];

test('an old saved plan still draws as before on screen and in the PDF', async (t) => {
  // Screen (and WhatsApp): the stored left/right chants, not turned.
  assert.deepEqual(edgeSidesOnPlan(OLD_PLAN[0]), { top: true, right: true, bottom: false, left: false });
  assert.deepEqual(edgeSidesOnPlan(OLD_PLAN_RIGHT[0]), { top: true, right: false, bottom: false, left: true });
  assert.deepEqual(edgeLines(OLD_PLAN[0]), [
    { x1: 1, y1: 1, x2: 59.7, y2: 1 },
    { x1: 59.7, y1: 1, x2: 59.7, y2: 85.6 },
  ]);
  // Its price is counted from its stored chants: 86.6 + 60.7.
  assert.ok(Math.abs(bandedLengthM(OLD_PLAN[0]) - 1.473) < 1e-9);

  const POST = routeWith(t);
  const left = readBack(await pdfOf(POST, resultOf(OLD_PLAN)));
  assert.deepEqual(left, { verticalChants: ['right'], horizontalChants: 1, strips: ['left'] });
  const right = readBack(await pdfOf(POST, resultOf(OLD_PLAN_RIGHT)));
  assert.deepEqual(right, { verticalChants: ['left'], horizontalChants: 1, strips: ['right'] });
});
