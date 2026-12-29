const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// Owner's request 2026-12-04: once the photo of the cut list is read, the plan
// is computed on its own, without pressing « Calculer ». It never spends a
// credit the artisan did not choose to spend: it starts only while the pass
// the reading left still covers the calculation.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const { shouldPlanAfterPhoto } = loadTsModule(path.join(ROOT, 'src/lib/photo-auto-plan.ts'));
const { translate } = loadTsModule(path.join(ROOT, 'src/i18n/index.ts'));
const page = read('src/app/(site)/atelier/page.tsx');

const ok = { readCount: 1, allRead: true, hasAnalysisPass: true, optimizing: false };

test('the plan starts after every photo of the batch is read, with a pass that covers it', () => {
  assert.equal(shouldPlanAfterPhoto(ok), true);
  assert.equal(shouldPlanAfterPhoto({ ...ok, readCount: 3 }), true, 'several sheets: once, after the last');
});

test('no plan on its own when a photo failed, none was read, the pass is missing or a calculation runs', () => {
  assert.equal(shouldPlanAfterPhoto({ ...ok, allRead: false }), false, 'a failed photo: the list is incomplete');
  assert.equal(shouldPlanAfterPhoto({ ...ok, readCount: 0 }), false);
  assert.equal(shouldPlanAfterPhoto({ ...ok, hasAnalysisPass: false }), false, 'never a credit the artisan did not choose');
  assert.equal(shouldPlanAfterPhoto({ ...ok, optimizing: true }), false);
});

