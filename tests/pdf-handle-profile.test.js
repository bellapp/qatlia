const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');

// « Panneau à poignée intégrée (J) » in the cut-plan PDF: a mention above the
// drawing, the two profiled sheet edges, and a strip on each piece's own edge.
// A plain panel's PDF must stay exactly what it was.

const MENTION = 'Panneau à poignée J';
// RGB (51, 65, 85) as jsPDF writes a fill colour: two decimals.
const DARK_GREY_FILL = /0\.2 0\.25 0\.33 rg/;
// The sheet title of the schema page (header text, dimension in cm).
const TITLE_RE = '1/1 -- MDF -- 122\\.0 × 244\\.0 cm -- Exemplaire unique';

function sheetOf(extra = {}) {
  return { width: 122, height: 244, kerf: 0.3, margin: 0, ...extra };
}

function resultOf(placedPieces) {
  return {
    sheetsUsed: 1,
    wastePercentage: 10,
    totalAreaUsed: 2.5,
    totalAreaAvailable: 2.97,
    offcuts: [],
    placedPieces,
  };
}

const PLAIN_PIECES = [
  { pieceNumber: 1, name: 'A', sheetIndex: 0, width: 60, height: 100, rotated: false, x: 0, y: 0 },
  { pieceNumber: 2, name: 'B', sheetIndex: 0, width: 50, height: 80, rotated: false, x: 72, y: 0 },
];
const HANDLE_PIECES = [
  { ...PLAIN_PIECES[0], handleSide: 'left' },
  { ...PLAIN_PIECES[1], x: 72, handleSide: 'right' },
];

function body(overrides = {}) {
  return { projectName: 'Projet Poignee', material: 'mdf', sheet: sheetOf(), result: resultOf(PLAIN_PIECES), ...overrides };
}

function makeRequest(b) {
  return new Request('http://localhost/api/export-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
}

function routeWith(t) {
  t.after(restoreStubs);
  stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => null });
  return loadTsModule('src/app/api/export-pdf/route.ts').POST;
}

async function pdfOf(POST, b) {
  const res = await POST(makeRequest(b));
  assert.equal(res.status, 200);
  return Buffer.from(await res.arrayBuffer()).toString('latin1');
}

/** The PDF with the volatile parts (creation date, ids) blanked, to compare two exports. */
function stable(raw) {
  return raw.replace(/\/CreationDate \([^)]*\)/g, '').replace(/\/ID \[[^\]]*\]/g, '').replace(/D:\d{14}[^)]*/g, '');
}

