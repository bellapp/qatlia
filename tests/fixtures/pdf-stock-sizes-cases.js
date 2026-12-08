// The plans of tests/pdf-stock-sizes.test.js, shared with the script that
// recorded what the PDF printed for them before the PDF knew several sizes
// (make-pdf-stock-sizes-before.js).

const { loadTsModule } = require('../helpers/load-ts-module');

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { buildPdfPayload } = loadTsModule('src/lib/pdf-payload.ts');

const MAIN = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1, pricePerSheet: 450 };
const ROW = { id: 'row-1', height: 278, width: 104, kerf: 0, margin: 0, material: 'mdf', quantity: 1, stockRow: true };
// One piece only the main panel holds, one the row takes.
const PIECES = [
  { id: 'full', name: 'Grand', height: 278, width: 208, quantity: 1, material: 'mdf' },
  { id: 'b', name: 'Côté', height: 270, width: 100, quantity: 1, material: 'mdf' },
];

const J_MAIN = {
  id: 'main', height: 278, width: 208, kerf: 0.4, margin: 0, material: 'mdf', pricePerSheet: 800, quantity: 1,
  hasHandleProfile: true, handleProfileWidth: 3,
};
const J_ROW_LEFT = { ...J_MAIN, id: 'row-1', width: 104, height: 278, quantity: 1, stockRow: true, handleProfiles: 'left', pricePerSheet: undefined };
// A piece 120 across only the main panel holds (the row is 104 wide), then doors 50 across, 70 along the profile.
const J_PIECES = [
  { id: 'big', name: 'Grand', height: 120, width: 200, quantity: 1, material: 'mdf' },
  { id: 'door', name: 'Porte', height: 50, width: 70, quantity: 7, material: 'mdf' },
];

const PLAIN_HALF_SHEET = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1, pricePerSheet: 450 };
const PLAIN_HALF_PIECES = [{ id: 'full', height: 278, width: 208, quantity: 3 }, { id: 'a', height: 230, width: 50, quantity: 2 }];

function stockPlan() {
  return optimizeCutting2D(PIECES, [MAIN, ROW], { stockLimits: true });
}

function jStockPlan() {
  return optimizeCutting2D(J_PIECES, [J_MAIN, J_ROW_LEFT], { stockLimits: true });
}

function halfPlan() {
  return optimizeCutting2D(PLAIN_HALF_PIECES, [PLAIN_HALF_SHEET], { halfLastPanel: 'vertical' });
}

/** The body the browser sends, through JSON. */
function body(sheet, pieces, result, locale = 'fr') {
  return JSON.parse(JSON.stringify(buildPdfPayload('Test', sheet, pieces, result, 'cm', locale)));
}

/** The payload of an older page: the same plan, without the size of each sheet. */
function olderPage(payload) {
  const copy = JSON.parse(JSON.stringify(payload));
  delete copy.result.sheetSizes;
  return copy;
}

/** The plans an older page sent, as { name, payload }. */
function olderPages() {
  return [
    { name: 'stock-sizes-fr', payload: olderPage(body(MAIN, PIECES, stockPlan(), 'fr')) },
    { name: 'stock-sizes-en', payload: olderPage(body(MAIN, PIECES, stockPlan(), 'en')) },
    { name: 'j-row-fr', payload: olderPage(body(J_MAIN, J_PIECES, jStockPlan(), 'fr')) },
    { name: 'half-fr', payload: olderPage(body(PLAIN_HALF_SHEET, PLAIN_HALF_PIECES, halfPlan(), 'fr')) },
  ];
}

module.exports = {
  MAIN, ROW, PIECES, J_MAIN, J_ROW_LEFT, J_PIECES,
  stockPlan, jStockPlan, halfPlan, body, olderPage, olderPages,
};
