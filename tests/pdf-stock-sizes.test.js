const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');
const { MAIN, PIECES, J_MAIN, J_PIECES, stockPlan, jStockPlan, body, olderPages } = require('./fixtures/pdf-stock-sizes-cases');

// Quantité panneaux (spec 2026-12-08) in the cut-plan PDF: a plan can mix panel
// sizes (the main panel and the stock rows), so each page, the totals, the
// patterns and the « Panneaux utilisés » table use each sheet's own size, and a
// J row with one handle draws its left band only. A payload that says nothing
// about the size of each sheet (an older page) prints as it did before.

const { ExportSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');
const { buildPdfPayload } = loadTsModule('src/lib/pdf-payload.ts');
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { formatExportMoney } = loadTsModule('src/lib/exports/currency-labels.ts');

const BEFORE = require(path.join(__dirname, 'fixtures', 'pdf-stock-sizes-before.json'));

const MM_PT = 72 / 25.4;
const FULL = { width: 208, height: 278 };
const HALF_WIDTH = { width: 104, height: 278 };
const m2 = (size) => (size.width * size.height) / 10_000;

function routeWith(t) {
  t.after(restoreStubs);
  stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => null });
  return loadTsModule('src/app/api/export-pdf/route.ts').POST;
}

async function exportOf(POST, payload) {
  const res = await POST(
    new Request('http://localhost/api/export-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
  return { status: res.status, raw: Buffer.from(await res.arrayBuffer()).toString('latin1') };
}

/** Every text run of the PDF, in drawing order; the day's date is masked. */
function textRuns(raw) {
  return [...raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\d{2}\/\d{2}\/\d{4}/g, 'DATE'));
}

/** Every rectangle drawn, as the operands the PDF holds. */
function rects(raw) {
  return [...raw.matchAll(/(-?[\d.]+ -?[\d.]+ -?[\d.]+ -?[\d.]+) re\n/g)].map((m) => m[1]);
}

/** The profile bands drawn, in drawing order, as { x, width } in points (wider than a piece's handle strip). */
function bands(raw) {
  return [...raw.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re\nf\n/g)]
    .map((m) => ({ x: Number(m[1]), width: Number(m[3]) }))
    .filter((r) => r.width > 4.5);
}

/** The cells of the table row that starts with `first`, `length` runs long. */
function rowAfter(runs, first, length, from = 0) {
  const index = runs.indexOf(first, from);
  assert.ok(index >= 0, `"${first}" must be drawn`);
  return runs.slice(index, index + length);
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 0.05, `${label}: ${actual} is not ${expected}`);
}

/** A hand-made plan of `sizes.length` sheets, each holding one 100 x 50 piece laid alike. */
function handPlan(sizes, { withSizes = true, locale = 'fr' } = {}) {
  return {
    projectName: 'Test',
    material: 'mdf',
    locale,
    sheet: FULL,
    result: {
      sheetsUsed: sizes.length,
      wastePercentage: 50,
      totalAreaUsed: 1,
      totalAreaAvailable: 10,
      offcuts: [],
      placedPieces: sizes.map((_, sheetIndex) => ({ pieceNumber: sheetIndex + 1, name: 'A', sheetIndex, width: 100, height: 50, rotated: false, x: 0, y: 0 })),
      ...(withSizes ? { sheetSizes: sizes } : {}),
    },
  };
}

test('the fixture plan takes a whole panel and a narrow row', () => {
  const result = stockPlan();
  assert.deepEqual(result.sheets.map((s) => [s.width, s.height, !!s.stockRow]), [[208, 278, false], [104, 278, true]]);
});

test('buildPdfPayload says the size of each sheet of a limited plan, and the one-handle rows', () => {
  const plain = buildPdfPayload('Test', MAIN, PIECES, stockPlan());
  assert.deepEqual(plain.result.sheetSizes, [FULL, HALF_WIDTH]);

  const j = jStockPlan();
  assert.deepEqual(j.sheets.map((s) => s.handleProfiles), ['both', 'left']);
  assert.deepEqual(buildPdfPayload('Test', J_MAIN, J_PIECES, j).result.sheetSizes, [
    { ...FULL, handleProfiles: 'both' },
    { ...HALF_WIDTH, handleProfiles: 'left' },
  ]);
});

