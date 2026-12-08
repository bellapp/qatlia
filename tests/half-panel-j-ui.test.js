const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Débitage avec demi-panneau » on a J handle panel: the box is gone from the
// atelier (« Quantité panneaux » replaced it); the handle texts and the icon
// geometry stay, and the plan draws one band per profile the sheet carries.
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

test('the atelier no longer renders HalfPanelChoice, on a J panel either', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  assert.ok(!src.includes('<HalfPanelChoice'), 'the box is gone');
  // A J panel gets the stock list instead: each line names its handles (tests/stock-rows-ui.test.js).
  assert.match(src, /<StockRows/);
});

test('the J half icon is drawn at the typed proportion, with the profile bands', () => {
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