test('the atelier asks for the plan after a batch of photos and after a photo read on return from sign-in', () => {
  // One request per batch, after the loop, not one per photo.
  const upload = page.slice(page.indexOf('const handleImageUpload = async'), page.indexOf('const runScan = async'));
  assert.match(upload, /readCount\+\+/);
  assert.match(upload, /requestPlanAfterPhoto\(\{ readCount, allRead: readAll \}\)/);
  assert.ok(upload.indexOf('requestPlanAfterPhoto(') > upload.indexOf('for (const file of chosen)'), 'after the loop');
  // The photo kept through a sign-in is read on return: its plan follows too,
  // unless it was the first of several picked together (only it was kept).
  assert.match(page, /void runScan\(request\.image, \{ resumed: request\.resumed \}\)\.then\(\(outcome\) => \{\s*if \(outcome === 'read'\) requestPlanAfterPhoto\(\{ readCount: 1, allRead: request\.partialBatch !== true \}\);/);
  assert.match(upload, /runScan\(scanImage, \{ batch: true, partialBatch: chosen\.length > 1 \}\)/);
  const scan = page.slice(page.indexOf('const runScan = async'), page.indexOf('// A preview from a WhatsApp link'));
  assert.equal((scan.match(/askSignInKeepingWork\('scan', scanImage, \{ partialBatch \}\)/g) || []).length, 2, 'both sign-in paths keep the mark');
  assert.match(page, /setResumeRequest\(\{ action: work\.action, image: work\.image, resumed, partialBatch: work\.partialBatch === true \}\)/);
});

test('the mark of a partial batch survives the sign-in in the kept work', () => {
  const { savePendingWork, loadPendingWork } = loadTsModule(path.join(ROOT, 'src/lib/pending-work.ts'));
  const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
  const store = memory();
  const now = 1_800_000_000_000;
  savePendingWork(store, memory(), { action: 'scan', image: 'data:image/jpeg;base64,AAAA', partialBatch: true, pieces: [], sheets: [] }, now);
  assert.equal(loadPendingWork(store, now + 1000).partialBatch, true);
});

test('the plan after a photo is never charged: the server refuses it unless covered, and the atelier stays quiet', () => {
  const run = page.slice(page.indexOf('const handleRunOptimization = async'), page.indexOf('storeAnalysisPass(data.analysisPass);', page.indexOf('const handleRunOptimization = async')));
  assert.match(run, /\.\.\.\(fromPhoto \|\| direction \|\| back \? \{ onlyIfCovered: true \} : \{\}\)/);
  assert.match(run, /if \(fromPhoto && \(res\.status === 409 \|\| res\.status === 401\)\) return;/, 'no error, no sign-in prompt for a run nobody asked for');
  assert.ok(run.indexOf('if (fromPhoto && (res.status === 409') < run.indexOf('askSignInKeepingWork('), 'before the sign-in prompt');
});

test('the plan is run from the next render, so it sees the pieces the photo added', () => {
  assert.match(page, /const \[photoPlanRequest, setPhotoPlanRequest\] = useState\(0\)/);
  const effect = page.slice(page.indexOf('if (!photoPlanRequest) return;'), page.indexOf('}, [photoPlanRequest]);'));
  assert.match(effect, /const hasAnalysisPass = analysisPassStillOpen\(readAnalysisPass\(\), Date\.now\(\)\);/);
  assert.match(effect, /shouldPlanAfterPhoto\(\{ \.\.\.photoPlanReadRef\.current, hasAnalysisPass, optimizing: isOptimizing \}\)/);
  assert.match(effect, /void handleRunOptimization\(\{ fromPhoto: true \}\)/);
});

test('the pass counts only while its own expiry is more than 2 minutes away', () => {
  // The browser may keep an expired pass: the server would then charge the
  // run. A later photo of the same project is covered by the first one and
  // brings no new pass, so the stored one is what decides.
  const { analysisPassStillOpen } = loadTsModule(path.join(ROOT, 'src/lib/billing/analysis-pass-store.ts'));
  const { issueAnalysisPass } = loadTsModule(path.join(ROOT, 'src/lib/billing/analysis-pass.ts'));
  const now = 1_800_000_000_000;
  const pass = issueAnalysisPass('secret', '6f1c2b8e-4a5d-4c3b-9e2f-1a2b3c4d5e6f', now);
  assert.ok(pass, 'a real pass, as the server issues it');
  assert.equal(analysisPassStillOpen(pass, now), true, 'just issued');
  const expiresAt = Number(pass.split('.')[1]);
  assert.equal(analysisPassStillOpen(pass, expiresAt - 3 * 60 * 1000), true, '3 minutes left');
  assert.equal(analysisPassStillOpen(pass, expiresAt - 60 * 1000), false, 'only 1 minute left: the run could be charged');
  assert.equal(analysisPassStillOpen(pass, expiresAt + 1), false, 'expired');
  for (const bad of [null, undefined, '', 'abc', 'a.b', 'a.notanumber.c', 42]) {
    assert.equal(analysisPassStillOpen(bad, now), false, `${String(bad)} is no pass`);
  }
});

test('a plan from the photo says so, names the panel and asks to check the pieces read', () => {
  assert.match(page, /const handleRunOptimization = async \(\{ resumed = false, fromPhoto = false, direction, back = false, confirmed = false \}/);
  // A change of direction keeps the notice: the pieces are the same ones, still to check.
  assert.match(page, /setPlanFromPhoto\(fromPhoto \|\| \(\(!!direction \|\| back\) && planFromPhoto\)\)/, 'set on each successful run: a manual run clears it');
  const notice = page.slice(page.indexOf('data-testid="photo-plan-notice"') - 400, page.indexOf('data-testid="photo-plan-notice"') + 2400);
  assert.match(notice, /planFromPhoto && !planIsStale && !planIsOutdatedHandle/);
  assert.match(notice, /atelier\.photoPlan\.notice/);
  assert.match(notice, /onClick=\{\(\) => stockCardRef\.current\?\.scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)\}/, 'the panel can be changed right away');
  // The panel card clears the sticky header (128 px) when scrolled to.
  assert.match(page, /<div id="stock-card" ref=\{stockCardRef\} data-tour="panel" className="scroll-mt-32 /);
  assert.match(notice, /atelier\.photoPlan\.changePanel/);
});

test('the notice is written in the three languages, with the panel size', () => {
  for (const locale of ['fr', 'en', 'ar']) {
    const text = translate(locale, 'atelier.photoPlan.notice', { size: '280 × 207 cm' });
    assert.ok(text.includes('280 × 207 cm'), `${locale}: the panel size is in the notice`);
    assert.notEqual(text, 'atelier.photoPlan.notice');
    assert.notEqual(translate(locale, 'atelier.photoPlan.noticeNoSize'), 'atelier.photoPlan.noticeNoSize');
    assert.notEqual(translate(locale, 'atelier.photoPlan.changePanel'), 'atelier.photoPlan.changePanel');
  }
});

test('the size is named only when the plan has one panel: not for bars, not for several panels', () => {
  const notice = page.slice(page.indexOf('data-testid="photo-plan-notice"'), page.indexOf('data-testid="photo-plan-notice"') + 1400);
  // The stock as a run sends it: the main panel plus the « Quantité panneaux » lines.
  assert.match(notice, /cutMode === '2d' && stockRun\.sheets\.length === 1\s*\? t\('atelier\.photoPlan\.notice'/);
  assert.match(notice, /: t\('atelier\.photoPlan\.noticeNoSize'\)/);
});
