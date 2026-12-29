const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent } = require('./helpers/render-component');

// « Quantité panneaux » in the atelier: a box that opens the stock table
// (StockRows), the panel of the card first with its quantity, then the other
// panels in stock; the half panel box gone, and the stock carried through the
// run, the save, the draft and the restore.
// Server render of the component; source checks of page.tsx, like
// tests/half-panel-ui.test.js.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PAGE = 'src/app/(site)/atelier/page.tsx';
const COMPONENT = 'src/components/atelier/StockRows.tsx';

const catalogs = {
  fr: loadTsModule('src/i18n/messages/fr.ts').fr,
  en: loadTsModule('src/i18n/messages/en.ts').en,
  ar: loadTsModule('src/i18n/messages/ar.ts').ar,
};

const MAIN = { width: 208, height: 278 };
const J_MAIN = { width: 208, height: 278, hasHandleProfile: true };
const ROWS = [
  { id: 'row-1', width: 75, height: 278, quantity: 1 },
  { id: 'row-2', width: 90, height: 200, quantity: 3 },
];

const render = (props, locale = 'fr') =>
  renderComponent(COMPONENT, 'StockRows', {
    open: true, onOpenChange: () => {}, rows: ROWS, main: MAIN, onMainQuantityChange: () => {},
    displayUnit: 'cm', cutMode: '2d', onChange: () => {}, ...props,
  }, locale);
const count = (html, needle) => html.split(needle).length - 1;

// ─── Texts ────────────────────────────────────────────────────────────────

test('the stock texts are the brief ones, in fr, en and ar', () => {
  const expected = {
    fr: {
      quantity: 'Quantité',
      quantityHint: 'vide = autant que nécessaire',
      rowsTitle: 'Quantité panneaux',
      addRow: 'Ajouter un panneau',
      removeRow: 'Retirer ce panneau',
      rowTooWide: 'Plus large que le panneau à poignée : ce morceau ne peut pas en venir.',
      rowsMax: '20 panneaux au plus.',
      colHeight: 'Long. Y ({unit})',
      colWidth: 'Larg. X ({unit})',
      clearQuantity: 'Vider : autant que nécessaire',
    },
    en: {
      quantity: 'Quantity',
      quantityHint: 'empty = as many as needed',
      rowsTitle: 'Panel quantities',
      addRow: 'Add a panel',
      removeRow: 'Remove this panel',
      rowTooWide: 'Wider than the handle panel: this piece cannot come from it.',
      rowsMax: '20 panels at most.',
      colHeight: 'Length Y ({unit})',
      colWidth: 'Width X ({unit})',
      clearQuantity: 'Clear: as many as needed',
    },
    ar: {
      quantity: 'العدد',
      quantityHint: 'خليه خاوي = قدّ ما خاصّ',
      rowsTitle: 'عدد الألواح',
      addRow: 'زيد لوح',
      removeRow: 'حيّد هاد اللوح',
      rowTooWide: 'عريض على اللوح ديال المقبض، ما يمكنش يكون منو.',
      rowsMax: '20 لوح هو الماكسيموم.',
      colHeight: 'الطول Y ({unit})',
      colWidth: 'العرض X ({unit})',
      clearQuantity: 'خوّي: قدّ ما خاصّ',
    },
  };
  for (const [locale, texts] of Object.entries(expected)) {
    for (const [key, text] of Object.entries(texts)) {
      assert.equal(catalogs[locale].atelier.stock[key], text, `${locale} atelier.stock.${key}`);
    }
  }
});

// ─── StockRows ────────────────────────────────────────────────────────────

test('StockRows: unticked, the box only: no table, nothing typed shows', () => {
  const html = render({ open: false, main: { ...MAIN, quantity: 2 } });
  assert.match(html, /<input[^>]*type="checkbox"[^>]*data-testid="stock-table-toggle"/);
  assert.ok(!/data-testid="stock-table-toggle"[^>]*checked=""|checked=""[^>]*data-testid="stock-table-toggle"/.test(html), 'unchecked');
  assert.ok(html.includes('Quantité panneaux'));
  assert.ok(!html.includes('<table'));
  assert.equal(count(html, 'data-testid="stock-row"'), 0);
  assert.ok(!html.includes('stock-row-main'));
  assert.ok(!html.includes('stock-row-add'));
});

