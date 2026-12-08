const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');

// Pièces sans poignée sur un panneau J: the screen plan and the PDF recognise a
// J sheet from the plan itself (handleProfileWidth), even when every piece on
// it has no handle, and draw the sheet profiles at the width the plan was laid
// out with. The strip on each handle piece stays 1.2 cm.

const { isHandlePlanSheet, planProfileWidth } = loadTsModule('src/lib/cutting/handle-panel.ts');

const MENTION = 'Panneau à poignée J';
const SOURCE = fs.readFileSync(path.resolve(__dirname, '..', 'src/app/(site)/atelier/page.tsx'), 'utf8');
const SVG_START = SOURCE.search(/<svg\s+data-testid="cut-plan-svg"/);
const SVG = SOURCE.slice(SVG_START, SOURCE.indexOf('</svg>', SVG_START));

test('a sheet of noHandle pieces only is still a J sheet', () => {
  // A plan computed on a J panel says so, whatever sits on the sheet.
  assert.equal(isHandlePlanSheet({ handleProfileWidth: 3, placedPieces: [{ sheetIndex: 1 }] }, 1), true);
  // An old plan has no width: its J sheets are the ones with a piece against a handle.
  assert.equal(isHandlePlanSheet({ placedPieces: [{ sheetIndex: 0, handleSide: 'left' }] }, 0), true);
  assert.equal(isHandlePlanSheet({ placedPieces: [{ sheetIndex: 0 }] }, 0), false);
  // Old plan, sheet by sheet.
  const old = { placedPieces: [{ sheetIndex: 0 }, { sheetIndex: 1, handleSide: 'right' }] };
  assert.equal(isHandlePlanSheet(old, 1), true);
  assert.equal(isHandlePlanSheet(old, 0), false);
  assert.equal(isHandlePlanSheet(old, 2), false);
  assert.equal(isHandlePlanSheet({ placedPieces: [] }, 0), false);
  // A damaged or null width reads as absent.
  assert.equal(isHandlePlanSheet({ handleProfileWidth: null, placedPieces: [{ sheetIndex: 0 }] }, 0), false);
});

test('profile width drawn from the plan, 1.2 for an old plan', () => {
  assert.equal(planProfileWidth({ handleProfileWidth: 5 }), 5);
  assert.equal(planProfileWidth({ handleProfileWidth: 3 }), 3);
  assert.equal(planProfileWidth({}), 1.2);
  assert.equal(planProfileWidth({ handleProfileWidth: null }), 1.2);
});

test('atelier draws the sheet bands with planProfileWidth', () => {
  assert.ok(SVG_START > 0);
  const at = SVG.indexOf('data-testid="sheet-handle-profile"');
  assert.ok(at > 0);
  // Under the plan condition, called with the result, not its pieces.
  assert.match(SVG.slice(0, at), /\{isHandlePlanSheet\(result, activeSheetIndex\) && \(\s*<g\s*$/);
  const block = SVG.slice(at, SVG.indexOf('</g>', at));
  // One band per side of the plan: the left one at x=0, the right one at the edge.
  assert.match(block, /x=\{side === 'left' \? 0 : /);
  // The width is read from the plan once, then used by every band.
  assert.equal((SOURCE.match(/planProfileWidth\(result\)/g) || []).length, 1);
  assert.match(SOURCE, /const planBandWidth = result \? planProfileWidth\(result\) : 0;/);
  assert.match(block, /planSheetSize\.width - planBandWidth/);
  assert.equal((block.match(/width=\{planBandWidth\}/g) || []).length, 1);
  assert.doesNotMatch(block, /1\.2/);
  // The strip on a handle piece stays 1.2 cm, the constant the PDF uses too.
  const strip = SVG.slice(SVG.indexOf('data-testid="piece-handle-strip"'));
  assert.match(strip.slice(0, 400), /width=\{HANDLE_STRIP_CM\}/);
  assert.match(SOURCE, /import \{[^}]*\bHANDLE_STRIP_CM\b[^}]*\} from '@\/lib\/cutting\/handle-panel'/);
  assert.equal(loadTsModule('src/lib/cutting/handle-panel.ts').HANDLE_STRIP_CM, 1.2);
  const pdfRoute = fs.readFileSync(path.resolve(__dirname, '..', 'src/app/api/export-pdf/route.ts'), 'utf8');
  assert.match(pdfRoute, /import \{[^}]*\bHANDLE_STRIP_CM\b[^}]*\} from '@\/lib\/cutting\/handle-panel'/);
  assert.doesNotMatch(pdfRoute, /const HANDLE_STRIP_CM/);
  // The legend and the import follow.
  assert.doesNotMatch(SOURCE, /isHandlePlanSheet\(result\.placedPieces/);
  assert.match(SOURCE, /import \{[^}]*\bisHandlePlanSheet\b[^}]*\bplanProfileWidth\b[^}]*\} from '@\/lib\/cutting\/handle-panel'/);
});

// --- PDF ---------------------------------------------------------------

function sheetOf(extra = {}) {
  return { width: 122, height: 244, kerf: 0.3, margin: 0, ...extra };
}

function resultOf(placedPieces, extra = {}) {
  return {
    sheetsUsed: 1,
    wastePercentage: 10,
    totalAreaUsed: 2.5,
    totalAreaAvailable: 2.97,
    offcuts: [],
    placedPieces,
    ...extra,
  };
}

const PLAIN_PIECES = [
  { pieceNumber: 1, name: 'A', sheetIndex: 0, width: 60, height: 100, rotated: false, x: 0, y: 0 },
  { pieceNumber: 2, name: 'B', sheetIndex: 0, width: 50, height: 80, rotated: false, x: 72, y: 0 },
];
// The plan of a J panel whose pieces have no handle: no handleSide anywhere.
const NO_HANDLE_PIECES = [
  { ...PLAIN_PIECES[0], x: 3.3 },
  { ...PLAIN_PIECES[1], x: 70 },
];
const HANDLE_PIECES = [
  { ...PLAIN_PIECES[0], handleSide: 'left' },
  { ...PLAIN_PIECES[1], handleSide: 'right' },
];

