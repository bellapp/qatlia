// The site's cut-plan PDFs of tests/cut-plan-pdf-golden.test.js, shared with
// the script that recorded what POST /api/export-pdf printed for them before
// its drawing moved to src/lib/exports/cut-plan-pdf.ts (20/12/2026,
// make-cut-plan-pdf-golden-before.js).

function body(locale, overrides = {}) {
  return {
    projectName: 'Cuisine Atlas',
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
        { pieceNumber: 1, name: 'Côté', sheetIndex: 0, width: 120, height: 60, rotated: false, x: 0, y: 0, edges: { top: true, bottom: false, left: true, right: false } },
        { pieceNumber: 2, name: 'باب', sheetIndex: 0, width: 60, height: 40, rotated: false, x: 120, y: 0 },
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

const BUSINESS = { name: 'Menuiserie Benali', phone: '0612345678' };

const CASES = [
  { name: 'fr, no business', business: null, body: body('fr') },
  { name: 'ar, no business', business: null, body: body('ar') },
  { name: 'en, no business', business: null, body: body('en') },
  { name: 'fr, with a business', business: BUSINESS, body: body('fr') },
  { name: 'ar, with an Arabic business', business: { name: 'نجارة الأطلس', phone: '0612345678' }, body: body('ar') },
  { name: 'fr, without chants, EUR', business: null, body: body('fr', { showEdges: false, currency: 'EUR' }) },
  { name: 'fr, no costing', business: null, body: (() => { const b = body('fr'); delete b.result.costingInput; return b; })() },
];

/** Every text run of the PDF (literal or hex), in drawing order; the day's date is masked. */
function textRuns(raw) {
  return [...raw.matchAll(/(\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f]*>) Tj/g)].map((m) => m[1].replace(/\d{2}\/\d{2}\/\d{4}/g, 'DATE'));
}

/** Every rectangle drawn, as the operands the PDF holds. */
function rects(raw) {
  return [...raw.matchAll(/(-?[\d.]+ -?[\d.]+ -?[\d.]+ -?[\d.]+) re\n/g)].map((m) => m[1]);
}

/** Every line drawn (its end point after a move), as the operands the PDF holds. */
function lines(raw) {
  return [...raw.matchAll(/(-?[\d.]+ -?[\d.]+) m\n(-?[\d.]+ -?[\d.]+) l\n/g)].map((m) => `${m[1]} ${m[2]}`);
}

/** What the comparison holds of one response. */
async function snapshot(res) {
  const raw = Buffer.from(await res.arrayBuffer()).toString('latin1');
  return { status: res.status, disposition: res.headers.get('Content-Disposition'), text: textRuns(raw), rects: rects(raw), lines: lines(raw) };
}

function request(payload) {
  return new Request('http://localhost/api/export-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

module.exports = { CASES, snapshot, request };
