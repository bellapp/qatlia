const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Débitage avec demi-panneau » kept with a saved project: the half panel
// survives the round trip through the project's options_json, the history says
// « 3 feuilles et demie », and the quotation counts and names the half.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { pickRestorableResult, restoredOptions } = loadTsModule('src/lib/projects/restore.ts');
const { toHistoryRow } = loadTsModule('src/lib/projects/history-row.ts');
const { panelCountLabel } = loadTsModule('src/lib/panel-count-label.ts');
const { translate, translatePlural } = loadTsModule('src/i18n/index.ts');
const { buildPersistedProjectPayload } = loadTsModule('src/lib/projects/persistence-payload.ts');
const { deriveQuotationPanels } = loadTsModule('src/lib/quotation-items.ts');
const { computeQuotationDocumentTotals } = loadTsModule('src/lib/quotation.ts');

const SHEET = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1, pricePerSheet: 450 };
const FULL = { id: 'full', height: 278, width: 208, quantity: 3 };
// Three whole panels, then 50 cm pieces: two fit the 104 cm half, the third does not.
const PIECES = [FULL, { id: 'a', height: 230, width: 50, quantity: 3 }];

/** A plan with a half panel, as the atelier saves it: through JSON. */
function halfPlan() {
  const result = optimizeCutting2D(PIECES, [SHEET], { halfLastPanel: 'vertical' });
  assert.equal(result.sheetsUsed, 4);
  assert.equal(result.halfPanel.sheetIndex, 3);
  return { result, saved: JSON.parse(JSON.stringify(result)) };
}

// ─── The plan comes back with its half ─────────────────────────────────────

test('a saved plan with a half panel is restored with its half, its size and its unplaced pieces', () => {
  const { saved } = halfPlan();
  const restored = pickRestorableResult(saved);
  assert.ok(restored, 'the plan is usable');
  assert.deepEqual(restored.halfPanel, { sheetIndex: 3, width: 104, height: 278, cut: 'vertical' });
  // The half sheet carries the way its panel was cut (not `true`).
  assert.equal(restored.sheets[3].half, 'vertical');
  assert.equal(restored.sheets[3].width, 104);
  assert.equal(restored.sheets[0].half, undefined);
  const unplaced = restored.unplacedPieces.filter((piece) => piece.unplacedReasonCode === 'half_panel');
  assert.equal(unplaced.length, 1);
});

test('a plan without a half panel is restored exactly as before: no halfPanel key appears', () => {
  const result = JSON.parse(JSON.stringify(optimizeCutting2D(PIECES, [SHEET], {})));
  const restored = pickRestorableResult(result);
  assert.ok(restored);
  assert.equal('halfPanel' in restored, false);
  assert.deepEqual(restored, { ...result, offcuts: result.offcuts, unplacedPieces: result.unplacedPieces });
});

test('a damaged halfPanel is dropped, the plan still comes back, never an error', () => {
  const { saved } = halfPlan();
  const damaged = [
    { sheetIndex: 9, width: 104, height: 278, cut: 'vertical' },
    { sheetIndex: -1, width: 104, height: 278, cut: 'vertical' },
    { sheetIndex: 1.5, width: 104, height: 278, cut: 'vertical' },
    { sheetIndex: '3', width: 104, height: 278, cut: 'vertical' },
    { sheetIndex: 3, width: null, height: 278, cut: 'vertical' },
    { sheetIndex: 3, width: 104, height: 'big', cut: 'vertical' },
    { sheetIndex: 3, width: 0, height: 278, cut: 'vertical' },
    { sheetIndex: 3, width: 104, height: -278, cut: 'vertical' },
    { sheetIndex: 3, width: 104, height: 278, cut: 'diagonal' },
    { sheetIndex: 3, width: 104, height: 278 },
    'half',
    42,
    [],
    null,
  ];
  for (const halfPanel of damaged) {
    const restored = pickRestorableResult({ ...saved, halfPanel });
    assert.ok(restored, `plan kept for ${JSON.stringify(halfPanel)}`);
    assert.equal('halfPanel' in restored, false, `halfPanel dropped for ${JSON.stringify(halfPanel)}`);
    assert.equal(restored.sheetsUsed, 4);
  }
  // Not finite once through JSON becomes null; an in-memory Infinity must not pass either.
  const infinite = pickRestorableResult({ ...saved, halfPanel: { sheetIndex: 3, width: Infinity, height: 278, cut: 'vertical' } });
  assert.equal('halfPanel' in infinite, false);
});

test('a half panel is a real object: extra keys are not carried over', () => {
  const { saved } = halfPlan();
  const restored = pickRestorableResult({ ...saved, halfPanel: { ...saved.halfPanel, evil: '<script>' } });
  assert.deepEqual(Object.keys(restored.halfPanel).sort(), ['cut', 'height', 'sheetIndex', 'width']);
});