test('StockRows: ticked, a table: the panel of the card first, then one line per row with a remove button', () => {
  const html = render({});
  assert.match(html, /data-testid="stock-table-toggle"[^>]*checked=""|checked=""[^>]*data-testid="stock-table-toggle"/);
  assert.ok(html.includes('<table'));
  // Column heads, the measures in the display unit.
  assert.ok(html.includes('Long. Y (cm)'));
  assert.ok(html.includes('Larg. X (cm)'));
  assert.ok(html.includes('>Quantité<'));
  // The panel of the card comes first, its size as text (set in the card), not as fields.
  const main = html.indexOf('data-testid="stock-row-main"');
  assert.ok(main > 0 && main < html.indexOf('data-testid="stock-row"'));
  const mainRow = html.slice(main, html.indexOf('</tr>', main));
  assert.ok(mainRow.includes('>278.0<') && mainRow.includes('>208.0<'));
  assert.equal(count(mainRow, '<input'), 1, 'only its quantity is typed');
  assert.ok(!mainRow.includes('Retirer ce panneau'), 'it cannot be removed');
  // The other panels: all typed.
  assert.equal(count(html, 'data-testid="stock-row"'), 2);
  for (const value of ['278.0', '75.0', '200.0', '90.0']) assert.ok(html.includes(`value="${value}"`), value);
  assert.ok(html.includes('value="1"'));
  assert.ok(html.includes('value="3"'));
  assert.equal(count(html, 'aria-label="Retirer ce panneau"'), 2);
  assert.ok(html.includes('vide = autant que nécessaire'));
});

test('StockRows: the panel quantity: empty is as many as needed; a number shows with a button to empty it', () => {
  const none = render({});
  const noneRow = none.slice(none.indexOf('data-testid="stock-row-main"'), none.indexOf('</tr>', none.indexOf('data-testid="stock-row-main"')));
  assert.match(noneRow, /data-testid="sheet-quantity-input"[^>]*value=""|value=""[^>]*data-testid="sheet-quantity-input"/);
  assert.ok(!none.includes('sheet-quantity-clear'), 'nothing to empty');

  const three = render({ main: { ...MAIN, quantity: 3 } });
  const row = three.slice(three.indexOf('data-testid="stock-row-main"'), three.indexOf('</tr>', three.indexOf('data-testid="stock-row-main"')));
  assert.match(row, /data-testid="sheet-quantity-input"[^>]*value="3"|value="3"[^>]*data-testid="sheet-quantity-input"/);
  assert.ok(row.includes('data-testid="sheet-quantity-clear"'));
  assert.ok(row.includes('aria-label="Vider : autant que nécessaire"'));
});

test('StockRows: a tapped cell empties for fast typing; left empty or refused, the old value comes back', () => {
  const src = read(COMPONENT);
  const cell = src.slice(src.indexOf('function CellInput'), src.indexOf('function StockRowLine'));
  // A tap empties the cell, the old value stays behind as the placeholder.
  assert.match(cell, /onFocus=\{\(\) => \{ setEditing\(true\); setDraft\(''\); \}\}/);
  assert.match(cell, /placeholder=\{editing \? value : undefined\}/);
  // Left empty: nothing is committed; leaving the cell shows the value again.
  assert.match(cell, /if \(raw !== ''\) onCommit\(raw\);/);
  assert.match(cell, /if \(!editing\) setDraft\(value\);/);
  // Every typed cell of the table is one.
  assert.equal(count(src, '<CellInput'), 4, 'the panel quantity, and the measures and quantity of a row');
  // The panel quantity is emptied by its button only.
  assert.match(src, /onClick=\{\(\) => onMainQuantityChange\(null\)\}/);
  const commitMain = src.slice(src.indexOf('const commitMainQuantity'), src.indexOf('return (', src.indexOf('const commitMainQuantity')));
  assert.match(commitMain, /parsed === null \|\| parsed === 'invalid'/);
});

test('StockRows: the measures follow the display unit (mm)', () => {
  const html = render({ displayUnit: 'mm' });
  for (const value of ['2780.0', '750.0', '2000.0', '900.0']) assert.ok(html.includes(`value="${value}"`), value);
  assert.ok(html.includes('>2080.0<'));
  assert.ok(html.includes('Long. Y (mm)'));
});

