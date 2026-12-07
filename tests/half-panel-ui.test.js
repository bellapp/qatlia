const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Débitage avec demi-panneau » on screen: the box and the choice of direction
// on the panel card, the half on the plan, the count and the price detail.
// Source-text assertions, like tests/panel-handle-profile-ui.test.js.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const catalogs = {
  fr: loadTsModule('src/i18n/messages/fr.ts').fr,
  en: loadTsModule('src/i18n/messages/en.ts').en,
  ar: loadTsModule('src/i18n/messages/ar.ts').ar,
};

const KEYS = [
  'atelier.stock.halfToggle',
  'atelier.stock.halfToggleAria',
  'atelier.stock.halfCutAria',
  'atelier.stock.halfHorizontal',
  'atelier.stock.halfVertical',
  'atelier.plan.halfPanel',
  'atelier.cost.sheetsCountHalf.one',
  'atelier.cost.sheetsCountHalf.many',
  'atelier.cost.sheetsCountHalfOnly',
  'atelier.cost.detail.halfPanel',
  'atelier.unplaced.halfPanel',
  'atelier.unplaced.halfPanelHint',
];

const at = (catalog, key) => key.split('.').reduce((node, k) => (node == null ? node : node[k]), catalog);

test('the half panel keys exist, non-empty, in fr, en and ar', () => {
  for (const [locale, catalog] of Object.entries(catalogs)) {
    for (const key of KEYS) {
      const value = at(catalog, key);
      assert.equal(typeof value, 'string', `${locale} ${key}`);
      assert.ok(value.trim().length > 0, `${locale} ${key} is empty`);
    }
  }
});

test('the arabic texts contain arabic letters', () => {
  for (const key of KEYS) assert.match(at(catalogs.ar, key), /[؀-ۿ]/, key);
});

test('the french texts are the brief ones', () => {
  const fr = catalogs.fr.atelier;
  assert.equal(fr.stock.halfToggle, 'Débitage avec demi-panneau');
  assert.equal(fr.stock.halfToggleAria, 'Le dernier panneau du plan est un demi-panneau');
  assert.equal(fr.stock.halfCutAria, 'Sens du demi-panneau');
  assert.equal(fr.stock.halfHorizontal, 'Horizontal');
  assert.equal(fr.stock.halfVertical, 'Vertical');
  assert.equal(fr.plan.halfPanel, 'Demi-panneau');
  assert.deepEqual(fr.cost.sheetsCountHalf, { one: '{count} panneau et demi', many: '{count} panneaux et demi' });
  assert.equal(fr.cost.sheetsCountHalfOnly, 'un demi-panneau');
  assert.equal(fr.cost.detail.halfPanel, 'Demi-panneau');
  assert.equal(fr.unplaced.halfPanel, 'ne tient pas sur le demi-panneau');
  assert.equal(fr.unplaced.halfPanelHint, 'Décochez « Débitage avec demi-panneau » pour les placer sur un panneau entier.');
});

test('the english and arabic texts are the brief ones', () => {
  const en = catalogs.en.atelier;
  assert.equal(en.stock.halfToggle, 'Cut with a half panel');
  assert.equal(en.stock.halfToggleAria, 'The last panel of the plan is a half panel');
  assert.equal(en.stock.halfCutAria, 'Direction of the half panel');
  assert.equal(en.stock.halfHorizontal, 'Horizontal');
  assert.equal(en.stock.halfVertical, 'Vertical');
  assert.equal(en.plan.halfPanel, 'Half panel');
  assert.deepEqual(en.cost.sheetsCountHalf, { one: '{count}½ panels', many: '{count}½ panels' });
  assert.equal(en.cost.sheetsCountHalfOnly, 'half a panel');
  assert.equal(en.cost.detail.halfPanel, 'Half panel');
  assert.equal(en.unplaced.halfPanel, 'does not fit on the half panel');
  assert.equal(en.unplaced.halfPanelHint, 'Untick “Cut with a half panel” to place them on a whole panel.');

  const ar = catalogs.ar.atelier;
  assert.equal(ar.stock.halfToggle, 'التفصيل بنص لوح');
  assert.equal(ar.stock.halfToggleAria, 'اللوح الأخير في المخطط نص لوح');
  assert.equal(ar.stock.halfCutAria, 'اتجاه نص اللوح');
  assert.equal(ar.stock.halfHorizontal, 'أفقي');
  assert.equal(ar.stock.halfVertical, 'عمودي');
  assert.equal(ar.plan.halfPanel, 'نص لوح');
  assert.equal(ar.cost.sheetsCountHalf.many, '{count} ألواح ونص');
  assert.equal(ar.cost.sheetsCountHalfOnly, 'نص لوح');
  assert.equal(ar.cost.detail.halfPanel, 'نص لوح');
  assert.equal(ar.unplaced.halfPanel, 'ما كتدخلش فنص اللوح');
  assert.equal(ar.unplaced.halfPanelHint, 'حيّد العلامة من « التفصيل بنص لوح » باش يتحطّو فلوح كامل.');
});

