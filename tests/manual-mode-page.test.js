const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Modifier à la main » wired in the atelier. The rule that protects the plan
// is a function, tested as such; the rest are source-text assertions, like
// tests/piece-direction-page.test.js: the page needs a browser and an account.

const { replaceStep, BACK_TO_AUTOMATIC_KEY } = loadTsModule('src/lib/plan-replace.ts');

test('a plan edited by hand is never replaced without a yes', () => {
  const step = (state) => replaceStep({ editing: false, edited: false, confirmed: false, fromPhoto: false, ...state });
  assert.equal(step({}), 'go');
  assert.equal(step({ fromPhoto: true }), 'go');
  assert.equal(step({ edited: true }), 'ask');
  assert.equal(step({ edited: true, confirmed: true }), 'go');
  assert.equal(step({ edited: true, fromPhoto: true }), 'refuse', 'nobody asked for that run: the notice shows');
});

test('nothing replaces the plan while it is being edited, a yes included', () => {
  for (const edited of [true, false]) for (const confirmed of [true, false]) for (const fromPhoto of [true, false]) {
    assert.equal(replaceStep({ editing: true, edited, confirmed, fromPhoto }), 'refuse');
  }
});

test('the key of a plan to calculate again is one no list has', () => {
  const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
  assert.doesNotMatch(BACK_TO_AUTOMATIC_KEY, /^[0-9a-z]+$/);
  assert.match(planInputsKey({ pieces: [], sheets: [], options: {}, cutMode: '2d' }), /^[0-9a-z]+$/);
});

const page = fs.readFileSync(path.join(__dirname, '..', 'src/app/(site)/atelier/page.tsx'), 'utf8');
const between = (from, to) => {
  const start = page.indexOf(from);
  assert.ok(start >= 0, `found: ${from}`);
  const end = page.indexOf(to, start);
  assert.ok(end > start, `found after it: ${to}`);
  return page.slice(start, end);
};
const run = () => between('const handleRunOptimization = async', 'const previewBlocksExport');
const finish = () => between('const finishManual =', '\n  };');
const back = () => between('const backToAutomatic =', '\n  };');

test('during the mode the page draws the session, and keeps the plan of before', () => {
  assert.match(page, /const result = manual \? stateOf\(manual\)\.plan : planResult;/);
  assert.match(between('const leaveDraft = () =>', 'const leaveDraftRef'), /result: planResult as OptimizationResult/, 'leaving keeps the plan of before');
  assert.match(between('const leaveDraft = () =>', 'const leaveDraftRef'), /hasPlan: !!planResult/);
  assert.match(between('const updateMustWait = () =>', 'updateMustWaitRef'), /manual !== null/);
});