// y (pt from the bottom) and x of the first text run drawn with `text`.
function runOf(raw, text) {
  const match = new RegExp(String.raw`([\d.]+) ([\d.]+) Td\s*\(${text}\) Tj`).exec(raw);
  assert.ok(match, `"${text}" must be drawn`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

test('the schema keeps hasHandleProfile on the sheet and handleSide on a placed piece', () => {
  const { ExportSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');
  const parsed = ExportSchema.parse(body({ sheet: sheetOf({ hasHandleProfile: true }), result: resultOf(HANDLE_PIECES) }));
  assert.equal(parsed.sheet.hasHandleProfile, true);
  assert.deepEqual(parsed.result.placedPieces.map((p) => p.handleSide), ['left', 'right']);
});

test('the schema leaves both fields absent on a plain panel, and reads a damaged handleSide as none', () => {
  const { ExportSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');
  const plain = ExportSchema.parse(body());
  assert.equal(plain.sheet.hasHandleProfile, undefined);
  assert.equal(plain.result.placedPieces[0].handleSide, undefined);
  const damaged = ExportSchema.parse(body({ result: resultOf([{ ...PLAIN_PIECES[0], handleSide: 'top' }]) }));
  assert.equal(damaged.result.placedPieces[0].handleSide, undefined);
});

test('the mention exists in fr, en and ar', () => {
  const { pdfCatalogs } = loadTsModule('src/lib/exports/pdf-catalog.ts');
  assert.equal(pdfCatalogs.fr.schema.handleProfileLabel, MENTION);
  assert.equal(pdfCatalogs.en.schema.handleProfileLabel, 'J-handle panel');
  assert.match(pdfCatalogs.ar.schema.handleProfileLabel, /[؀-ۿ]/);
});

test('a handle panel PDF carries the mention; a plain one does not', async (t) => {
  const POST = routeWith(t);
  const withHandle = await pdfOf(POST, body({ sheet: sheetOf({ hasHandleProfile: true }), result: resultOf(HANDLE_PIECES) }));
  assert.ok(withHandle.includes(MENTION));
  const plain = await pdfOf(POST, body());
  assert.ok(!plain.includes(MENTION));
});

test('the mention is in English in an en export', async (t) => {
  const POST = routeWith(t);
  const raw = await pdfOf(POST, body({ locale: 'en', sheet: sheetOf({ hasHandleProfile: true }), result: resultOf(HANDLE_PIECES) }));
  assert.ok(raw.includes('J-handle panel'));
  assert.ok(!raw.includes(MENTION));
});

test('an ar export with a handle panel draws one more text run than the same plain one (Amiri)', async (t) => {
  const POST = routeWith(t);
  const handle = await pdfOf(POST, body({ locale: 'ar', sheet: sheetOf({ hasHandleProfile: true }), result: resultOf(HANDLE_PIECES) }));
  const plain = await pdfOf(POST, body({ locale: 'ar', result: resultOf(PLAIN_PIECES) }));
  assert.match(handle, /Amiri/);
  const runs = (raw) => (raw.match(/ Tj/g) || []).length;
  assert.ok(runs(handle) > runs(plain), 'the Arabic mention is drawn');
  // Its Latin « J » is a run of its own, left of the Arabic words (an Arabic and a Latin run never share a bidi pass).
  const jRun = (raw) => (raw.match(/\(J\) Tj/g) || []).length;
  assert.equal(jRun(handle) - jRun(plain), 1);
});

test('a handle panel draws the sheet edges and the piece strips with a see-through dark grey', async (t) => {
  const POST = routeWith(t);
  const raw = await pdfOf(POST, body({ sheet: sheetOf({ hasHandleProfile: true }), result: resultOf(HANDLE_PIECES) }));
  // Dark grey (51, 65, 85) fill, drawn under a graphics state that is not fully opaque.
  assert.match(raw, DARK_GREY_FILL, 'the profile is dark grey');
  const alphas = [...raw.matchAll(/\/ca ([\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(alphas.some((a) => a > 0 && a < 1), 'drawn see-through, so the text over it stays readable');
  // Two sheet edges + one strip per piece = 4 more filled rectangles than the same plain panel.
  const plain = await pdfOf(POST, body({ result: resultOf(PLAIN_PIECES) }));
  const filledRects = (pdf) => (pdf.match(/ re\nf\n/g) || []).length;
  assert.equal(filledRects(raw) - filledRects(plain), 4);
});

test('a plain panel draws no profile: no dark grey fill, no see-through state', async (t) => {
  const POST = routeWith(t);
  const raw = await pdfOf(POST, body());
  assert.doesNotMatch(raw, DARK_GREY_FILL);
  assert.doesNotMatch(raw, /\/ca 0\.\d/);
});

// The PDF follows the computed plan, never the panel card: the box can be
// ticked or unticked after the plan was computed, the saw needs the plan.
test('a plain plan on a panel ticked afterwards: no mention, no profile, the plain PDF', async (t) => {
  const POST = routeWith(t);
  const plain = await pdfOf(POST, body());
  const ticked = await pdfOf(POST, body({ sheet: sheetOf({ hasHandleProfile: true }), result: resultOf(PLAIN_PIECES) }));
  assert.ok(!ticked.includes(MENTION));
  assert.doesNotMatch(ticked, DARK_GREY_FILL);
  assert.doesNotMatch(ticked, /\/ca 0\.\d/);
  assert.equal(stable(ticked), stable(plain));
});

test('a handle plan on a panel unticked afterwards: mention, sheet edges and piece strips stay', async (t) => {
  const POST = routeWith(t);
  const unticked = await pdfOf(POST, body({ result: resultOf(HANDLE_PIECES) }));
  const ticked = await pdfOf(POST, body({ sheet: sheetOf({ hasHandleProfile: true }), result: resultOf(HANDLE_PIECES) }));
  assert.ok(unticked.includes(MENTION));
  assert.match(unticked, DARK_GREY_FILL);
  const plain = await pdfOf(POST, body());
  const filledRects = (pdf) => (pdf.match(/ re\nf\n/g) || []).length;
  assert.equal(filledRects(unticked) - filledRects(plain), 4, 'two sheet edges + one strip per piece');
  assert.equal(stable(unticked), stable(ticked));
});

test('the mention moves nothing: every other text of the schema page stays where it was', async (t) => {
  const POST = routeWith(t);
  // Horizontal ramage: its label is drawn unrotated, so its position can be read back.
  const grain = { hasGrain: true, grainOrientation: 'horizontal' };
  const plain = await pdfOf(POST, body({ sheet: sheetOf(grain) }));
  const handle = await pdfOf(POST, body({ sheet: sheetOf({ ...grain, hasHandleProfile: true }), result: resultOf(HANDLE_PIECES) }));
  assert.ok(handle.includes(MENTION), 'the mention is drawn');
  const a = runOf(plain, 'Sens du ramage');
  const b = runOf(handle, 'Sens du ramage');
  assert.deepEqual(b, a);
  assert.deepEqual(runOf(handle, TITLE_RE), runOf(plain, TITLE_RE));
});

test('the mention sits on the header line, to the right of the title, clear of the chant legend and the ramage label', async (t) => {
  const { jsPDF } = require('jspdf');
  const POST = routeWith(t);
  const pieces = HANDLE_PIECES.map((p) => ({ ...p, originalWidth: p.width, originalHeight: p.height, edges: { top: true } }));
  const raw = await pdfOf(POST, body({
    sheet: sheetOf({ hasHandleProfile: true, hasGrain: true, grainOrientation: 'horizontal' }),
    result: resultOf(pieces),
  }));
  const mention = runOf(raw, MENTION);
  const header = runOf(raw, TITLE_RE);
  assert.ok(Math.abs(mention.y - header.y) < 0.01, 'same baseline as the sheet title');

  const measure = new jsPDF({ unit: 'pt' });
  measure.setFont('helvetica', 'bold');
  measure.setFontSize(9);
  const titleEnd = header.x + measure.getTextWidth('1/1 -- MDF -- 122.0 × 244.0 cm -- Exemplaire unique');
  assert.ok(mention.x > titleEnd, `mention (x=${mention.x.toFixed(1)}pt) starts after the title ends (${titleEnd.toFixed(1)}pt)`);

  // The chant legend ("Chant") sits at the very end of that line: the mention ends before its dash.
  measure.setFont('helvetica', 'normal');
  measure.setFontSize(8);
  const mentionEnd = mention.x + measure.getTextWidth(MENTION);
  const legendLineStart = ((297 - 48) * 72) / 25.4;
  assert.ok(mentionEnd < legendLineStart, `mention ends at ${mentionEnd.toFixed(1)}pt, before the legend (${legendLineStart.toFixed(1)}pt)`);

  // The ramage label is beside the drawing, well under the header line: nothing shared with the mention.
  const grain = runOf(raw, 'Sens du ramage');
  assert.ok(header.y - grain.y > 20, 'the ramage label is not on the header line');
});
