const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// Pieces without a handle on a J panel, the input side (design 2026-12-03,
// « Saisie »): the row button that goes through the three handle states, the
// profile width on the panel card and in the panel list. Source-text
// assertions for the components, like tests/panel-handle-profile-ui.test.js,
// and plain calls for the pure modules.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const { pieceHandleState, nextHandleState } = loadTsModule('src/lib/pieces/handle-state.ts');

const PIECES_SRC = read('src/components/PiecesManager.tsx');
const ATELIER_SRC = read('src/app/(site)/atelier/page.tsx');
const FORM_SRC = read('src/components/panels/PanelForm.tsx');

const base = { id: 'p1', name: 'Côté', height: 200, width: 60, quantity: 1 };

test('handle state cycles handle → fixed → free → handle, on a panel with or without grain', () => {
  for (const grained of [false, true]) {
    assert.equal(pieceHandleState(base, grained), 'handle');
    assert.equal(pieceHandleState({ ...base, noHandle: false }, grained), 'handle');

    const fixed = nextHandleState(base, grained);
    assert.deepEqual(fixed, { ...base, noHandle: true, grain: 'vertical', grainDirection: true });
    assert.equal(pieceHandleState(fixed, grained), 'fixed');

    const free = nextHandleState(fixed, grained);
    assert.deepEqual(free, { ...base, noHandle: true, grain: 'none', grainDirection: false });
    assert.equal(pieceHandleState(free, grained), 'free');

    const back = nextHandleState(free, grained);
    assert.equal('noHandle' in back, false);
    assert.equal('grain' in back, false);
    assert.equal('grainDirection' in back, false);
    assert.deepEqual(back, base);
    assert.equal(pieceHandleState(back, grained), 'handle');
  }
});

test('a piece without a handle set to horizontal grain reads as fixed, and the cycle goes on from there', () => {
  const lying = { ...base, noHandle: true, grain: 'horizontal' };
  for (const grained of [false, true]) {
    assert.equal(pieceHandleState(lying, grained), 'fixed');
    assert.equal(pieceHandleState({ ...base, noHandle: true, grain: 'vertical' }, grained), 'fixed');
    assert.equal(pieceHandleState({ ...base, noHandle: true, grain: 'none' }, grained), 'free');
    assert.deepEqual(nextHandleState(lying, grained), { ...base, noHandle: true, grain: 'none', grainDirection: false });
  }
});

test('a piece read from a photo ({ noHandle } alone) reads as the calculation treats it', () => {
  const read = { ...base, noHandle: true };
  // Panel without grain: nothing fixes the piece, it may turn.
  assert.equal(pieceHandleState(read, false), 'free');
  // Panel with grain: its first measure follows the grain.
  assert.equal(pieceHandleState(read, true), 'fixed');
  // A fixed direction set by hand holds the piece, grain or not.
  assert.equal(pieceHandleState({ ...read, grainDirection: true }, false), 'fixed');
  assert.equal(pieceHandleState({ ...read, grainDirection: true }, true), 'fixed');
  // An explicit 'none' is free on both.
  assert.equal(pieceHandleState({ ...read, grain: 'none' }, true), 'free');

  // The press goes from the state it reads: from a free read, back to the handle;
  // from a fixed read, to free.
  const backFromFree = nextHandleState(read, false);
  assert.deepEqual(backFromFree, base);
  assert.deepEqual(nextHandleState(read, true), { ...base, noHandle: true, grain: 'none', grainDirection: false });
});

test('the cycle does not touch the other fields of the piece or the piece it is given', () => {
  const piece = { ...base, material: 'mdf', color: '#112233', rotatable: false, edges: { left: true }, scanIndex: 2 };
  const frozen = JSON.stringify(piece);
  const next = nextHandleState(piece, false);
  assert.equal(JSON.stringify(piece), frozen);
  assert.deepEqual(next.edges, { left: true });
  assert.equal(next.color, '#112233');
  assert.equal(next.rotatable, false);
  assert.equal(next.scanIndex, 2);
});

