const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// « Sens des pièces » wired in the atelier. Source-text assertions, like
// tests/photo-auto-plan.test.js: the page needs a browser and an account.

const page = fs.readFileSync(path.join(__dirname, '..', 'src/app/(site)/atelier/page.tsx'), 'utf8');
const between = (from, to) => {
  const start = page.indexOf(from);
  assert.ok(start >= 0, `found: ${from}`);
  const end = page.indexOf(to, start);
  assert.ok(end > start, `found after it: ${to}`);
  return page.slice(start, end);
};
const run = () => between('const handleRunOptimization = async', 'const previewBlocksExport');
const effect = () => between('if (!directionRequest) return;', '}, [directionRequest]);');

test('the buttons sit right above the plan card', () => {
  const picker = page.indexOf('<PieceDirectionPicker');
  const card = page.indexOf('<div ref={planCardRef}');
  assert.ok(picker > page.indexOf('data-testid="unplaced-alert"') && picker < card);
  assert.match(page.slice(picker, card), /busy=\{isOptimizing \|\| !!directionRequest \|\| !!manual\}/);
});

test('a click sets the choice, and the run starts from the next render, which holds it', () => {
  const click = between('const chooseDirection =', '\n  };');
  assert.match(click, /setOptions\(\(prev\) => optionsWithDirection\(prev, choice\)\)/);
  assert.match(click, /setDirectionRequest\(\{ choice, previous: direction, back: /);
  assert.ok(!click.includes('handleRunOptimization'));
  assert.match(effect(), /directionStep\(\{ planKey, keyOf: directionKey, choice/);
  assert.match(effect(), /handleRunOptimization\(\{ direction: directionRequest, confirmed: true \}\)/);
});

test('a direction is never charged, and stays quiet when it is not covered', () => {
  assert.match(run(), /\.\.\.\(fromPhoto \|\| direction \|\| back \? \{ onlyIfCovered: true \} : \{\}\)/);
  const quiet = run().indexOf('if (direction && (res.status === 409 || res.status === 401)) return;');
  assert.ok(quiet > 0 && quiet < run().indexOf('askSignInKeepingWork('), 'before the sign-in prompt');
});

test('a failed run puts the previous choice back', () => {
  const backs = run().match(/putDirectionBack\(\)/g) || [];
  assert.equal(backs.length, 2, 'a refused answer and a lost network');
  assert.match(run(), /const putDirectionBack = \(\) => \{\s*if \(direction\) setOptions\(\(prev\) => optionsWithDirection\(prev, direction\.previous\)\);/);
});

test('the pieces read from a photo are still to check after a change of direction', () => {
  assert.match(run(), /setPlanFromPhoto\(fromPhoto \|\| \(\(!!direction \|\| back\) && planFromPhoto\)\)/);
});

test('the plan is not called outdated while its new direction is computed, and is once it is refused', () => {
  assert.match(page, /const planIsStale = !!result && planKey !== null && planKey !== inputsKey && !directionRequest;/);
  assert.match(effect(), /handleRunOptimization\(\{ direction: directionRequest, confirmed: true \}\)\.finally\(\(\) => setDirectionRequest\(null\)\)/);
  assert.equal((effect().match(/setDirectionRequest\(null\)/g) || []).length, 3, 'after the run, and at once for every other step and for the way back');
  // Meanwhile the plan on screen is still the previous one: nothing to compare, nothing to click.
  assert.match(page, /const optimisedPlan = direction === 'optimised' \|\| planKey !== inputsKey \? null/);
  const click = between('const chooseDirection =', '\n  };');
  assert.match(click, /if \(isOptimizing \|\| directionRequest\) return;/);
  // The direction already marked: nothing, unless the plan was changed by hand (tests/manual-mode-page.test.js).
  assert.match(click, /if \(choice === direction\) \{[^}]*return;\s*\}/);
});

test('two saves in a row are written one after the other', () => {
  assert.match(run(), /savePlan\(optResult\)/);
  assert.match(effect(), /savePlan\(plan\)/);
  assert.match(page, /savesRef\.current = savesRef\.current\.then\(\(\) => persistProject\(plan, 'optimize'\)\)\.catch\(\(\) => undefined\);/);
});

test('only a paid, current plan made here is remembered, never the free preview of a WhatsApp link', () => {
  const remember = between('const rememberPlanOnScreen =', '\n  };');
  assert.match(remember, /if \(!planResult \|\| planResult\.handEdited \|\| photoPreviewRef\.current \|\| restoredAt \|\| planResult\.halfPanel \|\| planKey !== inputsKey\) return;/);
  const click = between('const chooseDirection =', '\n  };');
  assert.ok(click.indexOf('rememberPlanOnScreen()') < click.indexOf('setOptions('), 'before the choice makes it another plan');
});

test('a plan put back is priced as on screen, and saved like a run', () => {
  assert.match(effect(), /remembered: !!kept && sameShown\(kept\.shown, planShown\)/);
  const recall = effect().slice(effect().indexOf("step === 'recall'"));
  // The same repriced plan on screen and in the save.
  for (const line of ['const plan = repricedPlan(kept.plan, currentPrices())', 'setResult(plan)', 'setPlanKey(inputsKey)', 'setRestoredAt(null)', 'setActiveSheetIndex(0)', 'savePlan(plan)']) {
    assert.ok(recall.includes(line), line);
  }
});

test('a new job starts in the optimised mode', () => {
  assert.match(between('const startNewJob =', '\n  };'), /setOptions\(\(prev\) => optionsWithDirection\(prev, 'optimised'\)\)/);
});
