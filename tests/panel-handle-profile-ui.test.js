const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// The « Poignée intégrée (J) » box on screen: panel page form, panel row,
// atelier stock card. Source-text assertions, like tests/payment-wallet.test.js.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const catalogs = {
  fr: loadTsModule('src/i18n/messages/fr.ts').fr,
  en: loadTsModule('src/i18n/messages/en.ts').en,
  ar: loadTsModule('src/i18n/messages/ar.ts').ar,
};

const KEYS = [
  ['atelier', 'stock', 'handleToggle'],
  ['atelier', 'stock', 'handleToggleAria'],
  ['atelier', 'stock', 'handleLying'],
  ['atelier', 'stock', 'handleBadge'],
  ['atelier', 'plan', 'handlePanel'],
  ['atelier', 'unplaced', 'handleBothSides'],
];

const at = (catalog, keys) => keys.reduce((node, key) => (node == null ? node : node[key]), catalog);

test('the six handle keys exist, non-empty, in fr, en and ar', () => {
  for (const [locale, catalog] of Object.entries(catalogs)) {
    for (const keys of KEYS) {
      const value = at(catalog, keys);
      assert.equal(typeof value, 'string', `${locale} ${keys.join('.')}`);
      assert.ok(value.trim().length > 0, `${locale} ${keys.join('.')} is empty`);
    }
  }
});

test('the arabic texts contain arabic letters and the fr texts are the brief ones', () => {
  for (const keys of KEYS) assert.match(at(catalogs.ar, keys), /[؀-ۿ]/, keys.join('.'));
  assert.equal(catalogs.fr.atelier.stock.handleToggle, 'Poignée intégrée (J)');
  assert.equal(catalogs.fr.atelier.stock.handleBadge, 'Poignée J');
  assert.equal(catalogs.fr.atelier.plan.handlePanel, 'Panneau à poignée J');
  assert.equal(catalogs.ar.atelier.stock.handleToggle, 'مقبض مدمج (J)');
  assert.equal(catalogs.ar.atelier.plan.handlePanel, 'لوحة بمقبض J');
});

// The first measure (height) goes across a J panel (owner, 2026-12-03): it is
// the one that can reach both handles.
test('a piece whose height is as wide as the panel or wider is told so', () => {
  // After the dash of the unplaced list: lower case, and it says what to do.
  assert.equal(catalogs.fr.atelier.unplaced.handleBothSides, 'hauteur aussi grande ou plus grande que la largeur du panneau : elle toucherait les deux poignées. Si la poignée est sur le grand côté, écrivez cette mesure en second.');
  assert.equal(catalogs.en.atelier.unplaced.handleBothSides, "height equal to or more than the panel's width: it would touch both handles. If the handle is on the long side, enter that measure second.");
  assert.equal(catalogs.ar.atelier.unplaced.handleBothSides, 'الارتفاع ديالها بحال عرض اللوحة ولا كثر: غادي تلمس جوج مقابض. إلا كان المقبض فالجنب الطويل، كتب داك القياس هو الثاني.');
});

test('PanelForm binds a box to hasHandleProfile, warns on a lying panel, disables the horizontal grain', () => {
  const src = read('src/components/panels/PanelForm.tsx');
  assert.match(src, /atelier\.stock\.handleToggle'/);
  assert.match(src, /checked=\{values\.hasHandleProfile\}/);
  assert.match(src, /isLyingHandlePanel\(/);
  assert.match(src, /atelier\.stock\.handleLying/);
  // Ticking the box puts the grain back along the height.
  assert.match(src, /grainOrientation: checked \? 'vertical'/);
  // The horizontal radio is disabled while the box is ticked.
  assert.match(src, /disabled=\{[^}]*hasHandleProfile[^}]*\}/);
});

test('PanelRow shows the handle badge when the panel has the handle', () => {
  const src = read('src/components/panels/PanelRow.tsx');
  assert.match(src, /preset\.hasHandleProfile\s*\?[\s\S]{0,200}atelier\.stock\.handleBadge/);
});

test('the atelier card has the box, the warning and a disabled horizontal grain button', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  assert.match(src, /checked=\{!!activeSheet\.hasHandleProfile\}/);
  assert.match(src, /atelier\.stock\.handleToggleAria/);
  assert.match(src, /isLyingHandlePanel\(activeSheet\)/);
  assert.match(src, /atelier\.stock\.handleLying/);
  assert.match(src, /disabled=\{[^}]*hasHandleProfile[^}]*\}/);
});

test('the atelier card hides the handle box and its warning for bars (1D)', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  const box = src.indexOf('checked={!!activeSheet.hasHandleProfile}');
  const warning = src.indexOf("t('atelier.stock.handleLying')");
  assert.ok(box > 0 && warning > box);
  // The whole row, box and warning, sits under one 2D-only condition.
  const open = src.lastIndexOf("{cutMode !== '1d' && (", box);
  assert.ok(open > 0, 'the row is under a 2D-only condition');
  // The condition opens on the row itself (box first), not on an earlier block.
  assert.match(src.slice(open, box), /^\{cutMode !== '1d' && \(\s*<div className="flex flex-wrap items-center gap-x-3[^"]*">\s*<label[^>]*>\s*<input\s*type="checkbox"\s*$/);
  // And closes right after the warning: </p>, its own )}, the row's </div>, then )}.
  assert.match(src.slice(warning, warning + 400), /<\/p>\s*\)\}\s*<\/div>\s*\)\}/);
});

test('the atelier carries hasHandleProfile from a saved panel, to the card panel and in the list labels', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  // Choosing a saved panel copies the handle attribute onto the sheet.
  const start = src.indexOf('const preset = allPresets.find');
  assert.ok(start > 0);
  const pick = src.slice(start, src.indexOf('repriceResult({ sheet: nextSheet })', start));
  assert.match(pick, /preset\.hasHandleProfile/);
  // The card panel (for saving) and the list label carry it too.
  const card = src.slice(src.indexOf('const cardPanel: NewPanelPreset'), src.indexOf('const listPanel ='));
  assert.match(card, /hasHandleProfile/);
  const details = src.slice(src.indexOf('const presetDetails'), src.indexOf('Prices the plan on screen again'));
  assert.match(details, /p\.hasHandleProfile[\s\S]{0,100}atelier\.stock\.handleBadge/);
});
