const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// A J plan computed before the handle followed the second measure has handle
// pieces with `handleSide` and `rotated: false`; a new one places every handle
// piece with `rotated: true`. Such an old plan must not read as current when it
// is reopened (history, draft without key) nor be printed from the history.

const ROOT = path.resolve(__dirname, '..');
const load = (rel) => loadTsModule(path.join(ROOT, rel));
const { optimizeCutting2D } = load('src/lib/cutting/binpacking.ts');
const { isOutdatedHandlePlan } = load('src/lib/cutting/handle-panel.ts');
const { restoredPlanKey, OUTDATED_PLAN_KEY, pickRestorableResult } = load('src/lib/projects/restore.ts');
const { planInputsKey } = load('src/lib/plan-inputs.ts');

const OPTIONS = { considerMaterial: false, grainDirection: false };
const J = { height: 275, width: 120.1, kerf: 0.4, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true };
const PLAIN_SHEET = { height: 250, width: 125, kerf: 0.4, margin: 0, material: 'mdf', quantity: 1 };
const door = { id: 'door', name: 'door', height: 86.6, width: 60.7, quantity: 2, material: 'mdf' };
const side = { id: 'side', name: 'side', height: 161, width: 61, quantity: 1, material: 'mdf', noHandle: true };

const clone = (value) => JSON.parse(JSON.stringify(value));
const newJPlan = () => clone(optimizeCutting2D([door, side], [J], OPTIONS));
/** What a plan computed before the correction looks like. */
const oldJPlan = () => {
  const plan = newJPlan();
  for (const p of plan.placedPieces) if (p.handleSide) p.rotated = false;
  return plan;
};
const plainPlan = () => clone(optimizeCutting2D([door, side], [PLAIN_SHEET], OPTIONS));

test('fixtures: the new J plan has handle pieces, all rotated', () => {
  const handled = newJPlan().placedPieces.filter((p) => p.handleSide);
  assert.ok(handled.length > 0);
  assert.ok(handled.every((p) => p.rotated === true));
});

test('isOutdatedHandlePlan: an old J plan (handleSide, not rotated) is outdated', () => {
  assert.equal(isOutdatedHandlePlan(oldJPlan()), true);
});

test('isOutdatedHandlePlan: a new J plan, a plain plan and a J plan of no-handle pieces are not', () => {
  assert.equal(isOutdatedHandlePlan(newJPlan()), false);
  assert.equal(isOutdatedHandlePlan(plainPlan()), false);
  const onlyNoHandle = clone(optimizeCutting2D([side], [J], OPTIONS));
  assert.ok(onlyNoHandle.placedPieces.length > 0);
  assert.ok(onlyNoHandle.placedPieces.every((p) => !p.handleSide));
  assert.equal(isOutdatedHandlePlan(onlyNoHandle), false);
});

test('isOutdatedHandlePlan: anything that is not a plan is not outdated', () => {
  for (const value of [null, undefined, 'x', 42, [], {}, { sheetsUsed: 1, wastePercentage: 12 }, { placedPieces: 'x' }]) {
    assert.equal(isOutdatedHandlePlan(value), false);
  }
});

test('restoredPlanKey: an old J plan reads as outdated, with or without a saved key', () => {
  const plan = pickRestorableResult(oldJPlan());
  assert.equal(restoredPlanKey(undefined, plan), OUTDATED_PLAN_KEY);
  assert.equal(restoredPlanKey('abc123', plan), OUTDATED_PLAN_KEY);
  // No real key can equal it, so planIsStale (planKey !== null && planKey !== inputsKey) is true.
  const inputs = { pieces: [door], sheets: [J], options: { kerfWidth: 0.4, optimizationPriority: 'waste' }, cutMode: '2d' };
  assert.notEqual(OUTDATED_PLAN_KEY, planInputsKey(inputs));
});

test('restoredPlanKey: any other plan keeps today\'s behaviour (saved key, else none)', () => {
  for (const plan of [pickRestorableResult(newJPlan()), pickRestorableResult(plainPlan())]) {
    assert.equal(restoredPlanKey(undefined, plan), null);
    assert.equal(restoredPlanKey(null, plan), null);
    assert.equal(restoredPlanKey('abc123', plan), 'abc123');
  }
});

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('the atelier restore effect sets the plan key from restoredPlanKey', () => {
  const page = read('src/app/(site)/atelier/page.tsx');
  assert.match(page, /setPlanKey\(restoredPlanKey\(draft\?\.planKey, restoredResult\)\)/);
  assert.doesNotMatch(page, /setPlanKey\(typeof draft\?\.planKey === 'string'/);
});

test('the history refuses to print an old J plan, with a message in the three languages', () => {
  const { translate } = loadTsModule(path.join(ROOT, 'src/i18n/index.ts'));
  const expected = {
    fr: 'Ce plan a été calculé avant une correction des panneaux à poignée J. Ouvrez le projet et recalculez avant d’imprimer.',
    en: 'This plan was computed before a fix to J-handle panels. Open the project and recalculate before printing.',
  };
  assert.equal(translate('fr', 'historyPage.pdfOutdated'), expected.fr);
  assert.equal(translate('en', 'historyPage.pdfOutdated'), expected.en);
  assert.match(translate('ar', 'historyPage.pdfOutdated'), /[؀-ۿ]/);

  const page = read('src/app/(site)/history/page.tsx');
  const handler = page.slice(page.indexOf('const handleDownloadPdf'), page.indexOf('const scanViewer'));
  // Refused before any request is sent.
  assert.match(handler, /isOutdatedHandlePlan\(project\.options_json\?\.result\)/);
  assert.ok(handler.indexOf('isOutdatedHandlePlan') < handler.indexOf('downloadPdf(project)'));
  assert.match(page, /data-testid="history-pdf-outdated"/);
  assert.match(page, /t\('historyPage\.pdfOutdated'\)/);
});