test('buildPdfPayload leaves sizes out of an unlimited plan and of a bar plan', () => {
  const unlimited = optimizeCutting2D(PIECES, [{ ...MAIN, quantity: undefined }], {});
  assert.equal(buildPdfPayload('Test', MAIN, PIECES, unlimited).result.sheetSizes, undefined);
  assert.equal(buildPdfPayload('Test', MAIN, PIECES, { ...stockPlan(), cutMode: '1d' }).result.sheetSizes, undefined);
});

test('the schema keeps the sizes and the stock-row mark, and reads damaged sizes as absent', () => {
  const kept = ExportSchema.parse(body(MAIN, PIECES, stockPlan()));
  assert.deepEqual(kept.result.sheetSizes, [FULL, HALF_WIDTH]);
  assert.deepEqual(kept.result.costingInput.material.sheets.map((line) => line.stockRow), [undefined, true]);

  for (const damaged of ['big', [{ width: 'x', height: 3 }], [{ width: -1, height: 3 }]]) {
    const payload = body(MAIN, PIECES, stockPlan());
    payload.result.sheetSizes = damaged;
    const parsed = ExportSchema.safeParse(payload);
    assert.equal(parsed.success, true, JSON.stringify(damaged));
    assert.equal(parsed.data.result.sheetSizes, undefined, JSON.stringify(damaged));
  }
  // An unknown handle mention is dropped, the size stays.
  const payload = body(MAIN, PIECES, stockPlan());
  payload.result.sheetSizes = [{ width: 5, height: 3, handleProfiles: 'right' }];
  assert.deepEqual(ExportSchema.parse(payload).result.sheetSizes, [{ width: 5, height: 3, handleProfiles: undefined }]);
});

test('each page of the plan has its own sheet\'s size', async (t) => {
  const POST = routeWith(t);
  const { status, raw } = await exportOf(POST, body(MAIN, PIECES, stockPlan()));
  assert.equal(status, 200);
  const runs = textRuns(raw);
  assert.ok(runs.includes('1/2 -- MDF -- 208.0 × 278.0 cm -- Exemplaire unique'));
  assert.ok(runs.includes('2/2 -- MDF -- 104.0 × 278.0 cm -- Exemplaire unique'));
});

test('the total area and the global waste sum each sheet\'s own area; each pattern\'s waste uses its own', async (t) => {
  const POST = routeWith(t);
  const runs = textRuns((await exportOf(POST, body(MAIN, PIECES, stockPlan()))).raw);
  const sheets = m2(FULL) + m2(HALF_WIDTH);
  const pieces = (278 * 208 + 270 * 100) / 10_000;
  const waste = ((sheets - pieces) / sheets) * 100;
  assert.deepEqual(rowAfter(runs, 'Surface totale des panneaux', 2), ['Surface totale des panneaux', `${sheets.toFixed(2)} m²`]);
  assert.ok(!runs.includes(`${(m2(FULL) * 2).toFixed(2)} m²`), 'never two whole panels');
  assert.deepEqual(rowAfter(runs, 'Taux de chutes', 2, runs.lastIndexOf('Taux de chutes')), ['Taux de chutes', `${waste.toFixed(2)} %`]);

  const start = runs.indexOf('Liste des plans de coupe \\(Passes Linéaires Traversantes\\)');
  assert.ok(start >= 0);
  assert.deepEqual(rowAfter(runs, '1', 7, start), ['1', 'MDF', 'Stock', '278.0 × 208.0 cm', '1', '1', '0.00 %']);
  const rowWaste = (1 - 2.7 / m2(HALF_WIDTH)) * 100;
  assert.deepEqual(rowAfter(runs, '2', 7, start), ['2', 'MDF', 'Stock', '278.0 × 104.0 cm', '1', '1', `${rowWaste.toFixed(2)} %`]);
  const totalAt = runs.indexOf('TOTAL', start);
  assert.deepEqual(runs.slice(totalAt, totalAt + 4), ['TOTAL', '2', '2', `${waste.toFixed(2)} %`]);
});

