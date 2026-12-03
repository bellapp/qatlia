const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// Panel with an integrated J handle (design 2026-12-02): a stock panel whose two
// sides along its height carry a moulded handle. The attribute travels from the
// database to the sheet the optimizer and the PDF receive.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

stubModule('@supabase/supabase-js', { createClient: () => ({}) });
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://real.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sbsvc_real';

const rules = loadTsModule('src/lib/panel-preset-rules.ts');
const form = loadTsModule('src/lib/panel-form.ts');
const store = loadTsModule('src/lib/panel-presets-store.ts');
const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
const { SheetSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
const { buildPdfPayload } = loadTsModule('src/lib/pdf-payload.ts');

test('isSamePanel: the same board with and without the J handle are two panels', () => {
  const plain = { height: 280, width: 207, material: 'mdf' };
  assert.equal(rules.isSamePanel(plain, { ...plain, hasHandleProfile: true }), false);
  assert.equal(rules.isSamePanel(plain, { ...plain, hasHandleProfile: false }), true);
  assert.equal(rules.isSamePanel({ ...plain, hasHandleProfile: true }, { ...plain, hasHandleProfile: true }), true);
});

test('a grained handle panel reads as vertical grain', () => {
  assert.equal(rules.presetGrainKey({ hasGrain: true, grainOrientation: 'horizontal', hasHandleProfile: true }), 'vertical');
  assert.equal(rules.presetGrainKey({ hasGrain: true, grainOrientation: 'horizontal' }), 'horizontal');
  assert.equal(rules.presetGrainKey({ hasGrain: false, hasHandleProfile: true }), 'none');
});

test('isLyingHandlePanel warns only when ticked and wider than tall', () => {
  assert.equal(rules.isLyingHandlePanel({ height: 280, width: 207, hasHandleProfile: true }), false);
  assert.equal(rules.isLyingHandlePanel({ height: 207, width: 280, hasHandleProfile: true }), true);
  assert.equal(rules.isLyingHandlePanel({ height: 207, width: 280, hasHandleProfile: false }), false);
  assert.equal(rules.isLyingHandlePanel({ height: 207, width: 280 }), false);
});

test('panel form round-trips the handle box and forces a vertical grain', () => {
  const valid = { ...form.EMPTY_PANEL_FORM, name: 'Poignée J', height: '280', width: '207', material: 'mdf' };
  const parsed = form.parsePanelForm({ ...valid, hasHandleProfile: true, hasGrain: true, grainOrientation: 'horizontal' }, 'cm');
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.preset, {
    name: 'Poignée J', height: 280, width: 207, material: 'mdf',
    hasHandleProfile: true, hasGrain: true, grainOrientation: 'vertical',
  });
  // Unticked: no key at all, the grain keeps the direction typed.
  const plain = form.parsePanelForm({ ...valid, hasGrain: true, grainOrientation: 'horizontal' }, 'cm');
  assert.equal('hasHandleProfile' in plain.preset, false);
  assert.equal(plain.preset.grainOrientation, 'horizontal');

  const back = form.panelToForm({ id: 'x', name: 'n', height: 280, width: 207, hasHandleProfile: true }, 'cm');
  assert.equal(back.hasHandleProfile, true);
  assert.equal(form.panelToForm({ id: 'x', name: 'n', height: 280, width: 207 }, 'cm').hasHandleProfile, false);
  assert.equal(form.EMPTY_PANEL_FORM.hasHandleProfile, false);
  // A handle panel's grain is always along the height, whatever was stored.
  const grained = form.panelToForm({ id: 'x', name: 'n', height: 280, width: 207, hasGrain: true, grainOrientation: 'horizontal', hasHandleProfile: true }, 'cm');
  assert.equal(grained.grainOrientation, 'vertical');
  const plainGrained = form.panelToForm({ id: 'x', name: 'n', height: 280, width: 207, hasGrain: true, grainOrientation: 'horizontal' }, 'cm');
  assert.equal(plainGrained.grainOrientation, 'horizontal');
});

const INPUT = { name: 'MDF', height: 280, width: 207, material: 'mdf' };
const ROW = { id: 'r1', user_id: 'u', name: 'MDF', height: 280, width: 207, material: 'mdf', color: null, has_grain: false, grain_orientation: null };

