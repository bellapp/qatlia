const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// A J plan computed before the handle followed the second measure must not
// leave the atelier as a file (PDF, DXF, PNG, JSON, quote) until it is
// recalculated; the notice says why instead of "the pieces have changed".

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const { exportGate } = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/photo-preview.ts'));
const { translate } = loadTsModule(path.join(ROOT, 'src/i18n/index.ts'));

const oldJ = { placedPieces: [{ handleSide: 'left', rotated: false }, { rotated: false }] };
const newJ = { placedPieces: [{ handleSide: 'left', rotated: true }, { rotated: false }] };
const plain = { placedPieces: [{ rotated: false }] };

test('exportGate: an old J plan is refused, whatever the preview and the sign-in', () => {
  for (const preview of [false, true]) {
    for (const signedIn of [false, true]) {
      assert.equal(exportGate({ result: oldJ, preview, signedIn }), 'outdated-handle');
    }
  }
});

test('exportGate: every other plan keeps the preview gate unchanged', () => {
  for (const result of [newJ, plain, null, undefined, {}]) {
    assert.equal(exportGate({ result, preview: false, signedIn: false }), 'allow');
    assert.equal(exportGate({ result, preview: false, signedIn: true }), 'allow');
    assert.equal(exportGate({ result, preview: true, signedIn: false }), 'sign-in');
    assert.equal(exportGate({ result, preview: true, signedIn: true }), 'run');
  }
});

test('the dedicated notice exists in the three languages', () => {
  assert.equal(
    translate('fr', 'atelier.optimize.outdatedHandlePlan'),
    'Ce plan a été calculé avant une correction des panneaux à poignée J (poignée sur le mauvais côté). Recalculez avant d’imprimer ou de couper.',
  );
  assert.equal(
    translate('en', 'atelier.optimize.outdatedHandlePlan'),
    'This plan was computed before a fix to J-handle panels (handle on the wrong side). Recalculate before printing or cutting.',
  );
  assert.match(translate('ar', 'atelier.optimize.outdatedHandlePlan'), /[؀-ۿ]/);
  assert.notEqual(translate('ar', 'atelier.optimize.outdatedHandlePlan'), 'atelier.optimize.outdatedHandlePlan');
});

test('the atelier: PDF, DXF, PNG, JSON and the quote all go through the one guard, which asks exportGate', () => {
  const page = read('src/app/(site)/atelier/page.tsx');
  const guard = page.slice(page.indexOf('const previewBlocksExport'), page.indexOf('const openScanViewer'));
  assert.match(guard, /exportGate\(\{ result,/);
  assert.match(guard, /outdated-handle/);
  for (const name of ['handleDownloadPdf', 'handleDownloadDxf', 'handleDownloadPng', 'handleDownloadJson']) {
    const start = page.indexOf(`const ${name} = async`);
    assert.ok(start > 0, name);
    const body = page.slice(start, start + 400);
    assert.match(body, /await previewBlocksExport\(\)/, name);
  }
  // Both PDF buttons call the guarded handler; the quote asks the guard first.
  assert.equal((page.match(/onClick=\{handleDownloadPdf\}/g) || []).length, 2);
  assert.match(page, /if \(await previewBlocksExport\(\)\) return;\s*setIsQuotationDialogOpen\(true\)/);
  // The CSV is the piece list without any position: not gated.
  const csv = page.slice(page.indexOf('const handleDownloadCsv'), page.indexOf('const handleDownloadPng'));
  assert.doesNotMatch(csv, /previewBlocksExport/);
  assert.doesNotMatch(csv, /placedPieces/);
});

test('the atelier: the notice reads the dedicated key for an old J plan, the generic one otherwise', () => {
  const page = read('src/app/(site)/atelier/page.tsx');
  assert.match(page, /const planIsOutdatedHandle = !!result && isOutdatedHandlePlan\(result\)/);
  assert.match(page, /t\(planIsOutdatedHandle \? 'atelier\.optimize\.outdatedHandlePlan' : planKey === BACK_TO_AUTOMATIC_KEY \? 'atelier\.manual\.backLater' : 'atelier\.optimize\.stale'\)/);
  // The bottom bar and the header button say the same thing.
  assert.match(page, /<PlanBar [^>]*outdated=\{planIsOutdatedHandle\}/);
  assert.match(page, /<PlanHeaderButton [^>]*outdated=\{planIsOutdatedHandle\}/);
  const shortcut = read('src/components/PlanShortcut.tsx');
  assert.match(shortcut, /outdatedHandlePlan/);
  assert.match(shortcut, /atelier\.optimize\.stale/);
});
