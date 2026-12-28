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
  assert.match(page.slice(picker, card), /busy=\{isOptimizing\}/);
});

test('a click sets the choice, and the run starts from the next render, which holds it', () => {
  const click = between('const chooseDirection =', '\n  };');
  assert.match(click, /setOptions\(\(prev\) => optionsWithDirection\(prev, choice\)\)/);
  assert.match(click, /setDirectionRequest\(\{ choice, previous: direction \}\)/);
  assert.ok(!click.includes('handleRunOptimization'));
  assert.match(effect(), /directionStep\(\{ planKey, keyOf: directionKey, choice/);
  assert.match(effect(), /handleRunOptimization\(\{ direction: directionRequest \}\)/);
});

test('a direction is never charged, and stays quiet when it is not covered', () => {
  assert.match(run(), /\.\.\.\(fromPhoto \|\| direction \? \{ onlyIfCovered: true \} : \{\}\)/);
  const quiet = run().indexOf('if (direction && (res.status === 409 || res.status === 401)) return;');
  assert.ok(quiet > 0 && quiet < run().indexOf('askSignInKeepingWork('), 'before the sign-in prompt');
});

test('a failed run puts the previous choice back', () => {
  const backs = run().match(/putDirectionBack\(\)/g) || [];
  assert.equal(backs.length, 2, 'a refused answer and a lost network');
  assert.match(run(), /const putDirectionBack = \(\) => \{\s*if \(direction\) setOptions\(\(prev\) => optionsWithDirection\(prev, direction\.previous\)\);/);
});

test('the pieces read from a photo are still to check after a change of direction', () => {
  assert.match(run(), /setPlanFromPhoto\(fromPhoto \|\| \(!!direction && planFromPhoto\)\)/);
});

test('only a paid, current plan is remembered, never the free preview of a WhatsApp link', () => {
  const remember = between('const rememberPlanOnScreen =', '\n  };');
  assert.match(remember, /if \(!result \|\| photoPreviewRef\.current \|\| result\.halfPanel \|\| planKey !== inputsKey\) return;/);
  const click = between('const chooseDirection =', '\n  };');
  assert.ok(click.indexOf('rememberPlanOnScreen()') < click.indexOf('setOptions('), 'before the choice makes it another plan');
});

test('a plan put back is priced as on screen, and saved like a run', () => {
  assert.match(effect(), /remembered: !!kept && sameShown\(kept\.shown, planShown\)/);
  const recall = effect().slice(effect().indexOf("step === 'recall'"));
  for (const line of ['setResult(kept.plan)', 'setPlanKey(inputsKey)', 'setRestoredAt(null)', 'setActiveSheetIndex(0)', "void persistProject(kept.plan, 'optimize')"]) {
    assert.ok(recall.includes(line), line);
  }
});

test('a new job starts in the optimised mode', () => {
  assert.match(between('const startNewJob =', '\n  };'), /setOptions\(\(prev\) => optionsWithDirection\(prev, 'optimised'\)\)/);
});
