const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');

// Half panel (spec 2026-12-07) in the cut-plan PDF: the half is drawn at its
// own size, counted as a half, and named « Demi-panneau ». Unticked, the PDF
// stays exactly what it was before the feature.

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { buildPdfPayload } = loadTsModule('src/lib/pdf-payload.ts');
const { computeCostBreakdown } = loadTsModule('src/lib/costing.ts');
const { formatExportMoney } = loadTsModule('src/lib/exports/currency-labels.ts');

const SHEET = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1, pricePerSheet: 450 };
// Three whole panels and a half (the pieces of the price task).
const PIECES = [{ id: 'full', height: 278, width: 208, quantity: 3 }, { id: 'a', height: 230, width: 50, quantity: 2 }];

const BEFORE = require(path.join(__dirname, 'fixtures', 'pdf-half-panel-unticked-before.json'));

function halfResult() {
  return optimizeCutting2D(PIECES, [SHEET], { halfLastPanel: 'vertical' });
}

function payload(result, locale = 'fr') {
  // Through JSON, like the browser sends it.
  return JSON.parse(JSON.stringify(buildPdfPayload('Test', SHEET, PIECES, result, 'cm', locale)));
}

function routeWith(t) {
  t.after(restoreStubs);
  stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => null });
  return loadTsModule('src/app/api/export-pdf/route.ts').POST;
}

async function exportOf(POST, body) {
  const res = await POST(
    new Request('http://localhost/api/export-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
  return { status: res.status, raw: Buffer.from(await res.arrayBuffer()).toString('latin1') };
}

/** Every text run of the PDF, in drawing order; the day's date is masked. */
function textRuns(raw) {
  return [...raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\d{2}\/\d{2}\/\d{4}/g, 'DATE'));
}

/** The whole PDF with what changes from one export to the next (date, ids) masked. */
function digestOf(raw) {
  const masked = raw
    .replace(/\/CreationDate \([^)]*\)/g, '')
    .replace(/\/ID \[[^\]]*\]/g, '')
    .replace(/D:\d{14}[^)]*/g, '')
    .replace(/\d{2}\/\d{2}\/\d{4}/g, 'DATE');
  return crypto.createHash('sha256').update(masked, 'latin1').digest('hex');
}

/** The cells of the table row that starts with `first`, `length` runs long. */
function rowAfter(runs, first, length, from = 0) {
  const index = runs.indexOf(first, from);
  assert.ok(index >= 0, `"${first}" must be drawn`);
  return runs.slice(index, index + length);
}

test('the optimizer ends this plan with a half panel (fixture check)', () => {
  const result = halfResult();
  assert.equal(result.sheetsUsed, 4);
  assert.deepEqual(result.halfPanel, { sheetIndex: 3, width: 104, height: 278, cut: 'vertical' });
});

