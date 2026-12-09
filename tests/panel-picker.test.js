const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent } = require('./helpers/render-component');

// Owner request, 2026-12-09: the list of saved panels is long; the picker of
// the atelier gets a search field. Pure search (src/lib/panel-search.ts), a
// server render of the closed picker, and source checks of its keyboard and of
// page.tsx, like tests/stock-rows-ui.test.js.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const COMPONENT = 'src/components/atelier/PanelPicker.tsx';
const PAGE = 'src/app/(site)/atelier/page.tsx';

const { normalizeForSearch, matchesSearch, filterBySearch } = loadTsModule('src/lib/panel-search.ts');

const PANELS = [
  { id: 'a', name: 'Blanc lisse 18 mm', details: 'Blanc lisse / Polaire · 530 MAD 031' },
  { id: 'b', name: 'Gris perle 18 mm', details: 'Gris perle / Gris clair · 600 MAD 044' },
  { id: 'c', name: 'Chêne 38H / 208 18 mm', details: 'Bois clair naturel · عروق رأسية · 720 MAD' },
  { id: 'd', name: 'Rahli (رحلي) 18 mm', details: 'Brun rougeâtre / Acajou · 690 MAD' },
];
const textOf = (p) => `${p.name} — ${p.details}`;
const ids = (query) => filterBySearch(PANELS, query, textOf).map((p) => p.id);

test('search: empty finds every panel, in the list order', () => {
  assert.deepEqual(ids(''), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids('   '), ['a', 'b', 'c', 'd']);
});

test('search: every word, in any order, any case', () => {
  assert.deepEqual(ids('gris'), ['b']);
  assert.deepEqual(ids('PERLE gris'), ['b']);
  assert.deepEqual(ids('blanc 530'), ['a']);
  assert.deepEqual(ids('blanc 600'), []);
  assert.deepEqual(ids('18 mm'), ['a', 'b', 'c', 'd']);
});

test('search: colour, price and grain count, not only the name', () => {
  assert.deepEqual(ids('clair'), ['b', 'c']);
  assert.deepEqual(ids('720'), ['c']);
  assert.deepEqual(ids('acajou'), ['d']);
});

test('search: accents are ignored both ways', () => {
  assert.deepEqual(ids('chene'), ['c']);
  assert.deepEqual(ids('rougeatre'), ['d']);
  assert.deepEqual(ids('Chêne'), ['c']);
});

test('search: Arabic letters forms and short vowels are ignored', () => {
  assert.deepEqual(ids('رحلي'), ['d']);
  assert.deepEqual(ids('راسيه'), ['c'], 'أ → ا and ة → ه');
  assert.deepEqual(ids('عُرُوق'), ['c'], 'short vowels');
  assert.equal(normalizeForSearch('  Gris   Perle '), 'gris perle');
  assert.equal(matchesSearch('Rahli', 'x'), false);
});

// ─── The picker ───────────────────────────────────────────────────────────

const render = (props, locale = 'fr') =>
  renderComponent(COMPONENT, 'PanelPicker', {
    value: '', options: PANELS, onPick: () => {}, 'aria-label': 'Choisir un panneau', ...props,
  }, locale);

test('PanelPicker closed: a button with the placeholder, no list yet', () => {
  const html = render({});
  assert.match(html, /<button[^>]*data-testid="panel-picker"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-haspopup="listbox"/);
  assert.ok(html.includes('Choisir un de mes panneaux…'));
  assert.ok(!html.includes('role="listbox"'));
  assert.ok(!html.includes('panel-picker-search'));
});

test('PanelPicker closed: the panel picked is shown with its details', () => {
  const html = render({ value: 'b' });
  assert.ok(html.includes('Gris perle 18 mm — Gris perle / Gris clair · 600 MAD 044'));
  assert.ok(!html.includes('Choisir un de mes panneaux…'));
});

test('PanelPicker: search field, keyboard and closing', () => {
  const src = read(COMPONENT);
  assert.match(src, /filterBySearch\(options, query, optionText\)/);
  // Opening puts the keyboard in the search field.
  assert.match(src, /searchRef\.current\?\.focus\(\);/);
  // Arrows move, Enter picks the highlighted panel, Escape closes.
  for (const key of ['ArrowDown', 'ArrowUp', 'Enter', 'Escape']) assert.ok(src.includes(`event.key === '${key}'`), key);
  assert.match(src, /const option = shown\[active\];\s*if \(option\) pick\(option\.id\);/);
  // A click outside closes; a pick closes and clears the search.
  assert.match(src, /document\.addEventListener\('pointerdown', onDown\)/);
  assert.match(src, /const close = \(refocus: boolean\) => \{\s*setOpen\(false\);\s*setQuery\(''\);/);
  // Typing starts again from the first panel found; nothing found says so.
  assert.match(src, /onChange=\{\(e\) => \{ setQuery\(e\.target\.value\); setActive\(0\); \}\}/);
  assert.match(src, /t\('atelier\.stock\.presetNoMatch'\)/);
  assert.match(src, /placeholder=\{t\('atelier\.stock\.presetSearch'\)\}/);
});

test('the search texts in fr, en and ar', () => {
  const expected = {
    fr: { presetSearch: 'Chercher un panneau…', presetSearchAria: 'Chercher dans mes panneaux', presetNoMatch: 'Aucun panneau ne correspond.' },
    en: { presetSearch: 'Search a panel…', presetSearchAria: 'Search my panels', presetNoMatch: 'No panel matches.' },
    ar: { presetSearch: 'قلّب على لوح…', presetSearchAria: 'قلّب ف ألواحي', presetNoMatch: 'ما لقينا حتى لوح.' },
  };
  for (const [locale, texts] of Object.entries(expected)) {
    const catalog = loadTsModule(`src/i18n/messages/${locale}.ts`)[locale];
    for (const [key, text] of Object.entries(texts)) assert.equal(catalog.atelier.stock[key], text, `${locale} ${key}`);
  }
});

test('page.tsx: the panel of the card is picked through PanelPicker, the native select is gone', () => {
  const src = read(PAGE);
  assert.match(src, /import \{ PanelPicker \} from '@\/components\/atelier\/PanelPicker'/);
  const use = src.indexOf('<PanelPicker');
  assert.ok(use > 0);
  const call = src.slice(use, src.indexOf('setPickedPresetId(preset.id);', use));
  assert.match(call, /value=\{listPanel\?\.id \?\? ''\}/);
  assert.match(call, /options=\{savedPresets\.map\(\(p\) => \(\{ id: p\.id, name: p\.name, details: presetDetails\(p\) \}\)\)\}/);
  assert.match(call, /onPick=\{\(id\) => \{\s*const preset = allPresets\.find\(\(p\) => p\.id === id\);/);
  assert.ok(!src.includes("<optgroup label={t('atelier.stock.presetSaved')}>"));
});
