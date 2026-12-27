const test = require('node:test');
const assert = require('node:assert/strict');
const jpeg = require('jpeg-js');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// The photo of a sheet the bot planned is kept with the account's project
// (owner, 27/12/2026: the back office said « saisie à la main » for a sheet
// sent as a photo), and follows when that account is brought into another.

const { keepSheetPhoto, withMovedScans } = loadTsModule('src/lib/whatsapp/kept-photo.ts');
const { createWhatsappProject, updateWhatsappProjectPanel } = loadTsModule('src/lib/whatsapp/project.ts');
const { planAndAnswer } = loadTsModule('src/lib/whatsapp/plan-answer.ts');
const { confirmLinkOnSite } = loadTsModule('src/lib/whatsapp/link-account.ts');
const { getClientProject } = loadTsModule('src/lib/admin/project-detail.ts');
const { SCAN_IMAGE_MAX_BYTES, isOwnScanPath } = loadTsModule('src/lib/projects/scan-image.ts');
const { SCAN_THUMB_MAX_CHARS } = loadTsModule('src/lib/projects/scan-thumb.ts');

const BOT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SITE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PROJECT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const FILE_1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01.jpg';
const FILE_2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddd02.jpg';
const WA = '212600000001';
const NOW = new Date('2026-12-27T20:00:00Z');
const PIECES = [
  { name: '', height: 72, width: 56, quantity: 2 },
  { name: '', height: 56, width: 54, quantity: 1 },
];
const SHEET = { height: 278, width: 208 };
const PDF = 'data:application/pdf;base64,JVBERi0xLjQK';

/** A JPEG photo; `grainy` makes it heavy, as a sharp phone photo is. */
function photo(width, height, grainy = false) {
  const data = Buffer.alloc(width * height * 4, 200);
  if (grainy) {
    let seed = 7;
    for (let i = 0; i < data.length; i += 4) {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      data.fill(180 + ((seed >> 16) % 40), i, i + 3);
    }
  }
  return `data:image/jpeg;base64,${jpeg.encode({ data, width, height }, grainy ? 95 : 80).data.toString('base64')}`;
}

const called = (fake, name) => fake.state.rpcCalls.filter((c) => c.name === name).map((c) => c.args);
const has = (call, op) => call.ops.some(([o]) => o === op);

async function quietly(run) {
  const errors = test.mock.method(console, 'error', () => {});
  try {
    return await run();
  } finally {
    errors.mock.restore();
  }
}

test('the photo goes as it came to the account\'s own folder of the private bucket', async () => {
  const fake = createFakeSupabase();
  const dataUrl = photo(80, 60);
  const scan = await keepSheetPhoto(fake.client, BOT, dataUrl);
  const [upload] = called(fake, 'storage.upload');
  assert.equal(upload.bucket, 'scans');
  assert.ok(isOwnScanPath(scan.path, BOT), scan.path);
  assert.equal(upload.path, scan.path);
  assert.equal(upload.options.contentType, 'image/jpeg');
  assert.deepEqual(upload.bytes, Buffer.from(dataUrl.split(',')[1], 'base64'));
  assert.equal(scan.thumb, dataUrl);
});

test('a photo too heavy for the bucket is made smaller, and its thumbnail stays light', async () => {
  const fake = createFakeSupabase();
  const heavy = photo(2000, 1500, true);
  assert.ok(Buffer.from(heavy.split(',')[1], 'base64').length > SCAN_IMAGE_MAX_BYTES, 'the photo is over the limit');
  const scan = await keepSheetPhoto(fake.client, BOT, heavy);
  const [upload] = called(fake, 'storage.upload');
  assert.ok(upload.bytes.length <= SCAN_IMAGE_MAX_BYTES, `${upload.bytes.length} bytes`);
  const kept = jpeg.decode(upload.bytes);
  assert.deepEqual([kept.width, kept.height], [1600, 1200]);
  assert.ok(scan.thumb.startsWith('data:image/jpeg;base64,'));
  assert.ok(scan.thumb.length <= SCAN_THUMB_MAX_CHARS, `${scan.thumb.length} characters`);
});

test('a PDF, a broken file, a refused or too slow storage: no photo, nothing thrown', async () => {
  const fake = createFakeSupabase();
  assert.equal(await keepSheetPhoto(fake.client, BOT, PDF), null);
  assert.equal(await keepSheetPhoto(fake.client, BOT, 'data:image/jpeg;base64,AAA'), null);
  assert.equal(called(fake, 'storage.upload').length, 0);
  fake.state.storageError = { message: 'down' };
  assert.equal(await quietly(() => keepSheetPhoto(fake.client, BOT, photo(20, 20))), null);
  const stuck = { storage: { from: () => ({ upload: () => new Promise(() => {}) }) } };
  assert.equal(await quietly(() => keepSheetPhoto(stuck, BOT, photo(20, 20), 20)), null);
});

const newProject = (fake, extra) =>
  createWhatsappProject(fake.client, { userId: BOT, readId: 'r1', pieces: PIECES, sheet: SHEET, code: 'abcdefghjk', now: NOW, ...extra });
