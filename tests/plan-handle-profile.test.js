const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Panneau à poignée J: the on-screen plan draws the two profiled edges and
// names the panel. A panel without the box ticked renders as before.

const SOURCE = fs.readFileSync(path.resolve(__dirname, '..', 'src/app/(site)/atelier/page.tsx'), 'utf8');
// The element itself, not the querySelector in the PNG export.
const SVG_START = SOURCE.search(/<svg\s+data-testid="cut-plan-svg"/);
const SVG_END = SOURCE.indexOf('</svg>', SVG_START);
const SVG = SOURCE.slice(SVG_START, SVG_END);

test('the plan SVG draws the handle profile only on a sheet the plan laid out as a handle sheet', () => {
  assert.ok(SVG_START > 0);
  const at = SVG.indexOf('data-testid="sheet-handle-profile"');
  assert.ok(at > 0, 'the profile is in the plan SVG');
  // Read from the computed plan, never from the panel card: ticking the box
  // after a plain plan must not draw handles over its pieces, and unticking it
  // after a handle plan must not take them away.
  assert.match(SVG.slice(0, at), /\{isHandlePlanSheet\(result, activeSheetIndex\) && \(\s*<g\s*$/, 'under the plan condition');
  assert.doesNotMatch(SVG, /activeSheet\.hasHandleProfile/);
});

test('the handle legend follows the computed plan too, not the panel card', () => {
  const at = SOURCE.indexOf('data-testid="cut-plan-handle-legend"');
  assert.ok(at > 0);
  const before = SOURCE.slice(SOURCE.lastIndexOf('{', SOURCE.lastIndexOf('<p', at)), at);
  assert.match(before, /^\{isHandlePlanSheet\(result, activeSheetIndex\) && \(\s*<p\s*$/);
  assert.match(SOURCE, /import \{[^}]*\bisHandlePlanSheet\b[^}]*\} from '@\/lib\/cutting\/handle-panel'/);
});

test('a band per side the plan says, at x=0 or at the right edge, as wide as the plan says, over the sheet height', () => {
  const at = SVG.indexOf('data-testid="sheet-handle-profile"');
  const block = SVG.slice(at, SVG.indexOf('</g>', at));
  // One rect per side of planHandleSides: left at x=0, right at the right edge.
  assert.match(block, /planHandleSides\(result, activeSheetIndex\)\.map\(\(side\) =>/);
  assert.match(block, /x=\{side === 'left' \? 0 : /);
  // planBandWidth is planProfileWidth(result), read once above the JSX.
  assert.match(SOURCE, /const planBandWidth = result \? planProfileWidth\(result\) : 0;/);
  // planSheetSize: the sheet as drawn (a half panel is smaller than the card's).
  assert.match(block, /planSheetSize\.width - planBandWidth/);
  assert.equal((block.match(/width=\{planBandWidth\}/g) || []).length, 1);
  assert.equal((block.match(/height=\{planSheetSize\.height\}/g) || []).length, 1);
  assert.match(block, /#334155/);
  assert.match(block, /#94A3B8/);
  assert.match(block, /pointerEvents="none"/);
});

test('the sheet bands are drawn over the sheet and its grain, under the offcuts and pieces', () => {
  const at = (marker) => {
    const i = SVG.indexOf(marker);
    assert.ok(i > 0, `${marker} is in the plan SVG`);
    return i;
  };
  const grain = at('data-testid="sheet-grain-overlay"');
  const profile = at('data-testid="sheet-handle-profile"');
  assert.ok(grain < profile && profile < at('data-testid="offcut-svg-group"'));
  assert.ok(profile < at('data-testid="piece-svg-rect"'));
});

test('each piece of a handle panel draws its own strip, after its rect and chants, before its label', () => {
  const at = (marker) => {
    const i = SVG.indexOf(marker);
    assert.ok(i > 0, `${marker} is in the plan SVG`);
    return i;
  };
  const rect = at('data-testid="piece-svg-rect"');
  const edges = at('data-testid="cut-plan-edges"');
  const strip = at('data-testid="piece-handle-strip"');
  const label = SVG.indexOf('options.showLabels', strip);
  assert.ok(label > strip, 'the label comes after the strip');
  assert.ok(rect < edges && edges < strip, 'rect, then chants, then strip');
  // Only a piece with a handle side gets one, on its own side, HANDLE_STRIP_CM (1.2) wide, full height.
  const block = SVG.slice(SVG.lastIndexOf('{p.handleSide && (', strip), label);
  assert.match(block, /^\{p\.handleSide && \(/);
  assert.match(block, /x=\{p\.handleSide === 'left' \? p\.x : p\.x \+ p\.width - HANDLE_STRIP_CM\}/);
  assert.match(block, /y=\{p\.y\}/);
  assert.match(block, /width=\{HANDLE_STRIP_CM\}/);
  assert.match(block, /height=\{p\.height\}/);
  assert.match(block, /pointerEvents="none"/);
  assert.match(block, /#334155/);
  assert.match(block, /#94A3B8/);
});

test('the bands and strips stay see-through so the dark measures read in light mode', () => {
  assert.match(SVG, /sheet-handle-profile[^>]*fillOpacity=\{isDark \? 0\.6 : 0\.45\}/);
  assert.match(SVG, /piece-handle-strip[\s\S]*?fillOpacity=\{isDark \? 0\.6 : 0\.45\}/);
});

test('a plain panel draws nothing more: strip and bands are behind their conditions only', () => {
  assert.equal((SVG.match(/piece-handle-strip/g) || []).length, 1);
  assert.match(SVG, /\{p\.handleSide && \(\s*<rect\s+data-testid="piece-handle-strip"/);
});

test('the plan legend names the handle panel', () => {
  assert.ok(SOURCE.includes("t('atelier.plan.handlePanel')"));
  assert.match(SOURCE, /data-testid="cut-plan-handle-legend"/);
});
