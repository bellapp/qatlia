const test = require('node:test');
const { before } = test;
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Owner report, 2026-12-09: on the PDF plan of a grained panel, the vertical
// « اتجاه العروق » label sat over the panel's right edge (and its handle band),
// unreadable. jsPDF's `align: 'center'` shifts a rotated text sideways by half
// its width. The label must stand to the right of the panel and of the arrow,
// centred on the arrow, in every language. Real PDF through the route, read
// back with pdfjs-dist (like tests/pdf-artifact.test.js).

let pdfjsLib;
before(async () => {
  pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
});

const PT_PER_MM = 72 / 25.4;

function body(locale) {
  return {
    projectName: 'Test',
    material: 'MDF',
    locale,
    displayUnit: 'cm',
    sheet: { width: 208, height: 278, kerf: 0.3, margin: 0, hasGrain: true, grainOrientation: 'vertical' },
    result: {
      sheetsUsed: 1,
      wastePercentage: 12.5,
      totalAreaUsed: 5,
      totalAreaAvailable: 5.78,
      totalLinearCutMeters: 8.4,
      offcuts: [],
      placedPieces: [
        { pieceNumber: 1, name: 'Côté', sheetIndex: 0, width: 60, height: 200, rotated: false, x: 0, y: 0 },
      ],
    },
  };
}

async function planPageItems(locale) {
  const { POST } = loadTsModule('src/app/api/export-pdf/route.ts');
  const res = await POST(new Request('http://localhost/api/export-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body(locale)),
  }));
  assert.equal(res.status, 200);
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await res.arrayBuffer()), useSystemFonts: false, disableFontFace: true }).promise;
  // The plan is the page that holds the rotated label.
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    // The label is the one rotated text with letters (the measures are digits);
    // shaped Arabic reads back as presentation forms.
    const label = items.filter((item) => item.str.trim() && Math.abs(item.transform[1]) > 0.5 && /[A-Za-z؀-ۿﭐ-﷿ﹰ-﻿]/.test(item.str));
    if (label.length > 0) return { label, pageWidthMm: page.view[2] / PT_PER_MM, pageHeightMm: page.view[3] / PT_PER_MM };
  }
  return { label: [], pageWidthMm: 0, pageHeightMm: 0 };
}

const FONT_MM = 6.5 / PT_PER_MM;

for (const locale of ['fr', 'en', 'ar']) {
  test(`${locale}: the vertical grain label stands right of the panel and the arrow, centred on the arrow`, async () => {
    const { label, pageWidthMm, pageHeightMm } = await planPageItems(locale);
    assert.ok(label.length > 0, 'the label is drawn, rotated');
    // The route's layout: the panel from x = 14 mm, y = 36 mm, as big as the
    // page allows; the arrow 4 mm right of it, 30 mm long from a quarter of
    // its height.
    const scale = Math.min((pageWidthMm - 28) / 208, (pageHeightMm - 46) / 278);
    const arrowX = 14 + 208 * scale + 4;
    const arrowMid = 36 + 278 * scale * 0.25 + 15;
    for (const item of label) {
      const baselineX = item.transform[4] / PT_PER_MM;
      // Its letters rise left of the baseline by about a font size: all of them clear the arrow, and the panel.
      assert.ok(baselineX - FONT_MM > arrowX + 0.5, `${locale}: letters clear the arrow (baseline ${baselineX.toFixed(1)} mm, arrow ${arrowX.toFixed(1)} mm)`);
      assert.ok(baselineX + 2 < pageWidthMm, 'still on the page');
    }
    // Read bottom to top: it starts below the arrow's middle, by about half its length.
    const bottom = Math.max(...label.map((item) => pageHeightMm - item.transform[5] / PT_PER_MM));
    assert.ok(bottom > arrowMid + 3, `${locale}: starts below the middle (${bottom.toFixed(1)} mm, middle ${arrowMid.toFixed(1)} mm)`);
    assert.ok(bottom < arrowMid + 15, `${locale}: centred, not pushed down (${bottom.toFixed(1)} mm)`);
  });
}