const savedOptions = (fake) => fake.ops('projects', 'insert')[0][0].options_json;

test('the project of a photo holds it as sheet 1, and its pieces say so', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.projects = [{ id: PROJECT }];
  assert.equal(await newProject(fake, { origin: 'photo', photo: photo(80, 60) }), PROJECT);
  const options = savedOptions(fake);
  assert.equal(options.scans.length, 1);
  assert.equal(options.scans[0].path, called(fake, 'storage.upload')[0].path);
  assert.deepEqual(options.pieces.map((p) => p.scanIndex), [1, 1]);
  assert.equal(options.whatsappOrigin, 'photo');
});

test('a photo that cannot be kept: the project all the same, with no sheet', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.projects = [{ id: PROJECT }];
  fake.state.storageError = { message: 'down' };
  assert.equal(await quietly(() => newProject(fake, { origin: 'photo', photo: photo(80, 60) })), PROJECT);
  const options = savedOptions(fake);
  assert.equal('scans' in options, false);
  assert.ok(options.pieces.every((p) => p.scanIndex === undefined));
  assert.equal(options.whatsappOrigin, 'photo');
});

// The panel changed, or a size corrected after the comma question.
test('the plan made again keeps the photo and the pieces\' sheet', async () => {
  const scans = [{ path: `${BOT}/${FILE_1}` }];
  for (const [saved, expected] of [[{ scans, whatsappOrigin: 'photo' }, 1], [{}, undefined]]) {
    const fake = createFakeSupabase();
    fake.state.tables.whatsapp_photo_reads = [{ project_id: PROJECT }];
    fake.state.tables.projects = [{ options_json: saved }];
    await updateWhatsappProjectPanel(fake.client, 'r1', { pieces: PIECES, sheet: { height: 244, width: 122 }, code: 'c' });
    const options = fake.ops('projects', 'update')[0][0].options_json;
    assert.deepEqual(options.scans, saved.scans);
    assert.equal(options.whatsappOrigin, saved.whatsappOrigin);
    assert.deepEqual(options.pieces.map((p) => p.scanIndex), [expected, expected]);
  }
});

function plan(extra) {
  const fake = createFakeSupabase();
  fake.state.tables.profiles = [{ credits: 5 }];
  fake.state.tables.projects = [{ id: PROJECT }];
  fake.state.rpcResult = (name) => ({
    data: name === 'whatsapp_charge_read' ? (extra.charge ?? { success: true }) : { success: true, charged: 1, list_id: null, lists_left: 4, balance: 5 },
    error: null,
  });
  const order = [];
  const upload = fake.client.storage.from('scans').upload;
  fake.client.storage.from = () => ({ upload: (...args) => (order.push('upload'), upload(...args)) });
  const run = planAndAnswer({
    db: fake.client,
    readId: 'r1',
    waId: WA,
    account: { userId: BOT, created: false },
    read: { pieces: PIECES, sheet: null },
    lang: 'ar',
    now: NOW,
    photo: photo(80, 60),
    deliver: async () => true,
    deliverImage: async () => {
      order.push('plan');
      return true;
    },
    fail: async () => 'failed',
    ...extra,
  });
  return run.then(() => ({ fake, order }));
}

test('the plan goes out first, then its photo is kept', async () => {
  const { fake, order } = await plan({});
  assert.deepEqual(order, ['plan', 'upload']);
  assert.equal(savedOptions(fake).scans.length, 1);
});

test('typed measures, or no credit left: no photo kept', async () => {
  const typed = await plan({ typed: true });
  assert.deepEqual(typed.order, ['plan']);
  assert.equal(savedOptions(typed.fake).whatsappOrigin, 'typed');
  assert.equal('scans' in savedOptions(typed.fake), false);
  const refused = await plan({ charge: { success: false, error: 'INSUFFICIENT_CREDITS' } });
  assert.deepEqual(refused.order, []);
});

// Bringing the bot's account into the site account (migration 033): refused
// while the first holds photos, so they move first.
function link({ answers, moveError } = {}) {
  const fake = createFakeSupabase();
  const row = { code: 'ABC234', user_id: SITE, wa_id: WA, number_ok_at: NOW.toISOString(), expires_at: new Date(NOW.getTime() + 60_000).toISOString(), used_at: null };
  fake.state.tables.whatsapp_link_codes = [row];
  fake.state.tables.whatsapp_accounts = [{ user_id: BOT }];
  fake.state.tables.projects = [
    { id: 'p1', options_json: { projectName: 'A', scans: [{ thumb: 't', path: `${BOT}/${FILE_1}` }] } },
    { id: 'p2', options_json: { projectName: 'B' } },
    { id: 'p3', options_json: { scanPath: `${BOT}/${FILE_2}` } },
  ];
  fake.state.storage = { scans: [FILE_1, FILE_2] };
  fake.state.moveError = moveError;
  const left = [...answers];
  fake.state.rpcResult = () => {
    const answer = left.shift();
    if (answer instanceof Error) return { data: null, error: { code: answer.message } };
    return { data: answer, error: null };
  };
  const run = () => quietly(() => confirmLinkOnSite({ db: fake.client, userId: SITE, code: 'ABC234', accept: true, now: NOW }));
  return { fake, run };
}
const HAS_SCANS = { ok: false, error: 'HAS_SCANS' };
const moves = (fake) => called(fake, 'storage.move').map(({ from, to }) => [from, to]);
const THERE = [[`${BOT}/${FILE_1}`, `${SITE}/${FILE_1}`], [`${BOT}/${FILE_2}`, `${SITE}/${FILE_2}`]];
const BACK = THERE.map(([from, to]) => [to, from]);

