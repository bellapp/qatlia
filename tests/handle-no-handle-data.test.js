const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// Pieces without a handle on a J panel (design 2026-12-03): a piece can ask to
// stay off the handle profiles, and a J panel can say how wide its profile is.
// This file covers the data only, from the database to the optimizer input.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const UUID = '11111111-2222-4333-8444-555555555555';
const PRESET_ID = '22222222-3333-4444-8888-555555555555';

// Route state: the 025 column can be missing, the 024 one too.
const state = { rows: [], widthColumnMissing: false, writes: [] };

const MISSING_WIDTH_COLUMN = { code: '42703', message: 'column panel_presets.handle_profile_width does not exist' };

/** A tiny PostgREST-like builder over `state.rows`, aware of the 025 column only. */
function table() {
  const filters = [];
  let action = { kind: 'select' };
  let columns = '';
  const run = () => {
    const touchesWidth = columns.includes('handle_profile_width') || (action.values && 'handle_profile_width' in action.values);
    if (state.widthColumnMissing && touchesWidth) return { data: null, error: MISSING_WIDTH_COLUMN };
    if (action.kind === 'update') {
      state.writes.push(action.values);
      const updated = [];
      state.rows = state.rows.map((row) => {
        if (!filters.every(([col, value]) => row[col] === value)) return row;
        const next = { ...row, ...action.values };
        updated.push(next);
        return next;
      });
      return { data: updated, error: null };
    }
    return { data: state.rows.filter((row) => filters.every(([col, value]) => row[col] === value)), error: null };
  };
  const query = {
    select: (cols = '') => ((columns = cols), query),
    eq: (col, value) => (filters.push([col, value]), query),
    order: () => query,
    update: (values) => ((action = { kind: 'update', values }), query),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return query;
}

stubModule('@/lib/supabase/server', {
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: UUID } }, error: null }) } }),
});
stubModule('@supabase/supabase-js', { createClient: () => ({ from: () => table() }) });
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://real.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sbsvc_real';

const handle = loadTsModule('src/lib/cutting/handle-panel.ts');
const rules = loadTsModule('src/lib/panel-preset-rules.ts');
const form = loadTsModule('src/lib/panel-form.ts');
const store = loadTsModule('src/lib/panel-presets-store.ts');
const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
const { SheetSchema, OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
const { buildPdfPayload } = loadTsModule('src/lib/pdf-payload.ts');
const itemRoute = () => loadTsModule('src/app/api/panel-presets/[id]/route.ts');

test('profile width: default, bounds, fallback', () => {
  assert.equal(handle.DEFAULT_HANDLE_PROFILE_WIDTH_CM, 3);
  assert.equal(handle.handleProfileWidthOf({ width: 120.1 }), 3);
  assert.equal(handle.handleProfileWidthOf({ width: 120.1, handleProfileWidth: 5 }), 5);
  assert.equal(handle.handleProfileWidthOf({ width: 120.1, handleProfileWidth: null }), 3);
  assert.equal(handle.handleProfileWidthOf({ width: 120.1, handleProfileWidth: 0.4 }), 3);
  assert.equal(handle.handleProfileWidthOf({ width: 120.1, handleProfileWidth: 11 }), 3);
  assert.equal(handle.handleProfileWidthOf({ width: 120.1, handleProfileWidth: Number.NaN }), 3);
  // 4 is not less than half of 8.
  assert.equal(handle.handleProfileWidthOf({ width: 8, handleProfileWidth: 4 }), 3);
  assert.equal(handle.isValidHandleProfileWidth(0.5, 120), true);
  assert.equal(handle.isValidHandleProfileWidth(10, 120), true);
  assert.equal(handle.isValidHandleProfileWidth(10.01, 120), false);
  assert.equal(handle.isValidHandleProfileWidth(0.49, 120), false);
  assert.equal(handle.isValidHandleProfileWidth(3, 6), false);
  assert.equal(handle.isValidHandleProfileWidth(2.9, 6), true);
});

const SHEET = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1 };