// ─── The options of a saved project ────────────────────────────────────────

test('the save payload keeps options.halfLastPanel and the restore gives it back', () => {
  const { result, saved } = halfPlan();
  const options = { kerfWidth: 3, halfLastPanel: 'horizontal' };
  const payload = buildPersistedProjectPayload({
    name: 'Cuisine',
    sheets: [SHEET],
    sheet: SHEET,
    pieces: PIECES,
    options,
    result,
    displayUnit: 'cm',
    migratedFromLegacyUnit: false,
  });
  assert.equal(payload.options.halfLastPanel, 'horizontal');
  const stored = JSON.parse(JSON.stringify(payload));
  assert.equal(stored.options.halfLastPanel, 'horizontal');
  assert.ok(pickRestorableResult(stored.result).halfPanel);
  assert.equal(restoredOptions({ kerfWidth: 3 }, stored.options).halfLastPanel, 'horizontal');
  assert.ok(saved.halfPanel);
});

test('a saved project from before the option reopens with the box unticked, not the current state', () => {
  // The atelier has the box ticked at this moment; the saved options never knew it.
  const current = { kerfWidth: 3, optimizationStrategy: 'balanced', halfLastPanel: 'vertical' };
  const restored = restoredOptions(current, { kerfWidth: 5 });
  assert.equal('halfLastPanel' in restored, false);
  assert.equal(restored.kerfWidth, 5);
  assert.equal(restored.optimizationStrategy, 'balanced');
});

test('an invalid saved direction also reopens with the box unticked', () => {
  const current = { kerfWidth: 3, halfLastPanel: 'horizontal' };
  for (const bad of ['diagonal', null, '', 0, true, {}, []]) {
    const restored = restoredOptions(current, { kerfWidth: 4, halfLastPanel: bad });
    assert.equal('halfLastPanel' in restored, false, `${JSON.stringify(bad)} drops the key`);
  }
});

test('a saved direction wins over the current one, and nothing else about the options changes', () => {
  const restored = restoredOptions({ kerfWidth: 3, halfLastPanel: 'horizontal' }, { kerfWidth: 3, halfLastPanel: 'vertical' });
  assert.equal(restored.halfLastPanel, 'vertical');
  // No half panel anywhere: the merge is the plain spread it always was.
  const plain = { kerfWidth: 3, optimizationStrategy: 'balanced' };
  assert.deepEqual(restoredOptions(plain, { kerfWidth: 5, grainDirection: true }), { ...plain, kerfWidth: 5, grainDirection: true });
});

