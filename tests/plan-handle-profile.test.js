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

test('the plan SVG draws the handle profile only for a handle panel', () => {
  assert.ok(SVG_START > 0);
  const at = SVG.indexOf('data-testid="sheet-handle-profile"');
  assert.ok(at > 0, 'the profile is in the plan SVG');
  assert.match(SVG.slice(0, at), /activeSheet\.hasHandleProfile && \(\s*<g\s*$/, 'under the handle condition');
});

test('the two bands sit at x=0 and at the right edge, 1.2 cm wide, over the sheet height', () => {
  const at = SVG.indexOf('data-testid="sheet-handle-profile"');
  const block = SVG.slice(at, SVG.indexOf('</g>', at));
  assert.match(block, /x="0"/);
  assert.match(block, /x=\{activeSheet\.width - 1\.2\}/);
  assert.equal((block.match(/width="1\.2"/g) || []).length, 2);
  assert.equal((block.match(/height=\{activeSheet\.height\}/g) || []).length, 2);
  assert.match(block, /#334155/);
  assert.match(block, /#94A3B8/);
  assert.match(block, /pointerEvents="none"/);
});

test('the profile is drawn over the sheet and the pieces, under every text', () => {
  const at = (marker) => {
    const i = SVG.indexOf(marker);
    assert.ok(i > 0, `${marker} is in the plan SVG`);
    return i;
  };
  const bg = at('sheetBgD)');
  const offcutRects = at('data-testid="offcut-svg-rect"');
  const pieceRects = at('<rect x={p.x} y={p.y}');
  const edges = at('data-testid="cut-plan-edges"');
  const profile = at('data-testid="sheet-handle-profile"');
  const offcutMeasures = at('data-testid="offcut-svg-measures"');
  const pieceLabels = at('data-testid="piece-svg-label"');
  assert.ok(bg < offcutRects && offcutRects < pieceRects && pieceRects < edges, 'rects first');
  assert.ok(edges < profile, 'the band is over the pieces and their chants');
  assert.ok(profile < offcutMeasures && profile < pieceLabels, 'the band is under offcut measures and piece labels');
  // No text before the band: every <text> / PlanMeasures comes after it.
  assert.equal(SVG.slice(0, profile).includes('<text'), false);
  assert.equal(SVG.slice(0, profile).includes('<PlanMeasures'), false);
});

test('the plan legend names the handle panel', () => {
  assert.ok(SOURCE.includes("t('atelier.plan.handlePanel')"));
  assert.match(SOURCE, /data-testid="cut-plan-handle-legend"/);
});