test('optimize schema keeps noHandle on a piece and handleProfileWidth on a sheet', () => {
  const body = (piece, sheet) => ({ sheet, pieces: [piece], options: {} });
  const piece = { name: 'Côté', height: 200, width: 60, quantity: 1 };
  const withFlag = OptimizeSchema.parse(body({ ...piece, noHandle: true }, SHEET));
  assert.equal(withFlag.pieces[0].noHandle, true);
  assert.equal('noHandle' in OptimizeSchema.parse(body(piece, SHEET)).pieces[0], false);

  assert.equal(SheetSchema.parse({ ...SHEET, hasHandleProfile: true, handleProfileWidth: 4 }).handleProfileWidth, 4);
  // An out-of-range width is dropped (the calculation reads 3), never a refused request.
  for (const bad of [0, 20]) {
    const parsed = SheetSchema.safeParse({ ...SHEET, hasHandleProfile: true, handleProfileWidth: bad });
    assert.equal(parsed.success, true);
    assert.equal(parsed.data.handleProfileWidth, undefined);
  }
  assert.equal('handleProfileWidth' in SheetSchema.parse(SHEET), false);
});

const options = { kerfWidth: 3, showLabels: true, singleSheetOnly: false, considerMaterial: false, edgeBanding: false, grainDirection: false, optimizationPriority: 'min_waste' };
const PIECE = { id: 'a', name: 'Côté', height: 200, width: 60, quantity: 2, material: 'mdf' };
const key = (sheet, piece = PIECE) => planInputsKey({ pieces: [piece], sheets: [sheet], options, cutMode: '2d' });

test('plan inputs key: unchanged without the new fields, changes with them', () => {
  assert.equal(key(SHEET), key(SHEET, { ...PIECE, noHandle: false }));
  assert.notEqual(key(SHEET), key(SHEET, { ...PIECE, noHandle: true }));

  const j = { ...SHEET, hasHandleProfile: true };
  assert.notEqual(key(j), key({ ...j, handleProfileWidth: 4 }));
  assert.notEqual(key({ ...j, handleProfileWidth: 3 }), key({ ...j, handleProfileWidth: 4 }));
  // A width on a panel that is not a J panel counts for nothing.
  assert.equal(key({ ...SHEET, handleProfileWidth: 4 }), key(SHEET));
  assert.equal(key({ ...SHEET, hasHandleProfile: false, handleProfileWidth: 4 }), key(SHEET));
});

test('isSamePanel: two J panels with different profile widths are two panels', () => {
  const base = { height: 280, width: 207, material: 'mdf', hasHandleProfile: true };
  assert.equal(rules.isSamePanel({ ...base, handleProfileWidth: 3 }, { ...base, handleProfileWidth: 4 }), false);
  // Absent means the default, 3.
  assert.equal(rules.isSamePanel(base, { ...base, handleProfileWidth: 3 }), true);
  assert.equal(rules.isSamePanel(base, { ...base, handleProfileWidth: 4 }), false);
  assert.equal(rules.isSamePanel({ ...base, handleProfileWidth: 4 }, { ...base, handleProfileWidth: 4 }), true);
  // An invalid width reads as the default too.
  assert.equal(rules.isSamePanel(base, { ...base, handleProfileWidth: 150 }), true);
  // A plain panel has no profile: a stray width does not make two plain panels differ.
  const plain = { height: 280, width: 207, material: 'mdf' };
  assert.equal(rules.isSamePanel({ ...plain, handleProfileWidth: 4 }, plain), true);
});

const VALID_FORM = { ...form.EMPTY_PANEL_FORM, name: 'Poignée J', height: '280', width: '207', material: 'mdf', hasHandleProfile: true };