test('two identical layouts on two sizes are two patterns, on one size a single pattern in two copies', async (t) => {
  const POST = routeWith(t);
  const two = textRuns((await exportOf(POST, handPlan([FULL, HALF_WIDTH]))).raw);
  assert.deepEqual(rowAfter(two, 'Nombre de plans de coupe', 2), ['Nombre de plans de coupe', '2']);
  assert.ok(two.includes('1/2 -- MDF -- 208.0 × 278.0 cm -- Exemplaire unique'));
  assert.ok(two.includes('2/2 -- MDF -- 104.0 × 278.0 cm -- Exemplaire unique'));

  const same = textRuns((await exportOf(POST, handPlan([FULL, FULL]))).raw);
  assert.deepEqual(rowAfter(same, 'Nombre de plans de coupe', 2), ['Nombre de plans de coupe', '1']);
  assert.ok(same.includes('1/1 -- MDF -- 208.0 × 278.0 cm -- À fabriquer en 2 exemplaires'));

  // An older page does not say the sizes: both sheets read as the panel's, one pattern.
  const older = textRuns((await exportOf(POST, handPlan([FULL, HALF_WIDTH], { withSizes: false }))).raw);
  assert.deepEqual(rowAfter(older, 'Nombre de plans de coupe', 2), ['Nombre de plans de coupe', '1']);
});

test('« Panneaux utilisés »: one line per size (size, count, m², price), the main panel first', async (t) => {
  const POST = routeWith(t);
  const runs = textRuns((await exportOf(POST, body(MAIN, PIECES, stockPlan()))).raw);
  const start = runs.indexOf('Panneaux utilisés');
  assert.deepEqual(runs.slice(start + 1, start + 7), ['Matériau', 'Référence', 'Dimension \\(cm\\)', 'Quantité', 'Surface', 'Montant']);
  const first = runs.indexOf('MDF', start);
  assert.deepEqual(runs.slice(first, first + 6), ['MDF', 'Stock Brut', '278.0 × 208.0 cm', '1', `${m2(FULL).toFixed(2)} m²`, formatExportMoney(450, 'MAD')]);
  // The row is priced by area from the main panel's price: half of it.
  assert.deepEqual(runs.slice(first + 6, first + 12), ['MDF', 'Stock Brut', '278.0 × 104.0 cm', '1', `${m2(HALF_WIDTH).toFixed(2)} m²`, formatExportMoney(225, 'MAD')]);
  assert.ok(!runs.some((run) => /cr[ée]dit/i.test(run)), 'never a credit cost');
});

test('« Panneaux utilisés »: sheets of a size are counted together, in order of first appearance', async (t) => {
  const POST = routeWith(t);
  const runs = textRuns((await exportOf(POST, handPlan([FULL, HALF_WIDTH, FULL]))).raw);
  const first = runs.indexOf('MDF', runs.indexOf('Panneaux utilisés'));
  // No costing in this plan: the price is « not calculated », never a made-up figure.
  assert.deepEqual(runs.slice(first, first + 6), ['MDF', 'Stock Brut', '278.0 × 208.0 cm', '2', `${(m2(FULL) * 2).toFixed(2)} m²`, 'Non calculé']);
  assert.deepEqual(runs.slice(first + 6, first + 12), ['MDF', 'Stock Brut', '278.0 × 104.0 cm', '1', `${m2(HALF_WIDTH).toFixed(2)} m²`, 'Non calculé']);
  assert.deepEqual(rowAfter(runs, 'Nombre de panneaux utilisés', 2), ['Nombre de panneaux utilisés', '3']);
});

test('a size of zero in the payload reads as absent: the panel\'s size, 200', async (t) => {
  const POST = routeWith(t);
  const { status, raw } = await exportOf(POST, handPlan([{ width: 0, height: 0 }]));
  assert.equal(status, 200);
  assert.ok(textRuns(raw).includes('1/1 -- MDF -- 208.0 × 278.0 cm -- Exemplaire unique'));
});

test('a J row with one handle draws its left band only', async (t) => {
  const POST = routeWith(t);
  const { status, raw } = await exportOf(POST, body(J_MAIN, J_PIECES, jStockPlan()));
  assert.equal(status, 200);
  const found = bands(raw);
  // The main panel: left and right band; the row: its single band, at left.
  assert.equal(found.length, 3, 'two bands on the main page, one on the row page');
  const [left, right, rowLeft] = found;
  near(left.x, 14 * MM_PT, 'main page, left band');
  assert.ok(right.x > left.x + 200, 'main page, right band far from the left one');
  near(rowLeft.x, 14 * MM_PT, 'row page, its only band, at left');
  near(rowLeft.width, left.width, 'same scale, same band width');
});