function body(overrides = {}) {
  return { projectName: 'Projet Poignee', material: 'mdf', sheet: sheetOf(), result: resultOf(PLAIN_PIECES), ...overrides };
}

function routeWith(t) {
  t.after(restoreStubs);
  stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => null });
  return loadTsModule('src/app/api/export-pdf/route.ts').POST;
}

async function pdfOf(POST, b) {
  const res = await POST(new Request('http://localhost/api/export-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  }));
  assert.equal(res.status, 200);
  return Buffer.from(await res.arrayBuffer()).toString('latin1');
}

function stable(raw) {
  return raw.replace(/\/CreationDate \([^)]*\)/g, '').replace(/\/ID \[[^\]]*\]/g, '').replace(/D:\d{14}[^)]*/g, '');
}

// The sheet of these fixtures is drawn at 164 / 244 mm per cm on an A4 landscape
// page (height limited): a profile of `cm` is that many points wide.
const PT_PER_CM = ((210 - 46) / 244) * (72 / 25.4);

/** Widths (pt) of the plain filled rectangles of the PDF (« x y w h re » then « f »). */
function filledWidths(raw) {
  return [...raw.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re\nf\n/g)].map((m) => Math.abs(Number(m[3])));
}

function bandsOf(raw, cm) {
  return filledWidths(raw).filter((w) => Math.abs(w - cm * PT_PER_CM) < 0.02);
}

test('PDF: noHandle-only plan gets the mention and the bands', async (t) => {
  const POST = routeWith(t);
  const raw = await pdfOf(POST, body({
    sheet: sheetOf({ hasHandleProfile: true, handleProfileWidth: 3 }),
    result: resultOf(NO_HANDLE_PIECES, { handleProfileWidth: 3 }),
  }));
  assert.ok(raw.includes(MENTION), 'the mention is drawn');
  assert.equal(bandsOf(raw, 3).length, 2, 'two bands of 3 cm');
  assert.equal(bandsOf(raw, 1.2).length, 0, 'none at the old 1.2 cm');
  // Two bands, no piece strip: two more filled rectangles than the plain PDF.
  const plain = await pdfOf(POST, body());
  const filled = (pdf) => (pdf.match(/ re\nf\n/g) || []).length;
  assert.equal(filled(raw) - filled(plain), 2);
  assert.match(raw, /0\.2 0\.25 0\.33 rg/);
});

test('PDF: the bands follow the width of the plan, not the one of the panel card', async (t) => {
  const POST = routeWith(t);
  const raw = await pdfOf(POST, body({
    sheet: sheetOf(),
    result: resultOf(NO_HANDLE_PIECES, { handleProfileWidth: 5 }),
  }));
  assert.ok(raw.includes(MENTION));
  assert.equal(bandsOf(raw, 5).length, 2);
});

test('PDF: an old handle plan keeps 1.2 cm bands and 1.2 cm strips', async (t) => {
  const POST = routeWith(t);
  const raw = await pdfOf(POST, body({ result: resultOf(HANDLE_PIECES) }));
  assert.ok(raw.includes(MENTION));
  // Two sheet bands + one strip per piece, all 1.2 cm.
  assert.equal(bandsOf(raw, 1.2).length, 4);
});

test('PDF: on a handle plan with a width, the strip of a handle piece stays 1.2 cm', async (t) => {
  const POST = routeWith(t);
  const raw = await pdfOf(POST, body({ result: resultOf(HANDLE_PIECES, { handleProfileWidth: 3 }) }));
  assert.equal(bandsOf(raw, 3).length, 2, 'the sheet bands');
  assert.equal(bandsOf(raw, 1.2).length, 2, 'one strip per piece');
});

test('PDF schema and payload keep handleProfileWidth', () => {
  const { ExportSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');
  const parsed = ExportSchema.parse(body({ result: resultOf(NO_HANDLE_PIECES, { handleProfileWidth: 3 }) }));
  assert.equal(parsed.result.handleProfileWidth, 3);
  // Absent on a plain plan; damaged values read as absent, never a 400.
  assert.equal(ExportSchema.parse(body()).result.handleProfileWidth, undefined);
  assert.equal(ExportSchema.parse(body({ result: resultOf(PLAIN_PIECES, { handleProfileWidth: 'big' }) })).result.handleProfileWidth, undefined);
  assert.equal(ExportSchema.parse(body({ result: resultOf(PLAIN_PIECES, { handleProfileWidth: 99 }) })).result.handleProfileWidth, undefined);

  const { buildPdfPayload } = loadTsModule('src/lib/pdf-payload.ts');
  const sheet = { id: 's', width: 122, height: 244, kerf: 0.3, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true, handleProfileWidth: 3 };
  const result = { ...resultOf(NO_HANDLE_PIECES), handleProfileWidth: 3 };
  const payload = buildPdfPayload('P', sheet, [], result);
  assert.equal(payload.result.handleProfileWidth, 3);
});

test('PDF of a plain plan is byte-identical', async (t) => {
  const POST = routeWith(t);
  const plain = await pdfOf(POST, body());
  const ticked = await pdfOf(POST, body({ sheet: sheetOf({ hasHandleProfile: true, handleProfileWidth: 3 }) }));
  assert.ok(!plain.includes(MENTION));
  assert.doesNotMatch(plain, /0\.2 0\.25 0\.33 rg/);
  assert.equal(stable(ticked), stable(plain));
});