test('panel form round-trips the profile width in the form unit', () => {
  assert.equal(form.EMPTY_PANEL_FORM.handleProfileWidth, '');
  assert.equal(form.parsePanelForm({ ...VALID_FORM, handleProfileWidth: '40' }, 'mm').preset.handleProfileWidth, 4);
  assert.equal(form.parsePanelForm({ ...VALID_FORM, handleProfileWidth: '4,5' }, 'cm').preset.handleProfileWidth, 4.5);
  // Blank: the default, no key.
  const blank = form.parsePanelForm({ ...VALID_FORM, handleProfileWidth: '' }, 'cm');
  assert.equal(blank.ok, true);
  assert.equal('handleProfileWidth' in blank.preset, false);
  // Out of bounds, not a number, or not less than half the panel: an error on that field.
  for (const bad of ['12', '0.2', 'abc']) {
    const result = form.parsePanelForm({ ...VALID_FORM, handleProfileWidth: bad }, 'cm');
    assert.equal(result.ok, false, bad);
    assert.deepEqual(result.errors, ['handleProfileWidth'], bad);
  }
  assert.deepEqual(form.parsePanelForm({ ...VALID_FORM, width: '6', handleProfileWidth: '3' }, 'cm').errors, ['handleProfileWidth']);
  // Not a J panel: the field is ignored, even a bad one.
  const plain = form.parsePanelForm({ ...VALID_FORM, hasHandleProfile: false, handleProfileWidth: '4' }, 'cm');
  assert.equal(plain.ok, true);
  assert.equal('handleProfileWidth' in plain.preset, false);
  assert.equal(form.parsePanelForm({ ...VALID_FORM, hasHandleProfile: false, handleProfileWidth: '99' }, 'cm').ok, true);

  const back = form.panelToForm({ id: 'x', name: 'n', height: 280, width: 207, hasHandleProfile: true, handleProfileWidth: 4 }, 'cm');
  assert.equal(back.handleProfileWidth, '4');
  assert.equal(form.panelToForm({ id: 'x', name: 'n', height: 280, width: 207, hasHandleProfile: true, handleProfileWidth: 4 }, 'mm').handleProfileWidth, '40');
  assert.equal(form.panelToForm({ id: 'x', name: 'n', height: 280, width: 207, hasHandleProfile: true }, 'cm').handleProfileWidth, '');
  assert.equal(form.panelToForm({ id: 'x', name: 'n', height: 280, width: 207, handleProfileWidth: 4 }, 'cm').handleProfileWidth, '');
});

const INPUT = { name: 'MDF', height: 280, width: 207, material: 'mdf', hasHandleProfile: true };
const ROW = { id: 'r1', user_id: 'u', name: 'MDF', height: 280, width: 207, material: 'mdf', color: null, has_grain: false, grain_orientation: null };

test('account store writes and reads handle_profile_width', () => {
  assert.equal(store.toPresetRow('u', { ...INPUT, handleProfileWidth: 4 }).handle_profile_width, 4);
  assert.equal('handle_profile_width' in store.toPresetRow('u', INPUT), false);
  // Only a J panel keeps a width.
  assert.equal('handle_profile_width' in store.toPresetRow('u', { ...INPUT, hasHandleProfile: false, handleProfileWidth: 4 }), false);
  assert.equal('handle_profile_width' in store.toPresetRow('u', { ...INPUT, handleProfileWidth: null }), false);
  assert.equal(store.toPresetUpdate({ ...INPUT, handleProfileWidth: 4 }).handle_profile_width, 4);
  // Clearing is saved.
  assert.equal(store.toPresetUpdate(INPUT).handle_profile_width, null);
  assert.equal(store.toPresetUpdate({ ...INPUT, hasHandleProfile: false, handleProfileWidth: 4 }).handle_profile_width, null);
  assert.equal(store.toAccountPreset({ ...ROW, has_handle_profile: true, handle_profile_width: 4 }).handleProfileWidth, 4);
  // NUMERIC comes back from PostgREST as a string.
  assert.equal(store.toAccountPreset({ ...ROW, has_handle_profile: true, handle_profile_width: '4.50' }).handleProfileWidth, 4.5);
  assert.equal('handleProfileWidth' in store.toAccountPreset(ROW), false);
  assert.equal('handleProfileWidth' in store.toAccountPreset({ ...ROW, has_handle_profile: true }), false);
  assert.equal('handleProfileWidth' in store.toAccountPreset({ ...ROW, has_handle_profile: true, handle_profile_width: null }), false);
  // Not a J panel, or not a valid width: no width.
  assert.equal('handleProfileWidth' in store.toAccountPreset({ ...ROW, handle_profile_width: 4 }), false);
  assert.equal('handleProfileWidth' in store.toAccountPreset({ ...ROW, has_handle_profile: true, handle_profile_width: 150 }), false);
  assert.equal(store.PresetInputSchema.parse({ ...INPUT, handleProfileWidth: 4 }).handleProfileWidth, 4);
  assert.equal(store.PresetInputSchema.safeParse({ ...INPUT, handleProfileWidth: 20 }).success, false);
  assert.equal(store.PresetInputSchema.safeParse({ ...INPUT, handleProfileWidth: 0 }).success, false);
});