test('StockRows: « Ajouter un panneau », disabled at 20 rows with the limit sentence', () => {
  const open = render({});
  assert.match(open, /<button[^>]*data-testid="stock-row-add"[^>]*>/);
  assert.ok(!/<button[^>]*data-testid="stock-row-add"[^>]*disabled=""/.test(open), 'enabled below 20');
  assert.ok(open.includes('Ajouter un panneau'));
  assert.ok(!open.includes('20 panneaux au plus.'));

  const full = Array.from({ length: 20 }, (_, i) => ({ id: `row-${i + 1}`, width: 50, height: 100, quantity: 1 }));
  const html = render({ rows: full });
  assert.equal(count(html, 'data-testid="stock-row"'), 20);
  assert.match(html, /<button[^>]*disabled=""[^>]*data-testid="stock-row-add"|<button[^>]*data-testid="stock-row-add"[^>]*disabled=""/);
  assert.ok(html.includes('20 panneaux au plus.'));
});

test('StockRows: no other panel yet, the panel of the card and the add button', () => {
  const html = render({ rows: [] });
  assert.match(html, /Quantité panneaux/);
  assert.ok(html.includes('data-testid="stock-row-main"'));
  assert.equal(count(html, 'data-testid="stock-row"'), 0);
  assert.ok(html.includes('Ajouter un panneau'));
});

test('StockRows: on a J panel each line names its handles; a wider line is refused', () => {
  const rows = [
    { id: 'row-1', width: 208, height: 139, quantity: 1 },
    { id: 'row-2', width: 104, height: 278, quantity: 1 },
    { id: 'row-3', width: 250, height: 100, quantity: 1 },
  ];
  const html = render({ rows, main: J_MAIN });
  assert.equal(count(html, '2 poignées'), 1);
  assert.equal(count(html, '1 poignée<'), 1);
  assert.equal(count(html, 'Plus large que le panneau à poignée : ce morceau ne peut pas en venir.'), 1);
  // The refusal belongs to the third line.
  const third = html.slice(html.lastIndexOf('data-testid="stock-row"'));
  assert.ok(third.includes('Plus large que le panneau à poignée'));
});

test('StockRows: no handle caption on a plain panel', () => {
  const html = render({ rows: [{ id: 'row-1', width: 250, height: 100, quantity: 1 }, ...ROWS] });
  assert.ok(!html.includes('poignée'));
  assert.ok(!html.includes('Plus large que le panneau à poignée'));
});

test('StockRows: not rendered for bars (1D)', () => {
  assert.equal(render({ cutMode: '1d' }), '');
});

test('StockRows: the English and Arabic texts', () => {
  const en = render({}, 'en');
  assert.ok(en.includes('Panel quantities'));
  assert.ok(en.includes('Add a panel'));
  assert.ok(en.includes('Length Y (cm)'));
  const ar = render({ main: J_MAIN, rows: [{ id: 'row-1', width: 104, height: 278, quantity: 1 }] }, 'ar');
  assert.ok(ar.includes('عدد الألواح'));
  assert.ok(ar.includes('زيد لوح'));
  assert.ok(ar.includes('مقبض واحد'));
  assert.ok(ar.includes('العرض X (cm)'));
});