test('an account with photos is brought in with them, and its projects follow', async () => {
  const { fake, run } = link({ answers: [HAS_SCANS, { ok: true, result: 'merged' }] });
  assert.equal(await run(), 'merged');
  assert.deepEqual(moves(fake), THERE);
  const updates = fake.state.fromCalls.filter((c) => c.table === 'projects' && has(c, 'update'));
  assert.deepEqual(updates.map((c) => c.ops.find(([op]) => op === 'update')[1][0].options_json), [
    { projectName: 'A', scans: [{ thumb: 't', path: `${SITE}/${FILE_1}` }] },
    { scanPath: `${SITE}/${FILE_2}` },
  ]);
  for (const call of updates) assert.ok(call.ops.some(([op, args]) => op === 'eq' && args[0] === 'user_id' && args[1] === SITE));
});

test('a photo that does not move: all go back, nothing linked, the advisor as before', async () => {
  const { fake, run } = link({ answers: [HAS_SCANS], moveError: (from) => (from === `${BOT}/${FILE_2}` ? { message: 'no' } : null) });
  assert.equal(await run(), 'has_scans');
  assert.deepEqual(moves(fake), [...THERE, BACK[0]]);
  assert.equal(called(fake, 'whatsapp_link_number').length, 1);
  assert.equal(fake.ops('projects', 'update').length, 0);
});

test('the link refused or lost after the move: the photos go back', async () => {
  const refused = link({ answers: [HAS_SCANS, { ok: false, error: 'CODE_INVALID' }] });
  assert.equal(await refused.run(), 'invalid');
  assert.deepEqual(moves(refused.fake), [...THERE, ...BACK]);
  const lost = link({ answers: [HAS_SCANS, new Error('timeout')] });
  await assert.rejects(lost.run());
  assert.deepEqual(moves(lost.fake), [...THERE, ...BACK]);
});

test('no answer, but the link was made: the photos stay with the site account', async () => {
  const { fake, run } = link({ answers: [HAS_SCANS, new Error('timeout')] });
  let looks = 0;
  fake.state.tables.whatsapp_accounts = () => [{ user_id: (looks += 1) === 1 ? BOT : SITE }];
  assert.equal(await run(), 'merged');
  assert.deepEqual(moves(fake), THERE);
  assert.equal(fake.ops('projects', 'update').length, 2);
});

test('only the account\'s own photo paths follow', () => {
  assert.equal(withMovedScans(null, BOT, SITE), null);
  assert.equal(withMovedScans({ scans: [{ thumb: 't' }, 'x'] }, BOT, SITE), null);
  assert.equal(withMovedScans({ scans: [{ path: `${SITE}/${FILE_1}` }] }, BOT, SITE), null);
});

// The back office never says « saisie à la main » for the bot, nor a photo it is not sure of.
test('the back office knows where a bot project came from', async () => {
  for (const [options, read, charge, origin] of [
    [{}, null, null, 'site'],
    [{ source: 'whatsapp', whatsappOrigin: 'photo' }, null, null, 'whatsapp_photo'],
    [{ source: 'whatsapp', whatsappOrigin: 'typed' }, null, null, 'whatsapp_typed'],
    // Before 27/12/2026: the credit of a photo read has its own key.
    [{ source: 'whatsapp' }, { id: 'r1' }, { id: 't1' }, 'whatsapp_photo'],
    [{ source: 'whatsapp' }, { id: 'r1' }, null, 'whatsapp'],
    [{ source: 'whatsapp' }, null, null, 'whatsapp'],
  ]) {
    const fake = createFakeSupabase();
    fake.state.tables.projects = { id: PROJECT, user_id: BOT, name: 'WhatsApp', created_at: NOW.toISOString(), options_json: options };
    fake.state.tables.whatsapp_photo_reads = read;
    fake.state.tables.credit_transactions = charge;
    const res = await getClientProject(fake.client, BOT, PROJECT);
    assert.equal(res.origin, origin, JSON.stringify({ options, read, charge }));
    if (charge) {
      const lookup = fake.state.fromCalls.find((c) => c.table === 'credit_transactions');
      assert.ok(lookup.ops.some(([op, args]) => op === 'eq' && args[0] === 'stripe_payment_id' && args[1] === 'whatsapp:r1'));
    }
  }
});