test('account store writes and reads has_handle_profile', () => {
  assert.equal(store.toPresetRow('u', { ...INPUT, hasHandleProfile: true }).has_handle_profile, true);
  assert.equal('has_handle_profile' in store.toPresetRow('u', { ...INPUT }), false);
  assert.equal(store.toPresetUpdate({ ...INPUT }).has_handle_profile, false);
  assert.equal(store.toPresetUpdate({ ...INPUT, hasHandleProfile: true }).has_handle_profile, true);
  assert.equal(store.toAccountPreset({ ...ROW, has_handle_profile: true }).hasHandleProfile, true);
  assert.equal('hasHandleProfile' in store.toAccountPreset({ ...ROW }), false);
  assert.equal('hasHandleProfile' in store.toAccountPreset({ ...ROW, has_handle_profile: false }), false);
  // A handle panel keeps its grain vertical in the store too.
  const grained = store.toPresetRow('u', { ...INPUT, hasHandleProfile: true, hasGrain: true, grainOrientation: 'horizontal' });
  assert.equal(grained.grain_orientation, 'vertical');
  assert.equal(store.PresetInputSchema.parse({ ...INPUT, hasHandleProfile: true }).hasHandleProfile, true);
});

test('the account store falls back when the 024 column is missing', async () => {
  const selects = [];
  const db = {
    from: () => {
      const query = {
        select: (cols) => (selects.push(cols), query),
        eq: () => query,
        order: () => query,
        then: (resolve, reject) =>
          Promise.resolve(
            // Migration 025 is missing too (the first select), then 024 (the second).
            selects.length === 1
              ? { data: null, error: { code: '42703', message: 'column panel_presets.handle_profile_width does not exist' } }
              : selects.length === 2
                ? { data: null, error: { code: '42703', message: 'column panel_presets.has_handle_profile does not exist' } }
                : { data: [ROW], error: null },
          ).then(resolve, reject),
      };
      return query;
    },
  };
  const { data, error } = await store.selectUserPresets(db, 'u');
  assert.equal(error, null);
  assert.deepEqual(data, [ROW]);
  assert.equal(selects.length, 3);
  assert.ok(selects[0].includes('has_handle_profile'));
  assert.ok(selects[1].includes('has_handle_profile'));
  assert.ok(!selects[2].includes('has_handle_profile'));
  assert.ok(selects[2].includes('price_per_sheet'));
});

const sheet = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1 };
const options = { kerfWidth: 3, showLabels: true, singleSheetOnly: false, considerMaterial: false, edgeBanding: false, grainDirection: false, optimizationPriority: 'min_waste' };
const pieces = [{ id: 'a', name: 'Côté', height: 200, width: 60, quantity: 2, material: 'mdf' }];
const key = (s) => planInputsKey({ pieces, sheets: [s], options, cutMode: '2d' });

test('plan inputs key changes with the handle box only', () => {
  assert.equal(key(sheet), key({ ...sheet, hasHandleProfile: false }));
  assert.notEqual(key(sheet), key({ ...sheet, hasHandleProfile: true }));
});

// Keys computed before the 2026-12-03 rule (a J piece lies with its second
// measure along the profile). A J plan saved with one of them was laid out the
// old way: it must read as outdated, a project without a J panel must not.
const KEY_PLAIN_BEFORE = 'u9xctjlyfzna';
const KEY_J_BEFORE = 'ja1ex413zn2k8';
const KEY_J_WIDTH_4_BEFORE = '1vwapt914fvni2';

test('plan inputs key: a plain project keeps its key, a J project no longer matches a plan made the old way', () => {
  assert.equal(key(sheet), KEY_PLAIN_BEFORE);
  assert.equal(key({ ...sheet, hasHandleProfile: false }), KEY_PLAIN_BEFORE);
  assert.notEqual(key({ ...sheet, hasHandleProfile: true }), KEY_J_BEFORE);
  assert.notEqual(key({ ...sheet, hasHandleProfile: true, handleProfileWidth: 4 }), KEY_J_WIDTH_4_BEFORE);
  // Still a stable key: same inputs, same key.
  assert.equal(key({ ...sheet, hasHandleProfile: true }), key({ ...sheet, hasHandleProfile: true }));
  // Two J sheets among plain ones: only the J one carries the marker.
  const mixed = (j) => planInputsKey({ pieces, sheets: [sheet, { ...sheet, id: 's1', hasHandleProfile: j }], options, cutMode: '2d' });
  assert.notEqual(mixed(true), mixed(false));
});

test('the optimize schema and the PDF payload keep hasHandleProfile', () => {
  const parsed = SheetSchema.parse({ ...sheet, hasHandleProfile: true });
  assert.equal(parsed.hasHandleProfile, true);
  const payload = buildPdfPayload('p', { ...sheet, hasHandleProfile: true }, [], {}, 'cm');
  assert.equal(payload.sheet.hasHandleProfile, true);
  const plain = buildPdfPayload('p', sheet, [], {}, 'cm');
  assert.equal('hasHandleProfile' in plain.sheet, false);
});

test('migration 024 adds the column, additive only', () => {
  const sql = read('supabase/migrations/024_panel_handle_profile.sql');
  assert.match(sql, /ALTER TABLE public\.panel_presets\s+ADD COLUMN IF NOT EXISTS has_handle_profile BOOLEAN NOT NULL DEFAULT false/i);
  assert.doesNotMatch(sql, /DROP\s|DELETE\s|TRUNCATE/i);
});