test('the account store falls back when the 025 column is missing', async () => {
  const selects = [];
  const db = {
    from: () => {
      const query = {
        select: (cols) => (selects.push(cols), query),
        eq: () => query,
        order: () => query,
        then: (resolve, reject) =>
          Promise.resolve(selects.length === 1 ? { data: null, error: MISSING_WIDTH_COLUMN } : { data: [ROW], error: null }).then(resolve, reject),
      };
      return query;
    },
  };
  const { data, error } = await store.selectUserPresets(db, 'u');
  assert.equal(error, null);
  assert.deepEqual(data, [ROW]);
  assert.equal(selects.length, 2);
  assert.ok(selects[0].includes('handle_profile_width'));
  assert.ok(selects[1].includes('has_handle_profile'));
  assert.ok(!selects[1].includes('handle_profile_width'));
  assert.ok(selects[1].includes('price_per_sheet'));
});

/** An insert builder that refuses any statement that touches a column listed in `missing`. */
function insertDb(missing) {
  const calls = [];
  const db = {
    from: () => ({
      insert: (values) => ({
        select: (cols) => {
          calls.push({ values, cols });
          const touches = (column) => cols.includes(column) || values.some((row) => column in row);
          const bad = missing.find(touches);
          const result = bad ? { data: null, error: { code: '42703', message: `column panel_presets.${bad} does not exist` } } : { data: values, error: null };
          return { then: (resolve, reject) => Promise.resolve(result).then(resolve, reject) };
        },
      }),
    }),
  };
  return { db, calls };
}

test('insertUserPresets retries without the 025 column only when no row has a width', async () => {
  const plainRows = [{ user_id: 'u', name: 'A', height: 280, width: 207, has_handle_profile: true }];
  const first = insertDb(['handle_profile_width']);
  const done = await store.insertUserPresets(first.db, plainRows);
  assert.equal(done.error, null);
  assert.equal(first.calls.length, 2);
  assert.ok(first.calls[0].cols.includes('handle_profile_width'));
  assert.ok(first.calls[1].cols.includes('has_handle_profile'));
  assert.ok(!first.calls[1].cols.includes('handle_profile_width'));
  assert.deepEqual(first.calls[1].values, plainRows);

  const wideRows = [{ ...plainRows[0], handle_profile_width: 4 }];
  const second = insertDb(['handle_profile_width']);
  const refused = await store.insertUserPresets(second.db, wideRows);
  assert.ok(refused.error, 'a row with a width needs migration 025');
  // Every statement still carried the width: it was never stripped.
  assert.ok(second.calls.every((call) => call.values.every((row) => row.handle_profile_width === 4)));

  // After 025, everything goes in at the first try.
  const third = insertDb([]);
  assert.equal((await store.insertUserPresets(third.db, wideRows)).error, null);
  assert.equal(third.calls.length, 1);
});

