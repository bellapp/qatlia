const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Quantité panneaux »: a plan can mix panels of different sizes, each sheet is
// drawn at its own size on the screen, in the PNG and in the DXF.

const ROOT = path.resolve(__dirname, '..');
const readPage = () => fs.readFileSync(path.join(ROOT, 'src/app/(site)/atelier/page.tsx'), 'utf8');

const MAIN = { width: 208, height: 278 };

function makeRequest(body) {
  return new Request('http://localhost/api/export-dxf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// The closed outlines of the sheets: the PANNEAU polylines, as lists of corners.
function sheetOutlines(dxf) {
  const outlines = [];
  const re = /0\nPOLYLINE\n8\nPANNEAU\n66\n1\n70\n1\n((?:0\nVERTEX\n8\nPANNEAU\n10\n[^\n]*\n20\n[^\n]*\n30\n0\.0\n){4})0\nSEQEND\n/g;
  let m;
  while ((m = re.exec(dxf))) {
    const corners = [...m[1].matchAll(/10\n([^\n]*)\n20\n([^\n]*)\n/g)].map((c) => [Number(c[1]), Number(c[2])]);
    outlines.push(corners);
  }
  return outlines;
}

const rect = (x, width, height) => [[x, 0], [x + width, 0], [x + width, height], [x, height]];

test('planSheetSizeOf: the plan sheet\'s own size, else the half, else the panel', () => {
  const { planSheetSizeOf } = loadTsModule('src/lib/cutting/plan-sheet-size.ts');
  assert.deepEqual(planSheetSizeOf({ sheets: [{ width: 208, height: 278 }, { width: 75, height: 278 }] }, 1, MAIN), { width: 75, height: 278 });
  assert.deepEqual(planSheetSizeOf({ sheets: [] }, 0, MAIN), { width: 208, height: 278 });
  // The half panel, when the sheet itself says nothing.
  assert.deepEqual(
    planSheetSizeOf({ sheets: [], halfPanel: { sheetIndex: 0, width: 104, height: 278 } }, 0, MAIN),
    { width: 104, height: 278 },
  );
  assert.deepEqual(
    planSheetSizeOf({ sheets: [], halfPanel: { sheetIndex: 1, width: 104, height: 278 } }, 0, MAIN),
    { width: 208, height: 278 },
    'a half panel on another sheet changes nothing',
  );
  // An unusable size is not a size.
  assert.deepEqual(planSheetSizeOf({ sheets: [{ width: 0, height: 278 }] }, 0, MAIN), { width: 208, height: 278 });
  assert.deepEqual(planSheetSizeOf({ sheets: [{ width: NaN, height: 278 }] }, 0, MAIN), { width: 208, height: 278 });
  assert.deepEqual(planSheetSizeOf({}, 0, MAIN), { width: 208, height: 278 });
});

test('planSheetSizeOf: a 1D bar result keeps the card\'s size (its sheets say height 1)', () => {
  const { planSheetSizeOf } = loadTsModule('src/lib/cutting/plan-sheet-size.ts');
  assert.deepEqual(
    planSheetSizeOf({ cutMode: '1d', sheets: [{ width: 300, height: 1 }] }, 0, { width: 300, height: 40 }),
    { width: 300, height: 40 },
  );
});

test('the DXF draws each outline at its sheet size', async () => {
  const { POST } = loadTsModule('src/app/api/export-dxf/route.ts');
  const res = await POST(makeRequest({
    projectName: 'Mixed',
    sheet: MAIN,
    sheets: [{ width: 208, height: 278 }, { width: 75, height: 278 }],
    placedPieces: [
      { pieceNumber: 1, name: 'A', sheetIndex: 0, x: 0, y: 0, width: 50, height: 30 },
      { pieceNumber: 2, name: 'B', sheetIndex: 1, x: 5, y: 5, width: 60, height: 40 },
    ],
  }));
  assert.equal(res.status, 200);
  const outlines = sheetOutlines(await res.text());
  assert.equal(outlines.length, 2, 'one closed outline per sheet');
  assert.deepEqual(outlines[0], rect(0, 208, 278));
  // Offset like today's second sheet: the first sheet's width + 50 cm.
  assert.deepEqual(outlines[1], rect(208 + 50, 75, 278));
});

test('the DXF offsets a third sheet by the widths of the sheets before it', async () => {
  const { POST } = loadTsModule('src/app/api/export-dxf/route.ts');
  const res = await POST(makeRequest({
    sheet: MAIN,
    sheets: [{ width: 208, height: 278 }, { width: 75, height: 278 }, { width: 90, height: 200 }],
    placedPieces: [{ pieceNumber: 1, name: 'A', sheetIndex: 2, x: 0, y: 0, width: 10, height: 10 }],
  }));
  const outlines = sheetOutlines(await res.text());
  assert.equal(outlines.length, 3);
  assert.deepEqual(outlines[2], rect(208 + 50 + 75 + 50, 90, 200));
});

test('a DXF payload without per-sheet sizes draws every sheet at the panel size, like before', async () => {
  const { POST } = loadTsModule('src/app/api/export-dxf/route.ts');
  const body = {
    projectName: 'Plain',
    sheet: { width: 208.3, height: 278.1 },
    placedPieces: [
      { pieceNumber: 1, name: 'A', sheetIndex: 0, x: 1, y: 2, width: 50, height: 30 },
      { pieceNumber: 2, name: 'B', sheetIndex: 2, x: 5, y: 5, width: 60, height: 40 },
    ],
  };
  const plain = await (await POST(makeRequest(body))).text();
  const outlines = sheetOutlines(plain);
  assert.equal(outlines.length, 3);
  // Every outline at the panel's size, the k-th one at k * (width + 50) exactly as before.
  outlines.forEach((corners, k) => {
    assert.deepEqual(corners, rect(k * (208.3 + 50), 208.3, 278.1));
  });
  // Per-sheet sizes equal to the panel's give the very same file.
  const same = await (await POST(makeRequest({ ...body, sheets: [0, 1, 2].map(() => ({ width: 208.3, height: 278.1 })) }))).text();
  assert.equal(same, plain);
});

test('DxfSchema: per-sheet sizes are optional numbers', () => {
  const { DxfSchema } = loadTsModule('src/lib/exports/dxf-schema.ts');
  const base = { sheet: MAIN, placedPieces: [] };
  assert.equal(DxfSchema.safeParse(base).success, true);
  assert.equal(DxfSchema.safeParse({ ...base, sheets: [{ width: 75, height: 278 }] }).success, true);
  assert.equal(DxfSchema.safeParse({ ...base, sheets: [{ width: 'x', height: 278 }] }).success, false);
});

test('the atelier reads the plan size through planSheetSizeOf and the bands through planHandleSides with result.sheets', () => {
  const page = readPage();
  assert.match(page, /planSheetSizeOf\(result, activeSheetIndex, activeSheet\)/);
  assert.doesNotMatch(page, /const planSheetSize = \{ width: halfPlanSheet\?\.width \?\? activeSheet\.width/);
  assert.doesNotMatch(page, /halfPlanSheet/);
  // The bands take the whole result, so a one-handle stock row keeps its left profile only.
  assert.match(page, /planHandleSides\(result, activeSheetIndex\)/);
});

test('the DXF payload of the atelier carries each sheet\'s size, read the same way as the plan', () => {
  const page = readPage();
  const start = page.indexOf("fetch('/api/export-dxf'");
  assert.ok(start > 0);
  const payload = page.slice(start, start + 900);
  assert.match(payload, /sheets: result\.sheets\.map\(\(_, index\) => planSheetSizeOf\(result, index, activeSheet\)\)/);
});