test('page.tsx puts saved options back through restoredOptions, from a project, a draft and a kept job', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  assert.match(src, /import \{[^}]*restoredOptions[^}]*\} from '@\/lib\/projects\/restore'/);
  const uses = src.match(/optionsWithoutStockOverride\(restoredOptions\(prev, /g) || [];
  assert.equal(uses.length, 2, 'the project/draft restore and the kept job both use it');
  assert.ok(!/optionsWithoutStockOverride\(\{ \.\.\.prev,/.test(src), 'no plain spread over the current options is left');
});

// ─── The history ───────────────────────────────────────────────────────────

const project = (optionsJson) => ({
  id: '11111111-2222-4333-8444-555555555555',
  name: 'Cuisine',
  material: 'mdf',
  sheet_width: 208,
  sheet_height: 278,
  created_at: '2026-12-07T10:00:00.000Z',
  options_json: optionsJson,
});

test('toHistoryRow says whether the plan ends with a half panel', () => {
  const { saved } = halfPlan();
  assert.equal(toHistoryRow(project({ pieces: PIECES, result: saved })).halfPanel, true);
  const whole = JSON.parse(JSON.stringify(optimizeCutting2D(PIECES, [SHEET], {})));
  assert.equal(toHistoryRow(project({ pieces: PIECES, result: whole })).halfPanel, false);
  assert.equal(toHistoryRow(project({ result: { sheetsUsed: 2, wastePercentage: 4, halfPanel: 'yes' } })).halfPanel, false);
  assert.equal(toHistoryRow(project({ result: { sheetsUsed: 2, wastePercentage: 4 } })).halfPanel, false);
  assert.equal(toHistoryRow(project(null)).halfPanel, false);
});

test('toHistoryRow does not call a damaged halfPanel a half panel, as the restore does not', () => {
  const { saved } = halfPlan();
  const row = toHistoryRow(project({ pieces: PIECES, result: { ...saved, halfPanel: { ...saved.halfPanel, sheetIndex: 9 } } }));
  assert.equal(row.halfPanel, false);
  assert.equal(row.hasPlan, true);
  assert.equal(row.sheetsUsed, 4);
});

test('a history row without a half panel is the row it always was', () => {
  const row = toHistoryRow(project({ result: { sheetsUsed: 2, wastePercentage: 4 } }));
  assert.equal(row.sheetsUsed, 2);
  assert.equal(row.halfPanel, false);
});

const label = (locale, sheetsUsed, hasHalf) =>
  panelCountLabel(
    (key) => translate(locale, key),
    (base, count) => translatePlural(locale, base, count),
    'historyPage.sheetsUsed',
    sheetsUsed,
    hasHalf,
  );

test('the history counts the half in words, in fr, en and ar', () => {
  assert.equal(label('fr', 4, true), '3 feuilles et demie');
  assert.equal(label('fr', 2, true), '1 feuille et demie');
  assert.equal(label('fr', 1, true), 'une demi-feuille');
  assert.equal(label('fr', 4, false), '4 feuilles');
  assert.equal(label('fr', 1, false), '1 feuille');
  assert.equal(label('en', 4, true), '3½ sheets');
  assert.equal(label('en', 1, true), 'half a sheet');
  assert.equal(label('en', 4, false), '4 sheets');
  assert.equal(label('ar', 2, true), '1 لوح ونص');
  assert.equal(label('ar', 4, true), '3 ألواح ونص');
  assert.equal(label('ar', 1, true), 'نص لوح');
  assert.equal(label('ar', 4, false), '4 ألواح');
});

test('the history texts exist in the three catalogs', () => {
  const catalogs = {
    fr: loadTsModule('src/i18n/messages/fr.ts').fr,
    en: loadTsModule('src/i18n/messages/en.ts').en,
    ar: loadTsModule('src/i18n/messages/ar.ts').ar,
  };
  for (const [locale, catalog] of Object.entries(catalogs)) {
    const page = catalog.historyPage;
    assert.equal(typeof page.sheetsUsedHalf.one, 'string', `${locale} one`);
    assert.equal(typeof page.sheetsUsedHalf.many, 'string', `${locale} many`);
    assert.equal(typeof page.sheetsUsedHalfOnly, 'string', `${locale} only`);
    assert.ok(page.sheetsUsedHalf.many.includes('{count}'), `${locale} many counts the whole panels`);
  }
  assert.equal(catalogs.fr.historyPage.sheetsUsedHalf.one, '{count} feuille et demie');
  assert.equal(catalogs.fr.historyPage.sheetsUsedHalf.many, '{count} feuilles et demie');
  assert.equal(catalogs.en.historyPage.sheetsUsedHalf.one, '{count}½ sheets');
  assert.equal(catalogs.ar.historyPage.sheetsUsedHalf.one, '{count} لوح ونص');
  assert.equal(catalogs.ar.historyPage.sheetsUsedHalf.many, '{count} ألواح ونص');
});

test('the cards and the table count their sheets with panelCountLabel', () => {
  for (const file of ['src/components/history/HistoryCards.tsx', 'src/components/history/HistoryTable.tsx']) {
    const src = read(file);
    assert.match(src, /import \{ panelCountLabel \} from '@\/lib\/panel-count-label'/, file);
    assert.match(src, /panelCountLabel\(t, tn, 'historyPage\.sheetsUsed', figures\.sheets, figures\.halfPanel\)/, file);
    assert.ok(!src.includes("tn('historyPage.sheetsUsed'"), `${file} no longer counts without the half`);
  }
  const list = read('src/components/history/history-list.tsx');
  assert.match(list, /halfPanel: row\.halfPanel/);
});

// ─── The quotation ─────────────────────────────────────────────────────────

test('the quotation counts 1 575 for the material and lists the half as its own line', () => {
  const { result } = halfPlan();
  const totals = computeQuotationDocumentTotals(
    result.costingInput,
    { mode: 'none' },
    { mode: 'none' },
    0,
  );
  assert.equal(totals.materialCost, 1575);

  const derived = deriveQuotationPanels(result);
  assert.equal(derived.ok, true);
  assert.equal(derived.panels.length, 2);
  const [whole, half] = derived.panels;
  assert.deepEqual([whole.widthCm, whole.heightCm, whole.quantity], [208, 278, 3]);
  assert.deepEqual([half.widthCm, half.heightCm, half.quantity], [104, 278, 1]);
});

test('without a half panel the quotation lines are unchanged', () => {
  const plain = optimizeCutting2D(PIECES, [SHEET], {});
  const derived = deriveQuotationPanels(plain);
  assert.equal(derived.ok, true);
  assert.ok(derived.panels.every((line) => line.widthCm === 208 && line.heightCm === 278));
  assert.equal(derived.panels.reduce((sum, line) => sum + line.quantity, 0), plain.sheetsUsed);
});