test('StockRows: the component adds a row through newStockRow and removes by id', () => {
  const src = read(COMPONENT);
  assert.match(src, /newStockRow\(main, rows\)/);
  assert.match(src, /rows\.filter\(\(r\) => r\.id !== row\.id\)/);
  assert.match(src, /rowHandleProfiles\(main, row\)/);
  assert.match(src, /MAX_STOCK_ROWS/);
  assert.match(src, /parseStockQuantity\(/);
  assert.match(src, /parseDisplayInputToCanonical\(/);
});

// ─── Pure helpers ─────────────────────────────────────────────────────────

test('newStockRow: the main panel halved along its width, quantity 1, a fresh id', () => {
  const { newStockRow } = loadTsModule('src/lib/cutting/stock-rows.ts');
  assert.deepEqual(newStockRow(MAIN, []), { id: 'row-1', width: 104, height: 278, quantity: 1 });
  // The id never repeats one still in the list, even after a removal.
  const rows = [{ id: 'row-3', width: 1, height: 1, quantity: 1 }, { id: 'row-1', width: 1, height: 1, quantity: 1 }];
  assert.equal(newStockRow(MAIN, rows).id, 'row-4');
});

test('parseStockQuantity: an integer from 1 to 100; empty is no limit; anything else is refused', () => {
  const { parseStockQuantity } = loadTsModule('src/lib/cutting/stock-rows.ts');
  assert.equal(parseStockQuantity(''), null);
  assert.equal(parseStockQuantity('  '), null);
  assert.equal(parseStockQuantity('1'), 1);
  assert.equal(parseStockQuantity(' 12 '), 12);
  assert.equal(parseStockQuantity('100'), 100);
  for (const bad of ['0', '101', '-2', '2.5', '2,5', 'abc', '1e2', 'Infinity']) {
    assert.equal(parseStockQuantity(bad), 'invalid', bad);
  }
});

test('withoutQuantity: the default panel of the atelier has no quantity (no limit)', () => {
  const { withoutQuantity } = loadTsModule('src/lib/cutting/stock-rows.ts');
  const { DEFAULT_STOCK_SHEET } = loadTsModule('src/lib/cutting/binpacking.ts');
  const main = withoutQuantity(DEFAULT_STOCK_SHEET);
  assert.equal('quantity' in main, false);
  assert.equal(main.width, DEFAULT_STOCK_SHEET.width);
  assert.equal(main.height, DEFAULT_STOCK_SHEET.height);
  // The shared default itself is unchanged (other callers use it).
  assert.equal(DEFAULT_STOCK_SHEET.quantity, 1);
});

test('stockInUse: ticked, the panel quantity and the rows; unticked, today\'s run and nothing lost', () => {
  const { stockInUse, stockForRun } = loadTsModule('src/lib/cutting/stock-rows.ts');
  const main = { id: 's0', width: 208, height: 278, kerf: 0, quantity: 2 };
  const on = stockInUse(main, ROWS, true);
  assert.equal(on.main.quantity, 2);
  assert.deepEqual(on.rows, ROWS);
  assert.equal(stockForRun(on.main, on.rows, '2d').stockLimits, true);

  const off = stockInUse(main, ROWS, false);
  assert.equal('quantity' in off.main, false);
  assert.deepEqual(off.rows, []);
  const run = stockForRun(off.main, off.rows, '2d');
  assert.equal(run.stockLimits, false);
  assert.equal(run.sheets.length, 1);
  // What was typed is still there for the next tick.
  assert.equal(main.quantity, 2);
  assert.equal(ROWS.length, 2);
});

test('stockWasInUse: a restored stock ticks the box when a quantity or a row limits it', () => {
  const { stockWasInUse } = loadTsModule('src/lib/cutting/stock-rows.ts');
  assert.equal(stockWasInUse({ main: { id: 's0', width: 1, height: 1, kerf: 0 }, rows: [] }), false);
  assert.equal(stockWasInUse({ main: null, rows: [] }), false);
  assert.equal(stockWasInUse({ main: { id: 's0', width: 1, height: 1, kerf: 0, quantity: 1 }, rows: [] }), true);
  assert.equal(stockWasInUse({ main: { id: 's0', width: 1, height: 1, kerf: 0 }, rows: ROWS }), true);
});

// ─── Save and restore ─────────────────────────────────────────────────────

const payloadInput = (extra) => ({
  name: 'Cuisine',
  sheets: [{ id: 's0', width: 208, height: 278, kerf: 0 }],
  sheet: { id: 's0', width: 208, height: 278, kerf: 0 },
  pieces: [],
  options: { kerfWidth: 0 },
  result: { sheetsUsed: 1 },
  displayUnit: 'cm',
  migratedFromLegacyUnit: false,
  ...extra,
});

test('buildPersistedProjectPayload keeps stockRows when there are some, leaves the key out otherwise', () => {
  const { buildPersistedProjectPayload } = loadTsModule('src/lib/projects/persistence-payload.ts');
  assert.deepEqual(buildPersistedProjectPayload(payloadInput({ stockRows: ROWS })).stockRows, ROWS);
  assert.equal('stockRows' in buildPersistedProjectPayload(payloadInput({ stockRows: [] })), false);
  assert.equal('stockRows' in buildPersistedProjectPayload(payloadInput({})), false);
});

test('a saved limited stock comes back: main quantity, rows, main first', () => {
  const { buildPersistedProjectPayload } = loadTsModule('src/lib/projects/persistence-payload.ts');
  const { stockForRun, restoreStock } = loadTsModule('src/lib/cutting/stock-rows.ts');
  const main = { id: 's0', width: 208, height: 278, kerf: 0, quantity: 3 };
  const run = stockForRun(main, ROWS, '2d');
  assert.equal(run.stockLimits, true);
  const payload = buildPersistedProjectPayload(payloadInput({
    sheets: run.sheets,
    sheet: run.sheets[0],
    options: { kerfWidth: 0, stockLimits: true },
    stockRows: ROWS,
  }));
  const stored = JSON.parse(JSON.stringify(payload));
  const back = restoreStock(stored);
  assert.equal(back.main.quantity, 3);
  assert.equal(back.main.stockRow, undefined);
  assert.deepEqual(back.rows, ROWS);
});

test('a job left in the tab (draft) comes back with its limited stock', () => {
  const { buildPersistedProjectPayload } = loadTsModule('src/lib/projects/persistence-payload.ts');
  const { stockForRun, restoreStock } = loadTsModule('src/lib/cutting/stock-rows.ts');
  const { buildAtelierDraft, writeAtelierDraft, readAtelierDraft } = loadTsModule('src/lib/atelier-draft.ts');
  const main = { id: 's0', width: 208, height: 278, kerf: 0, quantity: 3 };
  const run = stockForRun(main, ROWS, '2d');
  const payload = buildPersistedProjectPayload(payloadInput({
    sheets: run.sheets, sheet: run.sheets[0], options: { kerfWidth: 0, stockLimits: true }, stockRows: ROWS,
  }));
  const data = new Map();
  const store = { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
  const draft = buildAtelierDraft({ payload, hasPlan: false, plannedPieces: null, cutMode: '2d', projectId: null, localProjectId: null, restoredAt: null, keptAt: 1 });
  assert.equal(writeAtelierDraft(store, draft), 'full');
  const back = restoreStock(readAtelierDraft(store).project);
  assert.equal(back.main.quantity, 3);
  assert.deepEqual(back.rows, ROWS);
});

test('the cloud save keeps valid stockRows and drops malformed ones', () => {
  const { pickProjectHistoryMetadata } = loadTsModule('src/lib/projects/history-metadata.ts');
  assert.deepEqual(pickProjectHistoryMetadata({ stockRows: ROWS }).stockRows, ROWS);
  assert.deepEqual(pickProjectHistoryMetadata({ stockRows: [ROWS[0], { id: 'x', width: -1, height: 2, quantity: 1 }] }).stockRows, [ROWS[0]]);
  assert.equal('stockRows' in pickProjectHistoryMetadata({ stockRows: 'nope' }), false);
  assert.equal('stockRows' in pickProjectHistoryMetadata({ stockRows: [] }), false);
  assert.equal('stockRows' in pickProjectHistoryMetadata({}), false);
});

test('work kept across a sign-in keeps its stock rows', () => {
  const { savePendingWork, loadPendingWork } = loadTsModule('src/lib/pending-work.ts');
  const memory = () => {
    const data = new Map();
    return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
  };
  const store = memory();
  const tab = memory();
  assert.ok(savePendingWork(store, tab, { action: 'optimize', pieces: [], sheets: [MAIN], stockRows: ROWS }, 1000));
  assert.deepEqual(loadPendingWork(store, 2000).stockRows, ROWS);
});

// ─── page.tsx ─────────────────────────────────────────────────────────────

test('page.tsx no longer renders the half panel box and never sets halfLastPanel', () => {
  const src = read(PAGE);
  assert.ok(!src.includes('<HalfPanelChoice'), 'no HalfPanelChoice');
  assert.ok(!src.includes("from '@/components/atelier/HalfPanelChoice'"), 'no import');
  // halfLastPanel is only named in the helper that drops it.
  const helper = src.slice(src.indexOf('const optionsWithoutStockOverride'), src.indexOf('Vision extraction returns raw'));
  assert.ok(helper.length > 0);
  assert.equal(count(src, 'halfLastPanel'), count(helper, 'halfLastPanel'), 'halfLastPanel appears only in optionsWithoutStockOverride');
  // The hint pointed at the box: gone with it.
  assert.ok(!src.includes("t('atelier.unplaced.halfPanelHint')"));
});

test('optionsWithoutStockOverride always drops halfLastPanel and stockLimits', () => {
  const src = read(PAGE);
  const helper = src.slice(src.indexOf('const optionsWithoutStockOverride'), src.indexOf('Vision extraction returns raw'));
  assert.match(helper, /halfLastPanel: _half/);
  assert.match(helper, /stockLimits: _limits/);
  assert.match(helper, /return rest;/);
  assert.ok(!/isHalfCut\(/.test(helper), 'no direction is kept');
});

test('page.tsx starts from the default panel without quantity', () => {
  const src = read(PAGE);
  assert.match(src, /const DEFAULT_SHEETS: Sheet\[\] = \[withoutQuantity\(DEFAULT_STOCK_SHEET\)\];/);
  assert.match(src, /import \{[^}]*withoutQuantity[^}]*\} from '@\/lib\/cutting\/stock-rows'/);
  // The stock rows live apart from `sheets`; the box starts unticked.
  assert.match(src, /const \[stockRows, setStockRows\] = useState<StockRow\[\]>\(\[\]\);/);
  assert.match(src, /const \[stockOpen, setStockOpen\] = useState\(false\);/);
});

test('page.tsx: the run and its key are built from stockForRun, stockLimits sent only when true', () => {
  const src = read(PAGE);
  assert.match(src, /const stockUsed = useMemo\(\(\) => stockInUse\(activeSheet, stockRows, stockOpen\), \[activeSheet, stockRows, stockOpen\]\);/);
  assert.match(src, /const stockRun = useMemo\(\(\) => stockForRun\(stockUsed\.main, stockUsed\.rows, cutMode\), \[stockUsed, cutMode\]\);/);
  assert.match(src, /const limitOptions = useMemo\(\s*\(\) => \(stockRun\.stockLimits \? \{ \.\.\.options, stockLimits: true \} : options\),/);
  const run = src.slice(src.indexOf('const handleRunOptimization'), src.indexOf('const previewBlocksExport'));
  assert.match(run, /const runKey = planInputsKey\(\{ pieces, sheets: stockRun\.sheets, options: limitOptions, cutMode \}\);/);
  const body = run.slice(run.indexOf("fetch('/api/optimize'"), run.indexOf('const data = await res.json()'));
  assert.match(body, /sheet: \{ \.\.\.stockRun\.sheets\[0\], kerf: options\.kerfWidth \}/);
  assert.match(body, /sheets: stockRun\.sheets,/);
  assert.match(body, /optionsWithoutStockOverride\(options\), \.\.\.\(stockRun\.stockLimits \? \{ stockLimits: true \} : \{\}\)/);
  assert.match(src, /const inputsKey = useMemo\(\(\) => planInputsKey\(\{ pieces, sheets: stockRun\.sheets, options: limitOptions, cutMode \}\)/);
  assert.match(src, /setPlanKey\(planInputsKey\(\{ pieces: plannedPiecesRef\.current \?\? pieces, sheets: stockRun\.sheets, options: limitOptions, cutMode \}\)\)/);
  // No key or run reads the bare `sheets` state any more.
  assert.ok(!/planInputsKey\(\{[^}]*[{,] sheets, /.test(src));
  assert.match(src, /planInputsKey\(\{ pieces, sheets: stockRun\.sheets, options: optionsWithDirection\(limitOptions, choice\), cutMode \}\)/);
  assert.equal(count(src, 'planInputsKey({'), 4, 'the restored plan, the screen, the run and the other directions');
});

test('page.tsx: save, draft and kept work carry the run stock, its flag and the rows', () => {
  const src = read(PAGE);
  const calls = src.split('buildPersistedProjectPayload({').slice(1).map((part) => part.slice(0, part.indexOf('});')));
  assert.equal(calls.length, 2, 'the draft and the save');
  for (const call of calls) {
    assert.match(call, /sheets: stockRun\.sheets,/);
    assert.match(call, /sheet: stockRun\.sheets\[0\],/);
    assert.match(call, /options: limitOptions,/);
    // Unticked, no row is saved: the project reopens with the box unticked.
    assert.match(call, /stockRows: stockUsed\.rows,/);
  }
  const kept = src.slice(src.indexOf('savePendingWork(window.localStorage'), src.indexOf('resumingRef.current = false;'));
  assert.match(kept, /sheets: stockRun\.sheets,/);
  assert.match(kept, /stockRows: stockUsed\.rows,/);
  assert.match(kept, /options: limitOptions as unknown as Record<string, unknown>/);
});

test('page.tsx: a project, a draft and kept work come back through restoreStock', () => {
  const src = read(PAGE);
  assert.match(src, /import \{[^}]*restoreStock[^}]*\} from '@\/lib\/cutting\/stock-rows'/);
  assert.equal(count(src, 'restoreStock('), 2, 'the project/draft restore and the kept work');
  assert.equal(count(src, 'setStockRows(stock.rows)'), 2);
  // The box comes back ticked when the stock limited something.
  assert.equal(count(src, 'setStockOpen(stockWasInUse(stock))'), 2);
  assert.ok(!src.includes('parsed.sheets.map(restoreSheet)'), 'the old restore of every sheet is gone');
  // Options still go through restoredOptions, then lose the half and the limit flag.
  assert.equal(count(src, 'optionsWithoutStockOverride(restoredOptions(prev, '), 2);
});

test('page.tsx: the unplaced list names « pas assez de panneaux en stock » by its code', () => {
  const src = read(PAGE);
  assert.match(src, /u\.unplacedReasonCode === 'no_stock_left' \? t\('atelier\.unplaced\.noStock'\)/);
});

test('page.tsx: the panel quantity is typed in the table only; emptied, the key leaves the panel', () => {
  const src = read(PAGE);
  // No Quantité field left in the card itself.
  assert.ok(!src.includes('sheet-quantity-input'));
  assert.ok(!src.includes('sheetQuantityDraft'));
  assert.ok(!src.includes('commitSheetQuantity'));
  const set = src.slice(src.indexOf('const setSheetQuantity'), src.indexOf('const setSheetQuantity') + 500);
  assert.ok(set.length > 0);
  // Empty: the key is taken off the panel (no limit), never set to null.
  assert.match(set, /quantity: _previousQuantity/);
  assert.ok(!/quantity: null/.test(set));
});

test('page.tsx: a picked panel of the list comes without quantity and keeps the rows; a new job keeps the stock', () => {
  const src = read(PAGE);
  const pick = src.slice(src.indexOf("aria-label={t('atelier.stock.presetAria')}"), src.indexOf('setPickedPresetId(preset.id);'));
  assert.match(pick, /quantity: _previousQuantity/);
  assert.ok(!/quantity: 1/.test(pick));
  const afterPick = src.slice(src.indexOf('setPickedPresetId(preset.id);'), src.indexOf('repriceResult({ sheet: nextSheet });', src.indexOf('setPickedPresetId(preset.id);')));
  assert.ok(!afterPick.includes('setStockRows'), 'the rows stay');
  // The panel stays from one job to the next (tests/new-job.test.js), its quantity and the list with it.
  const newJob = src.slice(src.indexOf('const startNewJob'), src.indexOf('const commitProjectName'));
  assert.ok(newJob.length > 0);
  assert.ok(!/setStockRows|setStockOpen|setSheets|quantity: 1/.test(newJob));
});

test('page.tsx renders StockRows with the box, the rows, the main panel, the unit and the mode', () => {
  const src = read(PAGE);
  assert.match(src, /import \{ StockRows \} from '@\/components\/atelier\/StockRows'/);
  const use = src.indexOf('<StockRows');
  assert.ok(use > 0);
  const call = src.slice(use, src.indexOf('/>', use));
  assert.match(call, /open=\{stockOpen\}/);
  assert.match(call, /onOpenChange=\{setStockOpen\}/);
  assert.match(call, /rows=\{stockRows\}/);
  assert.match(call, /main=\{activeSheet\}/);
  assert.match(call, /onMainQuantityChange=\{setSheetQuantity\}/);
  assert.match(call, /displayUnit=\{displayUnit\}/);
  assert.match(call, /cutMode=\{cutMode\}/);
  assert.match(call, /onChange=\{setStockRows\}/);
  // Inside the panel card, before the cut settings.
  assert.ok(use > src.indexOf('id="stock-card"') && use < src.indexOf('id="cut-settings"'));
});