function patch(id, body) {
  return [
    new Request(`https://qatlia.example/api/panel-presets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  ];
}

const J_ROW = { id: PRESET_ID, user_id: UUID, name: 'MDF J', height: 280, width: 207, material: 'mdf', color: null, has_grain: false, grain_orientation: null, price_per_sheet: '320.00', has_handle_profile: true, created_at: '2026-12-03T08:00:00Z' };
const J_BODY = { name: 'MDF J', height: 280, width: 207, material: 'mdf', hasHandleProfile: true };

test('the [id] route saves without the 025 column when no width is set', async () => {
  state.rows = [J_ROW];
  state.widthColumnMissing = true;
  state.writes = [];

  const res = await itemRoute().PATCH(...patch(PRESET_ID, { ...J_BODY, pricePerSheet: 350 }));

  assert.equal(res.status, 200);
  const { preset } = await res.json();
  assert.equal(preset.hasHandleProfile, true);
  assert.equal(preset.pricePerSheet, 350);
  assert.equal('handleProfileWidth' in preset, false);
  assert.equal(state.writes.length, 1);
  assert.equal('handle_profile_width' in state.writes[0], false);
  assert.equal(state.rows[0].has_handle_profile, true);
  assert.equal(state.rows[0].price_per_sheet, 350);

  // A price alone still keeps the handle in the answer.
  const priceOnly = await itemRoute().PATCH(...patch(PRESET_ID, { pricePerSheet: 410 }));
  assert.equal(priceOnly.status, 200);
  assert.equal((await priceOnly.json()).preset.hasHandleProfile, true);
  assert.equal(state.rows[0].price_per_sheet, 410);
});

test('the [id] route refuses a width while the 025 column is missing, and writes nothing', async () => {
  state.rows = [J_ROW];
  state.widthColumnMissing = true;
  state.writes = [];

  const res = await itemRoute().PATCH(...patch(PRESET_ID, { ...J_BODY, handleProfileWidth: 4 }));

  assert.equal(res.status, 503);
  assert.equal(state.writes.length, 0);
  assert.equal(state.rows[0].name, 'MDF J');
});

test('after migration 025 the width is saved and read back, and clearing takes it off', async () => {
  state.rows = [J_ROW];
  state.widthColumnMissing = false;
  state.writes = [];

  const set = await itemRoute().PATCH(...patch(PRESET_ID, { ...J_BODY, handleProfileWidth: 4 }));
  assert.equal(set.status, 200);
  assert.equal((await set.json()).preset.handleProfileWidth, 4);
  assert.equal(state.rows[0].handle_profile_width, 4);

  const cleared = await itemRoute().PATCH(...patch(PRESET_ID, J_BODY));
  assert.equal(cleared.status, 200);
  assert.equal('handleProfileWidth' in (await cleared.json()).preset, false);
  assert.equal(state.rows[0].handle_profile_width, null);

  // Two J panels that differ only by their width are two panels.
  state.rows = [J_ROW, { ...J_ROW, id: '33333333-3333-4444-8888-555555555555', name: 'MDF J large', handle_profile_width: 5 }];
  const same = await itemRoute().PATCH(...patch(PRESET_ID, { ...J_BODY, handleProfileWidth: 5 }));
  assert.equal(same.status, 409);
  assert.equal((await itemRoute().PATCH(...patch(PRESET_ID, { ...J_BODY, handleProfileWidth: 6 }))).status, 200);
});

test('the PDF payload sheet carries handleProfileWidth', () => {
  const pdf = (sheet) => buildPdfPayload('p', sheet, [], {}, 'cm');
  assert.equal(pdf({ ...SHEET, hasHandleProfile: true, handleProfileWidth: 4 }).sheet.handleProfileWidth, 4);
  assert.equal('handleProfileWidth' in pdf({ ...SHEET, hasHandleProfile: true }).sheet, false);
  assert.equal('handleProfileWidth' in pdf({ ...SHEET, handleProfileWidth: 4 }).sheet, false);
  assert.equal('handleProfileWidth' in pdf(SHEET).sheet, false);
});

test('the new error message exists in the three catalogs', () => {
  for (const [locale, file] of [['fr', 'fr'], ['en', 'en'], ['ar', 'ar']]) {
    const message = loadTsModule(`src/i18n/messages/${file}.ts`)[locale].atelier.stock.handleProfileWidthError;
    assert.equal(typeof message, 'string', locale);
    assert.ok(message.length > 0, locale);
  }
  assert.equal(
    loadTsModule('src/i18n/messages/fr.ts').fr.atelier.stock.handleProfileWidthError,
    // The bounds come from the caller, in the display unit (cm or mm).
    'Entre {min} et {max} {unit}, et moins de la moitié de la largeur du panneau.',
  );
});

test('migration 025 adds the column, additive only', () => {
  const sql = read('supabase/migrations/025_panel_handle_profile_width.sql');
  assert.match(sql, /ALTER TABLE public\.panel_presets\s+ADD COLUMN IF NOT EXISTS handle_profile_width NUMERIC/i);
  assert.doesNotMatch(sql, /DROP\s|DELETE\s|TRUNCATE/i);
});