test('PiecesManager swaps the grain button for the handle button only on a J panel', () => {
  assert.match(PIECES_SRC, /panelHasGrain\?: boolean;\s*\/\*\*[\s\S]*?\*\/\s*handlePanel\?: boolean;/);
  assert.match(PIECES_SRC, /import \{[^}]*\bnextHandleState\b[^}]*\bpieceHandleState\b[^}]*\} from '@\/lib\/pieces\/handle-state'/);

  // Same actions track: no new grid column. Since the « ⋮ » menu (2026-12-04) the phone track
  // is 64px. From `sm` every cell is one track of the desktop template
  // (tests/pieces-buttons-ui.test.js pins that one).
  assert.match(PIECES_SRC, /const WIDE_SPAN = 'col-span-4 min-\[360px\]:col-span-1';/);
  assert.match(PIECES_SRC, /cm: 'min-\[360px\]:grid-cols-\[16px_minmax\(0,1fr\)_72px_24px_18px_64px\]'/);

  const track = PIECES_SRC.indexOf('Three buttons in the 64px actions track');
  const end = PIECES_SRC.indexOf('<PieceRowMenu', track);
  assert.ok(track > 0 && end > track);
  const actions = PIECES_SRC.slice(track, end);
  // One button or the other, in the same place of the track.
  const swapAt = actions.indexOf('{handlePanel ? (');
  const handleAt = actions.indexOf('handleCycleHandle(');
  const grainAt = actions.indexOf('handleCycleGrain(');
  assert.ok(swapAt >= 0 && swapAt < handleAt && handleAt < grainAt, 'handlePanel picks between the handle button and the grain button');
  const handleButton = actions.slice(swapAt, grainAt);
  const grainButton = actions.slice(grainAt);
  // The grain button is the other branch.
  assert.match(handleButton, /\) : \(\s*\/\*[\s\S]*?\*\/\s*<button\s+type="button"\s+onClick=\{\(\) => $/);
  assert.match(handleButton, /handleCycleHandle\(/);
  assert.match(handleButton, /pieces\.row\.handleTitle\./);
  assert.match(handleButton, /pieces\.row\.handleAria/);
  assert.match(grainButton, /handleCycleGrain\(/);
  assert.match(grainButton, /pieces\.row\.grainTitle\./);
  // The same 18 px box, lit amber when the piece has its handle.
  for (const button of [handleButton, grainButton]) {
    assert.match(button, /w-\[18px\] h-\[18px\] sm:w-5 sm:h-5/);
  }
  assert.match(handleButton, /pieceHandleState\(piece, panelHasGrain, grainLocked\) === 'handle'\s*\?\s*'bg-amber-600 text-white'/);
  // The button goes through the pure state module, and respects `disabled`.
  assert.match(PIECES_SRC, /nextHandleState\(piece, panelHasGrain, grainLocked\)/);
  // Every read of the state knows the panel's grain and the global lock: none is left without them.
  assert.doesNotMatch(PIECES_SRC, /(?:pieceHandleState|nextHandleState)\(piece\)/);
  assert.doesNotMatch(PIECES_SRC, /(?:pieceHandleState|nextHandleState)\(piece, panelHasGrain\)/);
  assert.match(PIECES_SRC, /grainLocked\?: boolean;/);
  assert.match(PIECES_SRC, /grainLocked = false,/);
  assert.match(handleButton, /disabled=\{disabled\}/);
});

test('a row without a handle gets the light background, on a J panel only', () => {
  assert.match(
    PIECES_SRC,
    /isSelected \? 'bg-brand-400\/10' : handlePanel && pieceHandleState\(piece, panelHasGrain, grainLocked\) !== 'handle' \? '[^']*\bbg-slate-\d+\b[^']*\bdark:bg-slate-800\/40\b[^']*' : 'hover:bg-studio-field\/60'/,
  );
});

test('atelier passes handlePanel only in 2D on a J panel', () => {
  const manager = ATELIER_SRC.indexOf('<PiecesManager');
  assert.ok(manager > 0);
  const tag = ATELIER_SRC.slice(manager, ATELIER_SRC.indexOf('/>', manager));
  assert.match(tag, /handlePanel=\{cutMode !== '1d' && !!activeSheet\.hasHandleProfile\}/);
  // The global « Respect du fil » switch reaches the row buttons: the calculation never turns a piece under it.
  assert.match(tag, /grainLocked=\{!!options\.grainDirection\}/);
});

