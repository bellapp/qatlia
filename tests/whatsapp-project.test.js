const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// Each sheet the bot plans for an account becomes a project of that account
// (spec 2026-12-19-whatsapp-comptes): its history in the app, opened as the
// atelier opens any saved project (history/page.tsx → qatlia_saved_project).

const { projectName, projectOptions, createWhatsappProject, updateWhatsappProjectPanel } = loadTsModule('src/lib/whatsapp/project.ts');

const PIECES = [
  { name: 'جنب', height: 72, width: 56, quantity: 2 },
  { name: '', height: 56, width: 54, quantity: 1 },
];
const SHEET = { height: 278, width: 208 };
// 10:51 in Morocco (UTC+1).
const NOW = new Date('2026-12-19T09:51:30Z');
const has = (call, op) => call.ops.some(([o]) => o === op);
const opArgs = (call, op) => call.ops.find(([o]) => o === op)[1];

test('a project is named after the sheet\'s day and hour, in Morocco', () => {
  assert.equal(projectName(NOW), 'WhatsApp 19/12 10:51');
  assert.equal(projectName(new Date('2026-07-01T23:05:00Z')), 'WhatsApp 02/07 00:05');
});

test('the saved data is what the atelier restores: the pieces, the panel, the plan', () => {
  const options = projectOptions(PIECES, SHEET, 'abcdefghjk', NOW);
  assert.equal(options.pieces.length, 2);
  assert.equal(options.pieces[0].height, 72);
  assert.equal(options.pieces[0].quantity, 2);
  assert.equal(options.sheet.height, 278);
  assert.equal(options.sheet.width, 208);
  assert.deepEqual(options.sheets, [options.sheet]);
  assert.equal(options.projectName, 'WhatsApp 19/12 10:51');
  assert.equal(options.displayUnit, 'cm');
  assert.equal(options.canonicalUnit, 'cm');
  assert.ok(options.result && Array.isArray(options.result.sheets) && options.result.sheets.length >= 1);
  assert.equal(options.source, 'whatsapp');
  assert.equal(options.whatsappCode, 'abcdefghjk');
  // A saved project is not the link's free preview.
  assert.equal(options.photoPreview, undefined);
});

test('a project row, its pieces, and the read that made it', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.projects = (call) => (has(call, 'insert') ? [{ id: 'p1' }] : []);
  const id = await createWhatsappProject(fake.client, { userId: 'u1', readId: 'r1', pieces: PIECES, sheet: SHEET, code: 'abcdefghjk', now: NOW });
  assert.equal(id, 'p1');
  const [row] = fake.ops('projects', 'insert')[0];
  assert.equal(row.user_id, 'u1');
  assert.equal(row.name, 'WhatsApp 19/12 10:51');
  assert.equal(row.material, 'mdf');
  assert.equal(row.sheet_height, 278);
  assert.equal(row.sheet_width, 208);
  assert.equal(row.status, 'optimized');
  assert.equal(row.options_json.source, 'whatsapp');
  const [pieces] = fake.ops('pieces', 'insert')[0];
  assert.deepEqual(pieces, [
    { project_id: 'p1', label: 'جنب', width: 56, height: 72, quantity: 2, rotatable: true, sort_order: 0 },
    { project_id: 'p1', label: 'Pièce 2', width: 54, height: 56, quantity: 1, rotatable: true, sort_order: 1 },
  ]);
  const readUpdate = fake.state.fromCalls.find((c) => c.table === 'whatsapp_photo_reads');
  assert.deepEqual(opArgs(readUpdate, 'update'), [{ project_id: 'p1' }]);
  assert.deepEqual(opArgs(readUpdate, 'eq'), ['id', 'r1']);
});

test('a project that cannot be saved never stops the bot', async () => {
  const fake = createFakeSupabase();
  fake.state.tableErrors.projects = { code: 'XX000', message: 'boom' };
  assert.equal(await createWhatsappProject(fake.client, { userId: 'u1', readId: 'r1', pieces: PIECES, sheet: SHEET, code: 'c', now: NOW }), null);
});

test('a plan made again on another panel updates the read\'s project', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_photo_reads = [{ project_id: 'p1' }];
  fake.state.tables.projects = [{ options_json: { projectName: 'WhatsApp 19/12 10:51', source: 'whatsapp' } }];
  await updateWhatsappProjectPanel(fake.client, 'r1', { pieces: PIECES, sheet: { height: 244, width: 122 }, code: 'newcode234' });
  const update = fake.state.fromCalls.find((c) => c.table === 'projects' && has(c, 'update'));
  const [row] = opArgs(update, 'update');
  assert.equal(row.sheet_height, 244);
  assert.equal(row.sheet_width, 122);
  assert.equal(row.options_json.sheet.height, 244);
  assert.equal(row.options_json.projectName, 'WhatsApp 19/12 10:51');
  assert.equal(row.options_json.whatsappCode, 'newcode234');
  assert.deepEqual(opArgs(update, 'eq'), ['id', 'p1']);
});

test('a read with no project (made before 032, or never saved): nothing to update, nothing thrown', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_photo_reads = [{ project_id: null }];
  await updateWhatsappProjectPanel(fake.client, 'r1', { pieces: PIECES, sheet: SHEET, code: 'c' });
  assert.ok(!fake.state.fromCalls.some((c) => c.table === 'projects'));
  fake.state.tableErrors.whatsapp_photo_reads = { code: '42703', message: 'column project_id does not exist' };
  await updateWhatsappProjectPanel(fake.client, 'r1', { pieces: PIECES, sheet: SHEET, code: 'c' });
});
