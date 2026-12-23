const test = require('node:test');
const { before } = test;
const assert = require('node:assert/strict');
const { jsPDF } = require('jspdf');
const { loadTsModule } = require('./helpers/load-ts-module');

/**
 * buildCutPlanPdf (src/lib/exports/cut-plan-pdf.ts): the site's cut-plan PDF,
 * moved out of POST /api/export-pdf so the WhatsApp bot can build the same
 * file (plan docs/superpowers/plans/2026-12-20-whatsapp-pdf.md, Task 1).
 * Read back with pdfjs, as in pdf-artifact.test.js.
 */

let pdfjsLib;

before(async () => {
  pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
});

function baseBody(locale, overrides = {}) {
  return {
    projectName: 'مشروع الاختبار',
    material: 'MDF',
    locale,
    displayUnit: 'cm',
    sheet: { width: 208, height: 278, kerf: 0.3, margin: 0 },
    result: {
      sheetsUsed: 1,
      wastePercentage: 12.5,
      totalAreaUsed: 5,
      totalAreaAvailable: 5.78,
      totalLinearCutMeters: 8.4,
      offcuts: [{ sheetIndex: 0, x: 0, y: 120, width: 208, height: 158, areaM2: 3.29, isReusable: true }],
      placedPieces: [
        { pieceNumber: 1, name: 'Panneau', sheetIndex: 0, width: 120, height: 60, rotated: false, x: 0, y: 0 },
        { pieceNumber: 2, name: 'Panneau', sheetIndex: 0, width: 60, height: 40, rotated: false, x: 120, y: 0 },
      ],
      costingInput: {
        material: { sheets: [{ areaM2: 5.78, quantity: 1, pricing: { mode: 'per_sheet', value: 350 } }], basis: 'estimated' },
        edge: { segments: [{ lengthM: 5, pricePerMeter: 3 }], basis: 'estimated' },
        labor: { pricing: { mode: 'fixed', value: 50 } },
      },
    },
    ...overrides,
  };
}

/** What the bot knows: its plan, no price, no material, the QatliA name. */
function botBody(locale) {
  const body = baseBody(locale, { projectName: 'QatliA', material: '', currency: 'MAD' });
  delete body.result.costingInput;
  return body;
}

function parse(body) {
  const { ExportSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');
  return ExportSchema.parse(body);
}

async function routePdf(body) {
  const { POST } = loadTsModule('src/app/api/export-pdf/route.ts');
  const res = await POST(
    new Request('http://localhost/api/export-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  );
  assert.equal(res.status, 200);
  return Buffer.from(await res.arrayBuffer());
}

async function loadPdf(buf) {
  return pdfjsLib.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, disableFontFace: true }).promise;
}

async function allPageTexts(buf) {
  const doc = await loadPdf(buf);
  const texts = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    texts.push(content.items.map((item) => item.str).join(' ').replace(/\s+/g, ' ').trim());
  }
  return texts;
}

/** A catalog label as pdfjs reads it back: shaped (not reordered) in Arabic, as is otherwise. */
const asRead = (locale, label) => (locale === 'ar' ? new jsPDF().processArabic(label) : label);

test('buildCutPlanPdf without botPlan gives the same pages and text as POST /api/export-pdf', async () => {
  const { buildCutPlanPdf } = loadTsModule('src/lib/exports/cut-plan-pdf.ts');
  const fromRoute = await allPageTexts(await routePdf(baseBody('fr')));
  const { bytes, fileNames } = await buildCutPlanPdf(parse(baseBody('fr')), null);
  const fromFunction = await allPageTexts(Buffer.from(bytes));
  assert.equal(fromFunction.length, fromRoute.length);
  assert.deepEqual(fromFunction, fromRoute);
  const { cutPlanFileNames } = loadTsModule('src/lib/document-filename.ts');
  assert.deepEqual(fileNames, cutPlanFileNames('مشروع الاختبار', null));
});

for (const locale of ['fr', 'ar']) {
  test(`${locale}: the bot plan leaves out what the bot does not know`, async () => {
    const { buildCutPlanPdf } = loadTsModule('src/lib/exports/cut-plan-pdf.ts');
    const { pdfCatalogFor } = loadTsModule('src/lib/exports/pdf-catalog.ts');
    const cat = pdfCatalogFor(locale, 'MAD');
    const { bytes } = await buildCutPlanPdf(parse(botBody(locale)), null, { botPlan: true });
    const text = (await allPageTexts(Buffer.from(bytes))).join(' | ');

    for (const absent of [
      cat.totalCostLabel,
      cat.costUnavailable,
      cat.currencyLabel,
      cat.recap.costingLabel,
      cat.recap.financialHeader,
      cat.recap.title,
    ]) {
      assert.ok(!text.includes(asRead(locale, absent)), `${locale}: « ${absent} » should not be in the bot plan`);
    }
    assert.ok(!text.includes('MDF'), `${locale}: no material`);
    assert.ok(!text.includes('MAD'), `${locale}: no currency at all`);
    assert.ok(text.includes(asRead(locale, cat.cuttingList.title)), `${locale}: the cutting list is there`);
    assert.ok(text.includes(asRead(locale, cat.recap.titleNoCost)), `${locale}: the summary keeps a title without costing`);
  });
}