test('the profile width field shows only when the J box is ticked', () => {
  // Panel list form: inside the hasHandleProfile condition, under the box.
  const formInput = FORM_SRC.indexOf("id={id('handle-width')}");
  assert.ok(formInput > 0, 'PanelForm has the width input');
  const formOpen = FORM_SRC.lastIndexOf('{values.hasHandleProfile ? (', formInput);
  assert.ok(formOpen > FORM_SRC.indexOf("id={id('handle')}"), 'the field comes after the box');
  assert.doesNotMatch(FORM_SRC.slice(formOpen, formInput), /\) : null\}/);
  assert.match(FORM_SRC, /atelier\.stock\.handleProfileWidth'/);
  assert.match(FORM_SRC, /value=\{values\.handleProfileWidth\}/);
  assert.match(FORM_SRC, /placeholder=\{[^}]*DEFAULT_HANDLE_PROFILE_WIDTH_CM[^}]*\}/);
  assert.match(FORM_SRC, /fieldError\('handleProfileWidth'\)/);

  // Atelier card: 2D, J box ticked.
  const cardInput = ATELIER_SRC.indexOf('data-testid="handle-profile-width-input"');
  assert.ok(cardInput > 0, 'the atelier card has the width input');
  const cardOpen = ATELIER_SRC.lastIndexOf("{cutMode !== '1d' && activeSheet.hasHandleProfile && (", cardInput);
  assert.ok(cardOpen > ATELIER_SRC.indexOf('checked={!!activeSheet.hasHandleProfile}'), 'after the box');
  assert.doesNotMatch(ATELIER_SRC.slice(cardOpen, cardInput), /\n\s*\)\}\s*\n/);
  assert.match(ATELIER_SRC.slice(cardInput - 600, cardInput + 900), /atelier\.stock\.handleProfileWidth'/);
  // Typed in the display unit, 3 cm in that unit as the hint.
  assert.match(ATELIER_SRC.slice(cardInput, cardInput + 1200), /placeholder=\{[^}]*DEFAULT_HANDLE_PROFILE_WIDTH_CM[^}]*displayUnit[^}]*\}/);
});

