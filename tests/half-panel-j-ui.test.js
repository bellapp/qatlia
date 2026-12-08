const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Débitage avec demi-panneau » on a J handle panel: the box is there, the icon
// draws the profile bands, the button says how many handles the half keeps, and
// the plan draws one band per profile the sheet carries.
// Source-text assertions, like tests/half-panel-ui.test.js.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const catalogs = {
  fr: loadTsModule('src/i18n/messages/fr.ts').fr,
  en: loadTsModule('src/i18n/messages/en.ts').en,
  ar: loadTsModule('src/i18n/messages/ar.ts').ar,
};

test('the two handle texts exist in fr, en and ar', () => {
  const expected = {
    fr: { halfTwoHandles: '2 poignées', halfOneHandle: '1 poignée' },
    en: { halfTwoHandles: '2 handles', halfOneHandle: '1 handle' },
    ar: { halfTwoHandles: 'مقبضين', halfOneHandle: 'مقبض واحد' },
  };
  for (const [locale, texts] of Object.entries(expected)) {
    for (const [key, text] of Object.entries(texts)) {
      assert.equal(catalogs[locale].atelier.stock[key], text, `${locale} ${key}`);
    }
  }
});

test('page.tsx shows the box on every 2D panel, J included, and passes hasHandleProfile', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  const use = src.indexOf('<HalfPanelChoice');
  assert.ok(use > 0, 'HalfPanelChoice is rendered');
  const before = src.slice(use - 120, use);
  assert.match(before, /\{cutMode !== '1d' && \(\s*$/);
  assert.ok(!/hasHandleProfile/.test(before), 'no condition on the J handle');
  assert.ok(!src.includes('not yet\n                  for a J handle panel'), 'the « not yet for a J » comment is gone');
  assert.ok(!/not yet\s+for a J handle panel/.test(src), 'the « not yet for a J » comment is gone');
  const call = src.slice(use, src.indexOf('/>', use));
  assert.match(call, /sheet=\{activeSheet\}/);
});

test('HalfPanelChoice: ticking gives vertical on a J panel too, no J-specific default', () => {
  const src = read('src/components/atelier/HalfPanelChoice.tsx');
  assert.match(src, /onChange\(e\.target\.checked \? 'vertical' : undefined\)/);
  assert.match(src, /hasHandleProfile\?: boolean/);
});

test('HalfPanelChoice: on a J panel the button names the handles and the size comes from halfPanelSize', () => {
  const src = read('src/components/atelier/HalfPanelChoice.tsx');
  assert.match(src, /atelier\.stock\.halfTwoHandles/);
  assert.match(src, /atelier\.stock\.halfOneHandle/);
  assert.match(src, /sheet\.hasHandleProfile/);
  assert.match(src, /cut === 'horizontal' \? 'atelier\.stock\.halfTwoHandles' : 'atelier\.stock\.halfOneHandle'/);
  assert.match(src, /halfPanelSize\(sheet, cut\)/);
  // The icon stays geometry: never mirrored in RTL.
  assert.ok(!/rtl:/.test(src), 'no rtl: variant');
  assert.ok(!/scale-x/.test(src), 'no scale-x flip');
});

test('HalfPanelChoice: the J icon is drawn at the typed proportion, with the profile bands', () => {
  const src = read('src/components/atelier/HalfPanelChoice.tsx');
  assert.match(src, /halfIconGeometry\(sheet, cut\)/);
  assert.match(src, /geometry\.bands\.map\(/);
  const { halfIconGeometry } = loadTsModule('src/components/atelier/half-icon-geometry.ts');
  // Plain panel: standing up, as before.
  const plain = halfIconGeometry({ width: 278, height: 208 }, 'vertical');
  assert.ok(plain.height > plain.width, 'a plain panel stands up');
  assert.deepEqual(plain.bands, []);
  // J panel typed 208 high × 278 wide: lying, wider than high.
  const j = halfIconGeometry({ height: 208, width: 278, hasHandleProfile: true }, 'horizontal');
  assert.ok(j.width > j.height, 'the J icon keeps the typed proportion');
  // Horizontal: both profiles drawn on the kept (top) half; saw across the profiles.
  assert.equal(j.bands.length, 2);
  assert.equal(j.bands[0].x, j.inset);
  assert.ok(j.bands[1].x + j.bands[1].width <= j.width - j.inset + 1e-9);
  assert.ok(j.bands.every((b) => b.y === j.inset && b.height <= j.height / 2), 'bands stay on the kept half');
  assert.ok(j.saw.y1 === j.saw.y2, 'the saw runs across the profiles');
  assert.deepEqual(j.kept, { x: j.inset, y: j.inset, width: j.width - 2 * j.inset, height: (j.height - 2 * j.inset) / 2 });
  // Vertical: kept half on the left, the saw parallel to the profiles, one band on the kept half's left,
  // the right profile is not drawn (it is on the part that is not kept).
  const jv = halfIconGeometry({ height: 208, width: 278, hasHandleProfile: true }, 'vertical');
  assert.ok(jv.saw.x1 === jv.saw.x2, 'the saw runs parallel to the profiles');
  assert.equal(jv.kept.x, jv.inset);
  assert.equal(jv.kept.width, (jv.width - 2 * jv.inset) / 2);
  assert.equal(jv.bands.length, 1);
  assert.equal(jv.bands[0].x, jv.inset);
});

test('page.tsx draws one profile band per side of planHandleSides', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  assert.match(src, /planHandleSides,|planHandleSides\b[^;]*from '@\/lib\/cutting\/handle-panel'/);
  const start = src.indexOf('data-testid="sheet-handle-profile"');
  assert.ok(start > 0);
  const block = src.slice(start, src.indexOf('</g>', start));
  assert.match(block, /planHandleSides\(result, activeSheetIndex\)\.map\(/);
  assert.equal((block.match(/<rect/g) || []).length, 1, 'a single rect, repeated per side');
  assert.match(block, /side === 'left' \? 0 : planSheetSize\.width - planBandWidth/);
});
