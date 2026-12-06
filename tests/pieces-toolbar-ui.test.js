const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// Owner's choice 2026-12-06 (mock-up « Barre des pièces », B + C): the pieces
// toolbar wrapped over three untidy lines. Now two stable rows at every width:
// the search with its counter, then « Importer ▾ » and the list actions. Ticked
// pieces turn the second row into a selection bar that names how many are
// touched. « Tout » becomes the select-all box of the table header.

const ROOT = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'src/components/PiecesManager.tsx'), 'utf8');
const { translate, translatePlural } = loadTsModule(path.join(ROOT, 'src/i18n/index.ts'));
const toolbar = source.slice(source.indexOf('data-testid="pieces-toolbar"'), source.indexOf('{activePanel && ('));

test('the counter sits inside the search field, which takes the whole first row', () => {
  const search = toolbar.slice(toolbar.indexOf('data-testid="pieces-search"'), toolbar.indexOf('data-testid="pieces-actions"'));
  assert.match(search, /focus-within:/, 'the field, not the bare input, shows the focus');
  assert.match(search, /pieces\.filterAria/);
  assert.match(search, /pieces\.counts/, 'the counter is in the field');
  assert.doesNotMatch(search, /hidden sm:inline[^"]*"[^>]*>\s*\{t\('pieces\.counts'/, 'no longer hidden on a phone');
});

test('one « Importer » button opens a menu with paste and file', () => {
  assert.match(toolbar, /aria-haspopup="menu"/);
  assert.match(toolbar, /aria-label=\{t\('pieces\.importMenuAria'\)\}/, 'not just « Importer »: the paste panel has its own « Importer » button');
  const menu = toolbar.slice(toolbar.indexOf('role="menu"'));
  const paste = menu.indexOf("openImportPanel('import')");
  const file = menu.indexOf("openImportPanel('file')");
  assert.ok(paste > 0 && file > paste, 'paste first, then the file');
  assert.equal((menu.match(/role="menuitem"/g) || []).length, 2);
  assert.match(menu, /pieces\.pasteExcel/);
  assert.match(menu, /pieces\.file\.open/);
  // The two old chips are gone from the toolbar.
  assert.doesNotMatch(toolbar, /setActivePanel\(activePanel === 'import' \? null : 'import'\)/);
  assert.doesNotMatch(toolbar, /setActivePanel\(activePanel === 'file' \? null : 'file'\)/);
  // The menu closes on Escape and on a press outside.
  assert.match(source, /event\.key === 'Escape'[\s\S]{0,120}setImportMenuOpen\(false\)/);
  assert.match(source, /importMenuRef\.current\?\.contains/);
});

test('« Tout » left the toolbar for a select-all box in the table header', () => {
  assert.doesNotMatch(source, /t\('pieces\.selectAll'\)/);
  assert.doesNotMatch(source, /t\('pieces\.deselectAll'\)/);
  const header = source.slice(source.indexOf('data-testid="pieces-select-all"') - 300, source.indexOf('data-testid="pieces-select-all"') + 1000);
  assert.match(header, /onClick=\{handleSelectAll\}/);
  assert.match(header, /pieces\.selectAllAria/);
  assert.match(header, /SquareMinus/, 'a partial selection shows as such');
});

test('ticked pieces turn the action row into a selection bar with its count', () => {
  const bar = toolbar.slice(toolbar.indexOf('data-testid="pieces-selection-bar"'));
  assert.match(toolbar, /selectedCount === 0 \?/);
  assert.match(bar, /tn\('pieces\.selection\.count', selectedCount\)/);
  assert.match(bar, /onClick=\{\(\) => setSelectedIds\(new Set\(\)\)\}/, '✕ unticks everything');
  assert.match(bar, /onClick=\{handleSwapAll\}/);
  assert.match(bar, /onClick=\{handleDeleteSelected\}/);
  // Counted on the list as it is, not on ids of pieces deleted since.
  assert.match(source, /const selectedCount = pieces\.filter\(\(piece\) => selectedIds\.has\(piece\.id \|\| ''\)\)\.length;/);
});

test('the export says what it does, with a download icon', () => {
  const exp = toolbar.slice(toolbar.indexOf('onClick={handleExportCsv}') - 200, toolbar.indexOf('onClick={handleExportCsv}') + 700);
  assert.match(exp, /<Download /);
  assert.match(exp, /pieces\.exportShort/);
  assert.doesNotMatch(source, /FileSpreadsheet/);
});

test('the new words exist in the three languages', () => {
  for (const locale of ['fr', 'en', 'ar']) {
    for (const key of ['pieces.importMenu', 'pieces.importMenuAria', 'pieces.importPasteHint', 'pieces.importFileHint', 'pieces.exportShort', 'pieces.selectAllAria', 'pieces.deselectAllAria', 'pieces.swapSelected', 'pieces.deleteSelected', 'pieces.clearSelectionAria']) {
      assert.notEqual(translate(locale, key), key, `${locale}: ${key}`);
    }
    const two = translatePlural(locale, 'pieces.selection.count', 2);
    assert.ok(two.includes('2'), `${locale}: the count is shown`);
  }
  assert.equal(translatePlural('fr', 'pieces.selection.count', 1), '1 sélectionnée');
  assert.equal(translatePlural('fr', 'pieces.selection.count', 3), '3 sélectionnées');
});