test('the schema keeps halfPanel, and reads a damaged one as absent', () => {
  const { ExportSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');
  const kept = ExportSchema.parse(payload(halfResult()));
  assert.deepEqual(kept.result.halfPanel, { sheetIndex: 3, width: 104, height: 278, cut: 'vertical' });

  for (const damaged of [{ sheetIndex: 'x' }, { sheetIndex: 3, width: -1, height: 278, cut: 'vertical' }, { sheetIndex: 3, width: 104, height: 278, cut: 'diagonal' }, 'half']) {
    const body = payload(halfResult());
    body.result.halfPanel = damaged;
    const parsed = ExportSchema.safeParse(body);
    assert.equal(parsed.success, true, JSON.stringify(damaged));
    assert.equal(parsed.data.result.halfPanel, undefined, JSON.stringify(damaged));
  }
});

test('the label exists in fr, en and ar', () => {
  const { pdfCatalogs } = loadTsModule('src/lib/exports/pdf-catalog.ts');
  assert.equal(pdfCatalogs.fr.schema.halfPanelLabel, 'Demi-panneau');
  assert.equal(pdfCatalogs.en.schema.halfPanelLabel, 'Half panel');
  assert.equal(pdfCatalogs.ar.schema.halfPanelLabel, 'نص لوح');
  assert.equal(pdfCatalogs.fr.panelsUsed.halfPanelReference, 'Demi-panneau');
  assert.equal(pdfCatalogs.en.panelsUsed.halfPanelReference, 'Half panel');
  assert.equal(pdfCatalogs.ar.panelsUsed.halfPanelReference, 'نص لوح');
});

test('a damaged halfPanel, or one outside the plan, reads as absent: 200 and no half', async (t) => {
  const POST = routeWith(t);
  for (const damaged of [{ sheetIndex: 'x' }, { sheetIndex: 7, width: 104, height: 278, cut: 'vertical' }]) {
    const body = payload(halfResult());
    body.result.halfPanel = damaged;
    const { status, raw } = await exportOf(POST, body);
    assert.equal(status, 200, JSON.stringify(damaged));
    const runs = textRuns(raw);
    // No half drawn nor counted: four whole panels. (The price detail still
    // names its half line: that is what was priced, from costingInput.)
    assert.ok(!runs.includes('Demi-panneau'), JSON.stringify(damaged));
    assert.ok(!runs.includes('3,5'));
    assert.deepEqual(rowAfter(runs, 'Nombre de panneaux utilisés', 2), ['Nombre de panneaux utilisés', '4']);
  }
});

test('the PDF names the half and draws it at its own size', async (t) => {
  const POST = routeWith(t);
  const { status, raw } = await exportOf(POST, payload(halfResult()));
  assert.equal(status, 200);
  const runs = textRuns(raw);
  assert.ok(runs.includes('Demi-panneau'), 'the half is named on its drawing page');
  assert.ok(runs.some((run) => run.includes('278.0 × 104.0 cm')), 'its size is written');
  // The schema page of the half: its own size in the title, a page of its own.
  assert.ok(runs.includes('2/2 -- MDF -- 104.0 × 278.0 cm -- Exemplaire unique'));
  assert.ok(runs.includes('1/2 -- MDF -- 208.0 × 278.0 cm -- À fabriquer en 3 exemplaires'));
});

test('the panels table: a line of 3 whole panels and a line for the half', async (t) => {
  const POST = routeWith(t);
  const runs = textRuns((await exportOf(POST, payload(halfResult()))).raw);
  const start = runs.indexOf('Panneaux utilisés');
  assert.deepEqual(rowAfter(runs, 'Stock Brut', 4, start), ['Stock Brut', '278.0 × 208.0 cm', '3', '17.35 m²']);
  assert.deepEqual(rowAfter(runs, 'Demi-panneau', 4, start), ['Demi-panneau', '278.0 × 104.0 cm', '1', '2.89 m²']);
  // 3 × 5,7824 + 2,8912 = 20,24 m² in all.
  assert.deepEqual(rowAfter(runs, 'Surface totale des panneaux', 2), ['Surface totale des panneaux', '20.24 m²']);
  assert.ok(!runs.includes('23.13 m²'), 'never four whole panels');
  // The two lines of the table add up to that total.
  assert.equal((17.35 + 2.89).toFixed(2), '20.24');
});

test('a plan of the half alone: no line of whole panels, 0,5 panel', async (t) => {
  const POST = routeWith(t);
  const body = (locale) => ({
    projectName: 'Test',
    material: 'mdf',
    locale,
    sheet: { width: 208, height: 278 },
    result: {
      sheetsUsed: 1,
      wastePercentage: 50,
      totalAreaUsed: 0.5,
      totalAreaAvailable: 2.89,
      offcuts: [],
      placedPieces: [{ pieceNumber: 1, name: 'A', sheetIndex: 0, width: 100, height: 50, rotated: false, x: 0, y: 0 }],
      halfPanel: { sheetIndex: 0, width: 104, height: 278, cut: 'vertical' },
    },
  });
  const fr = await exportOf(POST, body('fr'));
  assert.equal(fr.status, 200);
  const runs = textRuns(fr.raw);
  assert.ok(!runs.includes('Stock Brut'), 'no line of whole panels');
  assert.deepEqual(rowAfter(runs, 'Demi-panneau', 4, runs.indexOf('Panneaux utilisés')), ['Demi-panneau', '278.0 × 104.0 cm', '1', '2.89 m²']);
  assert.deepEqual(rowAfter(runs, 'Nombre de panneaux utilisés', 2), ['Nombre de panneaux utilisés', '0,5']);
  const en = textRuns((await exportOf(POST, body('en'))).raw);
  assert.deepEqual(rowAfter(en, 'Number of panels used', 2), ['Number of panels used', '0.5']);
});

test('the cut plans list: each drawing at its own size, its waste on its own area', async (t) => {
  const POST = routeWith(t);
  const runs = textRuns((await exportOf(POST, payload(halfResult()))).raw);
  const start = runs.indexOf('Liste des plans de coupe \\(Passes Linéaires Traversantes\\)');
  assert.ok(start >= 0);
  assert.deepEqual(rowAfter(runs, '1', 7, start), ['1', 'MDF', 'Stock', '278.0 × 208.0 cm', '3', '1', '0.00 %']);
  // 2 × 230 × 50 on 278 × 104: 1 − 23 000 / 28 912 = 20.45 %.
  assert.deepEqual(rowAfter(runs, '2', 7, start), ['2', 'MDF', 'Stock', '278.0 × 104.0 cm', '1', '2', '20.45 %']);
  const totalAt = runs.indexOf('TOTAL', start);
  // (20,2384 − 19,6472) / 20,2384: the waste on the area actually bought.
  assert.deepEqual(runs.slice(totalAt, totalAt + 4), ['TOTAL', '3,5', '5', '2.92 %']);
});

test('the summary counts 3,5 panels in French, 3.5 in English and Arabic', async (t) => {
  const POST = routeWith(t);
  const fr = textRuns((await exportOf(POST, payload(halfResult(), 'fr'))).raw);
  assert.deepEqual(rowAfter(fr, 'Nombre de panneaux utilisés', 2), ['Nombre de panneaux utilisés', '3,5']);
  assert.ok(!fr.includes('3.5'));
  const en = textRuns((await exportOf(POST, payload(halfResult(), 'en'))).raw);
  assert.deepEqual(rowAfter(en, 'Number of panels used', 2), ['Number of panels used', '3.5']);
  assert.ok(en.includes('Half panel'));
  assert.ok(!en.includes('3,5'));
  const ar = await exportOf(POST, payload(halfResult(), 'ar'));
  assert.equal(ar.status, 200);
  assert.ok(textRuns(ar.raw).includes('3.5'));
});

test('the price detail names the half line, and the material total is the recomputed one', async (t) => {
  const POST = routeWith(t);
  const result = halfResult();
  const runs = textRuns((await exportOf(POST, payload(result))).raw);
  const materialCost = computeCostBreakdown(result.costingInput).materialCost;
  assert.equal(materialCost, 1575);
  assert.deepEqual(rowAfter(runs, 'Coût matière', 2), ['Coût matière', formatExportMoney(materialCost, 'MAD')]);
  assert.deepEqual(rowAfter(runs, 'Panneau · MDF / Bois · 278.0 × 208.0 cm', 4), [
    'Panneau · MDF / Bois · 278.0 × 208.0 cm', '3', '450,00 MAD / panneau', '1350,00 MAD',
  ]);
  assert.deepEqual(rowAfter(runs, 'Demi-panneau · MDF / Bois · 278.0 × 104.0 cm', 4), [
    'Demi-panneau · MDF / Bois · 278.0 × 104.0 cm', '1', '225,00 MAD / panneau', '225,00 MAD',
  ]);
});

test('a whole sheet and a half cut alike are two drawings, never « 2 exemplaires »', async (t) => {
  const POST = routeWith(t);
  const piece = (sheetIndex) => ({ pieceNumber: sheetIndex + 1, name: 'A', sheetIndex, width: 100, height: 50, rotated: false, x: 0, y: 0 });
  const body = {
    projectName: 'Test',
    material: 'mdf',
    sheet: { width: 208, height: 278 },
    result: {
      sheetsUsed: 2,
      wastePercentage: 50,
      totalAreaUsed: 1,
      totalAreaAvailable: 8.67,
      offcuts: [],
      placedPieces: [piece(0), piece(1)],
      halfPanel: { sheetIndex: 1, width: 104, height: 278, cut: 'vertical' },
    },
  };
  const { status, raw } = await exportOf(POST, body);
  assert.equal(status, 200);
  const runs = textRuns(raw);
  assert.ok(runs.includes('1/2 -- MDF -- 208.0 × 278.0 cm -- Exemplaire unique'));
  assert.ok(runs.includes('2/2 -- MDF -- 104.0 × 278.0 cm -- Exemplaire unique'));
  assert.ok(!runs.some((run) => run.includes('exemplaires')));

  // The same two sheets without the half are one drawing in two copies, as today.
  delete body.result.halfPanel;
  const plain = textRuns((await exportOf(POST, body)).raw);
  assert.ok(plain.includes('1/1 -- MDF -- 208.0 × 278.0 cm -- À fabriquer en 2 exemplaires'));
});

test('unticked: the PDF of the same plan is the one from before the half panel', async (t) => {
  const POST = routeWith(t);
  const result = optimizeCutting2D(PIECES, [SHEET], {});
  assert.equal(result.halfPanel, undefined);
  for (const locale of ['fr', 'en']) {
    const { status, raw } = await exportOf(POST, payload(result, locale));
    assert.equal(status, 200);
    assert.deepEqual(textRuns(raw), BEFORE[locale].text, locale);
    assert.equal(digestOf(raw), BEFORE[locale].digest, `${locale}: same bytes, date and ids aside`);
  }
});
