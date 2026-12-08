const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderSheetTabs } = require('./helpers/render-sheet-tabs');

// Owner request, 2026-12-08: on a phone nothing told that the last panel was
// the half — the only mention sat in the readout at the bottom of the plan,
// off-screen on a long plan. The tab now carries « ½ », and the plan a label
// at its top.

function chips(html) {
  return [...html.matchAll(/<button([^>]*data-sheet-tab="\d+"[^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
    attributes: match[1],
    body: match[2],
  }));
}

const attribute = (attributes, name) => (attributes.match(new RegExp(`${name}="([^"]*)"`)) || [])[1];

test('the half panel tab carries « ½ » and says it in its name', () => {
  const rendered = chips(renderSheetTabs({ wasteRates: [4, 86], activeIndex: 1, halfIndex: 1 }));

  assert.doesNotMatch(rendered[0].body, /½/);
  assert.equal(attribute(rendered[0].attributes, 'data-half'), undefined);
  assert.equal(attribute(rendered[0].attributes, 'aria-label'), 'Panneau 1');

  assert.match(rendered[1].body, /data-testid="sheet-tab-half"[^>]*>½</);
  assert.equal(attribute(rendered[1].attributes, 'data-half'), 'true');
  assert.equal(attribute(rendered[1].attributes, 'aria-label'), 'Panneau 2 · Demi-panneau');
});

test('the half mark is translated in the tab name', () => {
  const en = chips(renderSheetTabs({ wasteRates: [4, 86], activeIndex: 0, halfIndex: 1 }, 'en'));
  assert.equal(attribute(en[1].attributes, 'aria-label'), 'Sheet 2 · Half panel');
  const ar = chips(renderSheetTabs({ wasteRates: [4, 86], activeIndex: 0, halfIndex: 1 }, 'ar'));
  assert.equal(attribute(ar[1].attributes, 'aria-label'), 'لوح 2 · نص لوح');
});

test('without a half panel no tab is marked', () => {
  const rendered = chips(renderSheetTabs({ wasteRates: [4, 86], activeIndex: 0 }));
  for (const chip of rendered) {
    assert.doesNotMatch(chip.body, /½/);
    assert.equal(attribute(chip.attributes, 'data-half'), undefined);
  }
});

test('the atelier passes the half to the tabs and labels the plan at its top', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src/app/(site)/atelier/page.tsx'), 'utf8');

  assert.match(source, /<SheetTabs[\s\S]*?halfIndex=\{result\.halfPanel\?\.sheetIndex\}[\s\S]*?\/>/);

  const label = source.match(/data-testid="cut-plan-half-label"[\s\S]*?<\/div>/);
  assert.ok(label, 'the plan has a half panel label');
  assert.ok(
    source.indexOf('data-testid="cut-plan-half-label"') < source.indexOf('data-testid="cut-plan-frame"'),
    'a band above the plan, where it is seen, not over the drawing'
  );
  assert.match(label[0], /t\('atelier\.plan\.halfPanel'\)/);
  assert.match(label[0], /½/);
  // Shown only on the half sheet.
  const before = source.slice(Math.max(0, source.indexOf('data-testid="cut-plan-half-label"') - 400), source.indexOf('data-testid="cut-plan-half-label"'));
  assert.match(before, /result\.halfPanel\?\.sheetIndex === activeSheetIndex/);
});