test('an invalid width on the card is not applied and the error is shown', () => {
  const commit = ATELIER_SRC.slice(ATELIER_SRC.indexOf('const commitHandleProfileWidth'), ATELIER_SRC.indexOf('useEffect(() => {\n    async function loadUser'));
  assert.ok(commit.length > 0 && commit.length < 3000);
  assert.match(commit, /isValidHandleProfileWidth\(/);
  // Empty: the default, so the key is removed (never set to null or undefined).
  assert.match(commit, /handleProfileWidth: _previousWidth/);
  // Invalid: nothing is set, the error text is raised.
  assert.match(commit, /setHandleWidthInvalid\(true\)/);
  assert.match(ATELIER_SRC, /role="alert"[^>]*>\s*\{t\('atelier\.stock\.handleProfileWidthError'/);
});

test('the sheet never carries a null profile width: copied only when a number, removed when J is unticked', () => {
  const start = ATELIER_SRC.indexOf('const preset = allPresets.find');
  const pick = ATELIER_SRC.slice(start, ATELIER_SRC.indexOf('repriceResult({ sheet: nextSheet })', start));
  assert.match(pick, /preset\.hasHandleProfile && typeof preset\.handleProfileWidth === 'number'\s*\?\s*\{ handleProfileWidth: preset\.handleProfileWidth \}\s*:\s*\{\}/);
  // The previous panel's width never survives onto the next one.
  assert.match(pick, /handleProfileWidth: _previousWidth/);

  const box = ATELIER_SRC.indexOf('checked={!!activeSheet.hasHandleProfile}');
  const untick = ATELIER_SRC.slice(box, ATELIER_SRC.indexOf('aria-label={t(\'atelier.stock.handleToggleAria\')}', box));
  assert.match(untick, /handleProfileWidth: _previousWidth/);
  assert.doesNotMatch(untick, /handleProfileWidth: (null|undefined)/);
  assert.doesNotMatch(ATELIER_SRC, /handleProfileWidth: (null|undefined)/);

  // The card, once saved, keeps the width.
  const card = ATELIER_SRC.slice(ATELIER_SRC.indexOf('const cardPanel: NewPanelPreset'), ATELIER_SRC.indexOf('const listPanel ='));
  assert.match(card, /activeSheet\.hasHandleProfile && typeof activeSheet\.handleProfileWidth === 'number'/);
});

test('duplicating a piece keeps noHandle', () => {
  const start = PIECES_SRC.indexOf('const handleDuplicate');
  const body = PIECES_SRC.slice(start, PIECES_SRC.indexOf('const handleRemove', start));
  assert.match(body, /const duplicate: Piece = \{ \.\.\.source, id: duplicateId, edges: \{ \.\.\.source\.edges \} \};/);
  assert.doesNotMatch(body, /noHandle/);
});

// --- texts ---------------------------------------------------------------

const catalogs = {
  fr: loadTsModule('src/i18n/messages/fr.ts').fr,
  en: loadTsModule('src/i18n/messages/en.ts').en,
  ar: loadTsModule('src/i18n/messages/ar.ts').ar,
};
const at = (catalog, keys) => keys.reduce((node, key) => (node == null ? node : node[key]), catalog);
const placeholdersOf = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const KEYS = [
  ['pieces', 'row', 'handleTitle', 'handle'],
  ['pieces', 'row', 'handleTitle', 'fixed'],
  ['pieces', 'row', 'handleTitle', 'free'],
  ['pieces', 'row', 'handleAria'],
  ['atelier', 'stock', 'handleProfileWidth'],
  ['atelier', 'stock', 'handleProfileWidthError'],
];

test('the new keys exist in fr, en and ar, with the same placeholders', () => {
  for (const keys of KEYS) {
    const holders = {};
    for (const [locale, catalog] of Object.entries(catalogs)) {
      const value = at(catalog, keys);
      assert.equal(typeof value, 'string', `${locale} ${keys.join('.')}`);
      assert.ok(value.trim().length > 0, `${locale} ${keys.join('.')} is empty`);
      holders[locale] = placeholdersOf(value);
    }
    assert.deepEqual(holders.en, holders.fr, keys.join('.'));
    assert.deepEqual(holders.ar, holders.fr, keys.join('.'));
  }
  assert.equal(catalogs.fr.pieces.row.handleTitle.handle, 'Avec poignée');
  assert.equal(catalogs.fr.pieces.row.handleTitle.fixed, 'Sans poignée, sens fixe');
  assert.equal(catalogs.fr.pieces.row.handleTitle.free, 'Sans poignée, peut tourner');
  assert.equal(catalogs.fr.pieces.row.handleAria, 'Poignée de {name}');
  assert.equal(catalogs.fr.atelier.stock.handleProfileWidth, 'Largeur du profil ({unit})');
  for (const keys of KEYS) assert.match(at(catalogs.ar, keys), /[؀-ۿ]/, keys.join('.'));
});

test('the width error states its bounds in the display unit, in the three catalogs', () => {
  for (const [locale, catalog] of Object.entries(catalogs)) {
    const message = catalog.atelier.stock.handleProfileWidthError;
    assert.deepEqual(placeholdersOf(message), ['max', 'min', 'unit'], locale);
    // The bounds are no longer written in the text.
    assert.doesNotMatch(message, /0[.,]5|\b10\b/, locale);
  }
  const { handleProfileWidthBounds, handleProfileWidthErrorParams } = loadTsModule('src/lib/panel-form.ts');
  assert.deepEqual(handleProfileWidthBounds('cm'), { min: 0.5, max: 10 });
  assert.deepEqual(handleProfileWidthBounds('mm'), { min: 5, max: 100 });
  assert.deepEqual(handleProfileWidthErrorParams('mm', (value) => `<${value}>`), { min: '<5>', max: '<100>', unit: 'mm' });
  assert.deepEqual(handleProfileWidthErrorParams('cm', String), { min: '0.5', max: '10', unit: 'cm' });
  // The callers fill them in, from the display unit, wherever the message is shown.
  assert.match(FORM_SRC, /t\(ERROR_KEYS\[field\], field === 'handleProfileWidth' \? handleProfileWidthErrorParams\(unit, n\) : undefined\)/);
  assert.match(ATELIER_SRC, /t\('atelier\.stock\.handleProfileWidthError', handleProfileWidthErrorParams\(displayUnit, n\)\)/);
});

// --- the optimizer endpoint stays tolerant -------------------------------------

test('a null or out-of-range profile width never turns /api/optimize into a 400', () => {
  const { SheetSchema, OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
  const { handleProfileWidthOf } = loadTsModule('src/lib/cutting/handle-panel.ts');
  const sheet = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true };

  for (const bad of [null, 0, 0.4, 11, 20, 'wide', Number.NaN]) {
    const parsed = SheetSchema.safeParse({ ...sheet, handleProfileWidth: bad });
    assert.equal(parsed.success, true, String(bad));
    assert.equal(parsed.data.handleProfileWidth, undefined, String(bad));
    // What reaches the calculation is read as 3.
    assert.equal(handleProfileWidthOf({ width: sheet.width, handleProfileWidth: parsed.data.handleProfileWidth }), 3, String(bad));
  }
  assert.equal(SheetSchema.parse({ ...sheet, handleProfileWidth: 4 }).handleProfileWidth, 4);
  assert.equal('handleProfileWidth' in SheetSchema.parse(sheet), false);

  const body = OptimizeSchema.safeParse({
    sheet: { ...sheet, handleProfileWidth: null },
    pieces: [{ name: 'Côté', height: 200, width: 60, quantity: 1 }],
    options: {},
  });
  assert.equal(body.success, true);
});

// --- POST with a width ----------------------------------------------------------

const UUID = '11111111-2222-4333-8444-555555555555';
const state = { rows: [], widthColumnMissing: false, nextId: 1 };

function presetsTable() {
  let action = { kind: 'select' };
  let columns = '';
  const filters = [];
  const run = () => {
    const touchesWidth =
      columns.includes('handle_profile_width') || (action.kind === 'insert' && action.rows.some((row) => 'handle_profile_width' in row));
    if (state.widthColumnMissing && touchesWidth) {
      return { data: null, error: { code: '42703', message: 'column panel_presets.handle_profile_width does not exist' } };
    }
    if (action.kind === 'insert') {
      const created = action.rows.map((row) => ({ id: `00000000-0000-4000-8000-${String(state.nextId++).padStart(12, '0')}`, ...row }));
      state.rows.push(...created);
      return { data: created, error: null };
    }
    return { data: state.rows.filter((row) => filters.every(([col, value]) => row[col] === value)), error: null };
  };
  const query = {
    select: (cols = '') => ((columns = cols), query),
    eq: (col, value) => (filters.push([col, value]), query),
    order: () => query,
    insert: (rows) => ((action = { kind: 'insert', rows }), query),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return query;
}

stubModule('@/lib/supabase/server', {
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: UUID } }, error: null }) } }),
});
stubModule('@supabase/supabase-js', { createClient: () => ({ from: () => presetsTable() }) });
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://real.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sbsvc_real';