test('panelCountLabel counts the half with the real catalogs', () => {
  const { panelCountLabel } = loadTsModule('src/lib/panel-count-label.ts');
  const { translate, translatePlural } = loadTsModule('src/i18n/index.ts');
  const label = (locale, sheetsUsed, hasHalf) => panelCountLabel(
    (key) => translate(locale, key),
    (base, count) => translatePlural(locale, base, count),
    'atelier.cost.sheetsCount',
    sheetsUsed,
    hasHalf,
  );
  assert.equal(label('fr', 4, true), '3 panneaux et demi');
  assert.equal(label('fr', 2, true), '1 panneau et demi');
  assert.equal(label('fr', 1, true), 'un demi-panneau');
  assert.equal(label('fr', 4, false), '4 panneaux');
  assert.equal(label('fr', 1, false), '1 panneau');
  assert.equal(label('en', 4, true), '3½ panels');
  assert.equal(label('en', 1, true), 'half a panel');
  assert.equal(label('en', 4, false), '4 panels');
  assert.equal(label('ar', 4, true), '3 ألواح ونص');
  assert.equal(label('ar', 1, true), 'نص لوح');
});

test('HalfPanelChoice: a box, a group of two direction buttons with an icon and the half size', () => {
  const src = read('src/components/atelier/HalfPanelChoice.tsx');
  assert.match(src, /type="checkbox"/);
  assert.match(src, /checked=\{value !== undefined\}/);
  assert.match(src, /aria-label=\{t\('atelier\.stock\.halfToggleAria'\)\}/);
  assert.match(src, /t\('atelier\.stock\.halfToggle'\)/);
  // Ticked, the default direction is vertical; unticked, the option goes (undefined, never null).
  assert.match(src, /onChange\(e\.target\.checked \? 'vertical' : undefined\)/);
  assert.ok(!/\bnull\b/.test(src), 'the option is never set to null');
  assert.match(src, /role="group"/);
  assert.match(src, /aria-label=\{t\('atelier\.stock\.halfCutAria'\)\}/);
  assert.match(src, /<button/);
  assert.match(src, /aria-pressed=\{value === cut\}/);
  assert.match(src, /atelier\.stock\.halfHorizontal/);
  assert.match(src, /atelier\.stock\.halfVertical/);
  assert.match(src, /aria-label=\{label\}/);
  assert.match(src, /title=\{label\}/);
  assert.match(src, /<svg/);
  assert.match(src, /halfPanelSize\(sheet, cut\)/);
  assert.match(src, /formatDisplayValue\(/);
  assert.match(src, /dir="ltr"/);
  assert.match(src, /bg-brand-400 text-slate-950/);
  // The icon is geometry: never mirrored in RTL.
  assert.ok(!/rtl:/.test(src), 'no rtl: variant');
  assert.ok(!/scale-x/.test(src), 'no scale-x flip');
});

test('page.tsx shows the half panel box only on a plain 2D panel', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  assert.match(src, /import \{ HalfPanelChoice \} from '@\/components\/atelier\/HalfPanelChoice'/);
  const use = src.indexOf('<HalfPanelChoice');
  assert.ok(use > 0, 'HalfPanelChoice is rendered');
  assert.match(src.slice(use - 120, use), /\{cutMode !== '1d' && !activeSheet\.hasHandleProfile && \(\s*$/);
  const call = src.slice(use, src.indexOf('/>', use));
  assert.match(call, /sheet=\{activeSheet\}/);
  assert.match(call, /value=\{options\.halfLastPanel\}/);
  assert.match(call, /displayUnit=\{displayUnit\}/);
  // After the J handle row.
  assert.ok(use > src.indexOf("t('atelier.stock.handleToggle')"));
});

test('page.tsx drops the half option key when unticked, and a stored non-direction value', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  const use = src.indexOf('<HalfPanelChoice');
  const call = src.slice(use, src.indexOf('/>', use));
  // The key is taken out, never left as undefined or null.
  assert.match(call, /halfLastPanel: _previousHalf/);
  // Restored drafts and the request go through optionsWithoutStockOverride: it keeps only a real direction.
  const helper = src.slice(src.indexOf('const optionsWithoutStockOverride'), src.indexOf('Vision extraction returns raw'));
  assert.match(helper, /isHalfCut\(/);
});

test('the plan draws the sheet of the plan, not the panel card', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  // Only the half sheet reads the plan's size: a 1D bar result has `height: 1`,
  // and a whole sheet keeps drawing as it always did.
  assert.match(src, /const halfPlanSheet = result\?\.halfPanel\?\.sheetIndex === activeSheetIndex \? currentSheet : null;/);
  assert.match(src, /const planSheetSize = \{ width: halfPlanSheet\?\.width \?\? activeSheet\.width, height: halfPlanSheet\?\.height \?\? activeSheet\.height \}/);
  const start = src.indexOf('data-testid="cut-plan-frame"');
  const end = src.indexOf('data-testid="cost-detail"');
  assert.ok(start > 0 && end > start);
  const plan = src.slice(start, end);
  assert.ok(!plan.includes('activeSheet.width'), 'the plan reads planSheetSize.width');
  assert.ok(!plan.includes('activeSheet.height'), 'the plan reads planSheetSize.height');
  assert.match(plan, /viewBox=\{`0 0 \$\{planSheetSize\.width\} \$\{planSheetSize\.height\}`\}/);
  assert.match(plan, /aspectRatio: `\$\{planSheetSize\.width\} \/ \$\{planSheetSize\.height\}`/);
  assert.match(plan, /<mask id="locate-holes"[^>]*width=\{planSheetSize\.width\} height=\{planSheetSize\.height\}/);
  // The corner readout names the half: the word from xs (400px) up, « ½ » below,
  // so it does not run under the zoom buttons on a phone.
  const half = plan.indexOf('result.halfPanel?.sheetIndex === activeSheetIndex');
  assert.ok(half > 0, 'the readout checks the half sheet');
  const mention = plan.slice(half, half + 300);
  assert.match(mention, /<span className="xs:hidden">½ <\/span>/);
  assert.match(mention, /<span className="hidden xs:inline">\{t\('atelier\.plan\.halfPanel'\)\} <\/span>/);
  const config = read('tailwind.config.ts');
  assert.match(config, /xs: '400px'/);
});

test('page.tsx counts the half, names the unplaced reason, the hint and the half price line', () => {
  const src = read('src/app/(site)/atelier/page.tsx');
  assert.ok(!src.includes("tn('atelier.cost.sheetsCount', result.sheetsUsed)"));
  const counts = src.match(/panelCountLabel\(t, tn, 'atelier\.cost\.sheetsCount', result\.sheetsUsed, !!result\.halfPanel\)/g) || [];
  assert.equal(counts.length, 2);
  assert.match(src, /import \{ panelCountLabel \} from '@\/lib\/panel-count-label'/);
  // The sheets tile: « ½ » alone, or « 3½ ».
  assert.match(src, /`\$\{[^`]*whole[^`]*\}½`/);
  assert.match(src, /u\.unplacedReasonCode === 'half_panel'[\s\S]{0,80}t\('atelier\.unplaced\.halfPanel'\)/);
  assert.match(src, /result\.unplacedPieces\.some\(\(u\) => u\.unplacedReasonCode === 'half_panel'\)[\s\S]{0,300}t\('atelier\.unplaced\.halfPanelHint'\)/);
  assert.match(src, /panel\.half \? t\('atelier\.cost\.detail\.halfPanel'\) : t\('atelier\.cost\.detail\.panel'\)/);
});