test('the bot plan shows no price even when the plan carries a costing', async () => {
  const { buildCutPlanPdf } = loadTsModule('src/lib/exports/cut-plan-pdf.ts');
  const { pdfCatalogFor } = loadTsModule('src/lib/exports/pdf-catalog.ts');
  const cat = pdfCatalogFor('fr', 'MAD');
  const body = baseBody('fr', { projectName: 'QatliA', material: '' });
  const { bytes } = await buildCutPlanPdf(parse(body), null, { botPlan: true });
  const text = (await allPageTexts(Buffer.from(bytes))).join(' | ');
  assert.ok(!text.includes('MAD'), text);
  assert.ok(!text.includes(cat.detail.title), 'no cost detail page');
});

// The bot's own plan (previewPlanFor of a read), as plan-pdf.ts hands it over:
// accepted by the schema, and drawn whole, with one drawing per sheet.
test('a plan the bot drew becomes a PDF, in Arabic', async () => {
  const { buildCutPlanPdf } = loadTsModule('src/lib/exports/cut-plan-pdf.ts');
  const { previewPlanFor, atelierSheet } = loadTsModule('src/lib/whatsapp/photo-summary.ts');
  const draft = {
    pieces: [
      { name: '', height: 200, width: 60, quantity: 2, edges: { left: true, right: false, top: false, bottom: false } },
      { name: 'باب', height: 72, width: 56, quantity: 4 },
      { name: '', height: 96, width: 10, quantity: 2 },
    ],
    sheet: { height: 278, width: 208 },
  };
  const { costingInput: _c, ...result } = previewPlanFor(draft);
  void _c;
  const sheet = atelierSheet(draft);
  const data = parse({ projectName: 'QatliA', material: '', locale: 'ar', currency: 'MAD', displayUnit: 'cm', sheet: { width: sheet.width, height: sheet.height, kerf: sheet.kerf, margin: sheet.margin }, result });
  const { bytes } = await buildCutPlanPdf(data, null, { botPlan: true });
  const doc = await loadPdf(Buffer.from(bytes));
  assert.ok(doc.numPages >= 3, `cover, piece sheet and at least one drawing: ${doc.numPages}`);
});

// An artisan's sheet of 23/12/2026: 96 pieces on a 280 × 207 panel, 18 panels.
// The schema refused it (its total areas, in cm², bounded as m²): he asked for
// his plan to print twice and got a link twice.
test('a large plan the bot drew (18 panels) becomes a PDF too', async () => {
  const { buildCutPlanPdf } = loadTsModule('src/lib/exports/cut-plan-pdf.ts');
  const { ExportSchema } = loadTsModule('src/lib/exports/pdf-schema.ts');
  const { previewPlanFor, atelierSheet } = loadTsModule('src/lib/whatsapp/photo-summary.ts');
  const piece = (height, width, quantity) => ({ name: '', height, width, quantity });
  const draft = {
    pieces: [
      piece(247.5, 91, 14), piece(231.5, 91, 2), piece(245.5, 91, 2), piece(227.5, 91, 2), piece(239.5, 91, 2),
      piece(237.5, 91, 4), piece(220, 91, 2), piece(243, 91, 2), piece(223.5, 91, 2),
      piece(190, 13, 16), piece(190, 8, 16), piece(280, 8, 32),
    ],
    sheet: { height: 280, width: 207 },
  };
  const { costingInput: _c, ...result } = previewPlanFor(draft);
  void _c;
  assert.equal(result.sheetsUsed, 18);
  assert.ok(result.totalAreaAvailable > 1_000_000, `over 100 m² of panels, in cm²: ${result.totalAreaAvailable}`);

  const sheet = atelierSheet(draft);
  const parsed = ExportSchema.safeParse({
    projectName: 'QatliA', material: '', locale: 'ar', currency: 'MAD', displayUnit: 'cm',
    sheet: { width: sheet.width, height: sheet.height, kerf: sheet.kerf, margin: sheet.margin },
    result,
  });
  assert.equal(parsed.success, true, parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 3)));

  const { bytes } = await buildCutPlanPdf(parsed.data, null, { botPlan: true });
  const doc = await loadPdf(Buffer.from(bytes));
  // Panels cut alike share one drawing, so there are fewer pages than panels.
  assert.ok(doc.numPages >= 3, `cover, piece sheet and the drawings: ${doc.numPages}`);
});

test('the bot plan in Arabic embeds the Arabic font', async () => {
  const { buildCutPlanPdf } = loadTsModule('src/lib/exports/cut-plan-pdf.ts');
  const { pdfCatalogFor } = loadTsModule('src/lib/exports/pdf-catalog.ts');
  const cat = pdfCatalogFor('ar', 'MAD');
  const { bytes } = await buildCutPlanPdf(parse(botBody('ar')), null, { botPlan: true });
  const buf = Buffer.from(bytes);
  assert.equal(buf.subarray(0, 4).toString('latin1'), '%PDF');
  const [page1] = await allPageTexts(buf);
  assert.ok(page1.includes(asRead('ar', cat.cuttingList.title)), page1);
});