/** A hand plan of two sizes priced `main` and `row` a panel (a price of 5 digits or more is the common case of a few dear panels). */
function pricedHandPlan(main, row, extra = {}) {
  const plan = handPlan([FULL, HALF_WIDTH], extra);
  plan.result.costingInput = {
    material: {
      sheets: [
        { areaM2: m2(FULL), quantity: 1, pricing: { mode: 'per_sheet', value: main }, widthCm: FULL.width, heightCm: FULL.height },
        { areaM2: m2(HALF_WIDTH), quantity: 1, pricing: { mode: 'per_sheet', value: row }, widthCm: HALF_WIDTH.width, heightCm: HALF_WIDTH.height, stockRow: true },
      ],
      basis: 'measured',
    },
    edge: { segments: [], basis: 'measured' },
    labor: { pricing: { mode: 'fixed', value: 0 } },
  };
  return plan;
}

/** The text runs of the « Panneaux utilisés » table, from its title to the next one. */
function panelsUsedRuns(runs) {
  const start = runs.indexOf('Panneaux utilisés');
  assert.ok(start >= 0);
  return runs.slice(start, runs.indexOf('Liste des plans de coupe \\(Passes Linéaires Traversantes\\)', start));
}

test('« Panneaux utilisés »: a price of 5 digits and a size in mm each stay on one line', async (t) => {
  const POST = routeWith(t);
  const plan = { ...pricedHandPlan(12800, 6400), displayUnit: 'mm' };
  const table = panelsUsedRuns(textRuns((await exportOf(POST, plan)).raw));
  // Single runs: a cell that did not fit would be drawn as several lines, several runs.
  assert.ok(table.includes('2780.0 × 2080.0 mm'), table.join(' | '));
  assert.ok(table.includes('2780.0 × 1040.0 mm'), table.join(' | '));
  assert.ok(table.includes('12800,00 MAD'), table.join(' | '));
  assert.ok(table.includes('6400,00 MAD'), table.join(' | '));
  assert.ok(!table.includes('MAD') && !table.includes('mm'), 'no unit alone on a second line');
  // Every column title is a single run too (« Dimension (mm) » fits on one line at these widths).
  assert.deepEqual(table.slice(1, 7), ['Matériau', 'Référence', 'Dimension \\(mm\\)', 'Quantité', 'Surface', 'Montant']);
});

test('« Panneaux utilisés »: the same in cm, with a price over 1000', async (t) => {
  const POST = routeWith(t);
  const table = panelsUsedRuns(textRuns((await exportOf(POST, pricedHandPlan(4000, 2000))).raw));
  assert.ok(table.includes('278.0 × 208.0 cm') && table.includes('4000,00 MAD') && table.includes('2000,00 MAD'), table.join(' | '));
  assert.ok(!table.includes('MAD') && !table.includes('cm'));
});

test('an Arabic PDF of a plan with two sizes builds, with the Arabic price column title', async (t) => {
  const POST = routeWith(t);
  const { status, raw } = await exportOf(POST, body(MAIN, PIECES, stockPlan(), 'ar'));
  assert.equal(status, 200);
  assert.ok(raw.startsWith('%PDF'));
  // The « panneaux utilisés » lines of the two sizes are drawn in Latin digits next to the Arabic labels.
  const runs = textRuns(raw);
  assert.ok(runs.includes('278.0 × 208.0 cm') && runs.includes('278.0 × 104.0 cm'));

  // The Arabic title of the price column (cat.detail.columnAmount), read back from the PDF itself.
  const { jsPDF } = require('jspdf');
  const { pdfCatalogs } = loadTsModule('src/lib/exports/pdf-catalog.ts');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(Buffer.from(raw, 'latin1')), useSystemFonts: false, disableFontFace: true }).promise;
  const page = await doc.getPage(1);
  const text = (await page.getTextContent()).items.map((item) => item.str).join(' ');
  const shaped = new jsPDF().processArabic(pdfCatalogs.ar.detail.columnAmount);
  assert.notEqual(shaped, pdfCatalogs.ar.detail.columnAmount, 'sanity: the title is shaped');
  assert.ok(text.includes(shaped), `the price column title must be drawn: ${text}`);
});

test('an older page (no size per sheet) prints exactly as before', async (t) => {
  const POST = routeWith(t);
  for (const { name, payload } of olderPages()) {
    assert.equal(payload.result.sheetSizes, undefined, name);
    const { status, raw } = await exportOf(POST, payload);
    assert.equal(status, 200, name);
    assert.deepEqual(textRuns(raw), BEFORE[name].text, `${name}: text`);
    assert.deepEqual(rects(raw), BEFORE[name].rects, `${name}: drawing`);
  }
});