test('every run goes through the question, before anything starts', () => {
  const body = run();
  const gate = body.indexOf('replaceStep(');
  assert.ok(gate > 0 && gate < body.indexOf('setIsOptimizing(true)') && gate < body.indexOf("fetch('/api/optimize'"));
  assert.match(body, /if \(step === 'refuse'\) return;/);
  assert.match(body, /setReplaceRequest\(/);
  // The only calls that say yes for the artisan: the answer itself, and what it started.
  const yes = [...page.matchAll(/handleRunOptimization\(\{[^}]*confirmed: true/g)].length;
  assert.equal(yes, 3, 'the answer, the direction it allowed, the way back it allowed');
});

test('a direction asks too, the one already marked included: it brings the automatic plan back', () => {
  const click = between('const chooseDirection =', '\n  };');
  const ask = click.indexOf('setReplaceRequest(');
  assert.ok(ask > 0 && ask < click.indexOf('choice === direction'), 'asked before the marked one is set apart');
  assert.match(click, /backToAutomatic\(\)/);
});

test('the memory of computed plans never takes an edited one for the automatic one', () => {
  assert.match(between('const rememberPlanOnScreen =', '\n  };'), /planResult\.handEdited/);
});

test('« Terminer » saves one plan, and nothing when nothing moved', () => {
  const body = finish();
  assert.ok(body.indexOf('hasMoved(') < body.indexOf('savePlan('));
  assert.equal([...body.matchAll(/savePlan\(/g)].length, 1);
  assert.match(body, /setRestoredAt\(null\)/, 'it is no longer the plan as saved');
  assert.match(body, /if \(!planResult\.handEdited\) \{?\s*automaticPlanRef\.current = /, 'editing again keeps the automatic plan known');
  assert.doesNotMatch(body, /fetch\(|handleRunOptimization/);
});

test('going back puts the known plan, else asks the server for a free run only', () => {
  const body = back();
  assert.match(body, /automaticPlanRef\.current/);
  assert.match(body, /if \(!kept \|\| kept\.pieces !== pieces \|\| kept\.key !== inputsKey\) \{/, 'only the plan of this very list');
  assert.match(body, /handleRunOptimization\(\{ back: true, confirmed: true \}\)/);
  assert.match(run(), /fromPhoto \|\| direction \|\| back \? \{ onlyIfCovered: true \}/);
  assert.match(run(), /if \(back && \(res\.status === 409 \|\| res\.status === 401\)\) \{\s*setPlanKey\(BACK_TO_AUTOMATIC_KEY\);\s*return;/);
});

test('a yes always replaces the plan, even on the direction the edited one was made with', () => {
  // A refused run leaves the direction on another choice than the plan's own.
  const click = between('const chooseDirection =', '\n  };');
  assert.match(click, /back: planIsEdited && planKey === directionKey\(choice\)/);
  const effect = between('if (!directionRequest) return;', '}, [directionRequest]);');
  assert.match(effect, /if \(directionRequest\.back\) \{\s*setDirectionRequest\(null\);\s*backToAutomatic\(\);\s*return;/);
});

test('a reopened plan put back is a reopened plan again', () => {
  assert.match(finish(), /automaticPlanRef\.current = \{[^}]*restoredAt/);
  assert.match(back(), /setRestoredAt\(kept\.restoredAt\)/);
});

test('a price that changed during the mode is in the plan kept', () => {
  assert.match(between('const openManual =', '\n  };'), /manualShownRef\.current = planShown;/);
  assert.match(finish(), /sameShown\(manualShownRef\.current, planShown\) \? edited : repricedPlan\(edited, currentPrices\(\)\)/);
});

test('the way in is closed while something is read or computed, and absent from a free preview', () => {
  const entry = between('const manualEntry =', ';\n');
  for (const wait of ['isOptimizing', 'isProcessingVision', 'directionRequest', 'resumeRequest', 'planKey !== inputsKey']) assert.ok(entry.includes(wait), wait);
  assert.match(entry, /photoPreviewRef\.current/);
  const picker = page.indexOf('<PieceDirectionPicker');
  const button = page.indexOf('<ManualModeEntry');
  assert.ok(button > picker && button < page.indexOf('<div ref={planCardRef}'), 'under the direction buttons');
});

test('all that would change the plan or take it out is off during the mode', () => {
  assert.match(page, /<div \{\.\.\.offDuring\(manual\)\} className=\{`lg:col-span-5 space-y-4/, 'list, panel, settings, photo, calculation');
  assert.match(page, /<div \{\.\.\.offDuring\(manual\)\} data-testid="plan-exports"/, 'exports and quote');
  assert.match(page, /busy=\{isOptimizing \|\| !!directionRequest \|\| !!manual\}/, 'direction');
  assert.match(page, /disabled=\{isOptimizing \|\| isProcessingVision \|\| !!manual \|\| !hasJobOnScreen\}/, 'new job');
  assert.equal([...page.matchAll(/disabled=\{!!manual\} onClick=\{\(\) => setCutMode\(/g)].length, 2, '2D and 1D');
  assert.match(page, /\{shortcut\.header && !manual && \(/);
  assert.match(page, /const showPlanBar = shortcut\.bar && !manual;/);
  const last = page.slice(page.indexOf('Bottom action bar'));
  assert.match(last, /disabled=\{isOptimizing \|\| !!manual \|\| pieces\.length === 0\}/);
  assert.match(last, /disabled=\{isDownloadingPdf \|\| !!manual\}/);
});

test('a tap on a piece chooses it in the mode, and finds its line otherwise', () => {
  assert.match(page, /onClick=\{\(\) => \(manual \? setManual\(tapPiece\(manual, p\.pieceNumber\)\) : locateFromPlan\(p\.pieceId\)\)\}/);
  assert.match(between('const locatable = useMemo(', ');\n  const located'), /manual \|\| planIsStale/);
  const svg = between('data-testid="cut-plan-svg"', '</svg>\n                    </div>');
  assert.ok(svg.indexOf('<ManualZonesLayer') > svg.indexOf('result.placedPieces.filter'), 'over the pieces');
});

test('in the mode, the mouse can take each piece of the plan', () => {
  assert.match(page, /data-manual-piece=\{manual \? p\.pieceNumber : undefined\}/);
  assert.match(page, /className=\{manual \? 'cursor-grab' : locatable\.size > 0 \? 'cursor-pointer' : undefined\}/);
});

test('in the mode, a finger held on a piece does not select its measures', () => {
  assert.match(between('data-testid="cut-plan-svg"', '<defs>'), /className=\{`block w-full \$\{manual \? 'select-none' : ''\}`\}/);
});

test('on a phone, every place can be touched and the buttons stay in reach', () => {
  // The zoom buttons float over the bottom of the panel: it is lifted clear of them.
  assert.match(page, /data-testid="cut-plan-viewport" className=\{`[^`]*p-5 \$\{manual \? 'pb-16' : ''\} flex/);
  // The bar with « Tourner » follows the screen: the card must not hold it. The page's own bars end at 117 px
  // (64, then 12 + 40 + 1): it slides under them, or the panel shows between the two (owner, 2026-12-29).
  assert.match(page, /<div ref=\{planCardRef\} className="[^"]*\bdata-\[editing\]:overflow-clip\b[^"]*" data-editing=\{manual \? '' : undefined\}>/);
  const component = fs.readFileSync(path.join(__dirname, '..', 'src/components/atelier/ManualMode.tsx'), 'utf8');
  assert.match(component, /data-testid="manual-mode-top"[^>]*className="sticky top-28 z-20 /);
  const nav = fs.readFileSync(path.join(__dirname, '..', 'src/components/WorkspaceNav.tsx'), 'utf8');
  assert.match(nav, /className="sticky top-16 z-30 [^"]*\bbg-studio-canvas\/95 /, 'above it, and hardly see-through');
  assert.match(page, /<header className="sticky top-0 z-40 [^"]*\bbg-studio-canvas\/95 /);
  assert.match(nav, /py-1\.5"/);
  assert.match(nav, /inline-flex min-h-10 /);
});

test('« Tout annuler » asks once a piece has moved', () => {
  const body = between('const cancelManual =', '\n  };');
  assert.match(body, /hasMoved\(manual\)/);
  assert.match(body, /setConfirmingCancel\(true\)/);
});