const post = (presets) =>
  new Request('https://qatlia.example/api/panel-presets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ presets }),
  });
const J_PANEL = { name: 'MDF J', height: 280, width: 207, material: 'mdf', hasHandleProfile: true };

test('creating a J panel with a profile width stores it and answers it', async () => {
  state.rows = [];
  state.widthColumnMissing = false;
  const route = loadTsModule('src/app/api/panel-presets/route.ts');

  const res = await route.POST(post([{ ...J_PANEL, handleProfileWidth: 4.5 }]));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.created.length, 1);
  assert.equal(body.created[0].handleProfileWidth, 4.5);
  assert.equal(state.rows.length, 1);
  assert.equal(state.rows[0].has_handle_profile, true);
  assert.equal(state.rows[0].handle_profile_width, 4.5);

  // Without a width: nothing is written for it (default, and works before migration 025).
  state.rows = [];
  const plain = await (await route.POST(post([J_PANEL]))).json();
  assert.equal('handleProfileWidth' in plain.created[0], false);
  assert.equal('handle_profile_width' in state.rows[0], false);

  // A width on a panel without the J box means nothing: it is not stored.
  state.rows = [];
  const noBox = await (await route.POST(post([{ name: 'MDF', height: 280, width: 207, material: 'mdf', handleProfileWidth: 4.5 }]))).json();
  assert.equal(noBox.created.length, 1);
  assert.equal('handle_profile_width' in state.rows[0], false);

  // Before migration 025 a width is refused, not half saved.
  state.rows = [];
  state.widthColumnMissing = true;
  const refused = await route.POST(post([{ ...J_PANEL, handleProfileWidth: 4.5 }]));
  assert.equal(refused.status, 503);
  assert.equal(state.rows.length, 0);
});
