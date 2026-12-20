const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// The plan of an account's sheet (spec 2026-12-19-whatsapp-comptes): charged
// before it goes out (1 crédit per photo, cover_plan_list for typed lists),
// sent with the balance, saved as a project. The same sheet sent again gets
// its plan again, for nothing.

const { planAndAnswer } = loadTsModule('src/lib/whatsapp/plan-answer.ts');
const { ACCOUNT_COPY, LOGIN_COPY, loginOfferButton, pdfButton } = loadTsModule('src/lib/whatsapp/copy.ts');

const WA = '212600000001';
const NOW = new Date('2026-12-19T09:51:30Z');
const PIECES = [
  { name: '', height: 72, width: 56, quantity: 2 },
  { name: '', height: 56, width: 54, quantity: 1 },
];
const ACCOUNT = { userId: 'u1', created: false };
const has = (call, op, ...args) => call.ops.some(([o, a]) => o === op && args.every((arg, i) => JSON.stringify(a[i]) === JSON.stringify(arg)));

function setup({ previous = null, credits = 19, charge = { success: true, charged: 1, balance: 19 }, cover = null } = {}) {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_photo_reads = (call) => (has(call, 'eq', 'status', 'ok') && has(call, 'select') ? (previous ? [previous] : []) : null);
  fake.state.tables.profiles = [{ credits }];
  fake.state.tables.projects = [{ id: 'p1' }];
  fake.state.rpcResult = (name) => {
    if (name === 'whatsapp_charge_read') return { data: charge, error: null };
    if (name === 'cover_plan_list') return { data: cover ?? { success: true, charged: 1, list_id: null, lists_left: 4, balance: credits }, error: null };
    return { data: null, error: null };
  };
  const sent = [];
  const cards = [];
  const input = {
    db: fake.client,
    readId: 'r1',
    waId: WA,
    account: ACCOUNT,
    read: { pieces: PIECES, sheet: null },
    lang: 'ar',
    now: NOW,
    deliver: async (text, kind) => {
      sent.push({ text, kind });
      return true;
    },
    deliverImage: async (link, caption, kind, card) => {
      cards.push(card);
      return true;
    },
    fail: async (reason, text) => {
      sent.push({ failed: reason, text });
      return 'failed';
    },
  };
  return { fake, input, sent, cards };
}

const completed = (fake) => fake.ops('whatsapp_photo_reads', 'update').map(([row]) => row).filter((row) => row.status === 'ok');
const failedRows = (fake) => fake.ops('whatsapp_photo_reads', 'update').map(([row]) => row).filter((row) => row.status === 'failed');

test('a photo: one crédit taken for this read, then the plan with the balance', async () => {
  const { fake, input, cards } = setup();
  assert.equal(await planAndAnswer(input), 'handled');
  const charge = fake.state.rpcCalls.find((c) => c.name === 'whatsapp_charge_read');
  assert.deepEqual(charge.args, { p_user_id: 'u1', p_read_id: 'r1' });
  assert.equal(completed(fake).length, 1);
  assert.equal(cards.length, 1);
  assert.ok(cards[0].body.endsWith(ACCOUNT_COPY.balance('ar', 19)), cards[0].body);
  assert.ok(!cards[0].body.includes(ACCOUNT_COPY.created.ar));
});

test('the balance goes in the text answer too, when the picture cannot go out', async () => {
  const { input, sent } = setup();
  input.deliverImage = async () => false;
  await planAndAnswer(input);
  const plan = sent.find((s) => s.kind === 'photo_result');
  assert.ok(plan.text.endsWith(ACCOUNT_COPY.balance('ar', 19)));
});

test('a new account: its free credits said once, on its first plan', async () => {
  const { input, cards } = setup();
  input.account = { userId: 'u1', created: true };
  await planAndAnswer(input);
  assert.ok(cards[0].body.endsWith(`${ACCOUNT_COPY.created.ar}\n${ACCOUNT_COPY.balance('ar', 19)}`));
});

test('the sheet is saved as a project of the account, after the plan went out', async () => {
  const { fake, input } = setup();
  await planAndAnswer(input);
  const [row] = fake.ops('projects', 'insert')[0];
  assert.equal(row.user_id, 'u1');
  assert.equal(row.options_json.source, 'whatsapp');
});

test('typed measures: the typed lists of the credit, as on the site', async () => {
  const { fake, input } = setup();
  input.typed = true;
  assert.equal(await planAndAnswer(input), 'handled');
  assert.ok(!fake.state.rpcCalls.some((c) => c.name === 'whatsapp_charge_read'));
  const cover = fake.state.rpcCalls.find((c) => c.name === 'cover_plan_list');
  assert.deepEqual(cover.args, { p_user_id: 'u1', p_keys: ['54x56', '56x72'], p_only_if_covered: false });
});

// Five photos at once with one crédit left: the reservations all saw 1.
test('no crédit left when the charge comes: no plan, the read freed, the person told', async () => {
  const { fake, input, sent, cards } = setup({ charge: { success: false, error: 'INSUFFICIENT_CREDITS', balance: 0 } });
  assert.equal(await planAndAnswer(input), 'handled');
  assert.equal(cards.length, 0);
  assert.equal(completed(fake).length, 0);
  assert.equal(failedRows(fake).length, 1);
  assert.deepEqual(sent, [{ text: ACCOUNT_COPY.noCredits.ar, kind: 'no_credits' }]);
  assert.ok(!fake.state.fromCalls.some((c) => c.table === 'projects'));
});

// The other photos of that album: the « recharge » text went out with the
// first one (no-credits.ts), its claim is taken.
test('no crédit left, the « recharge » text already claimed for this window: nothing more sent', async () => {
  const { fake, input, sent } = setup({ charge: { success: false, error: 'INSUFFICIENT_CREDITS', balance: 0 } });
  fake.state.tableErrors.whatsapp_messages = (call) =>
    call.ops.some(([op, args]) => op === 'insert' && args[0].kind === 'no_credits_claim') ? { code: '23505', message: 'duplicate key' } : null;
  assert.equal(await planAndAnswer(input), 'handled');
  assert.deepEqual(sent, []);
  assert.equal(failedRows(fake).length, 1);
});

test('the same sheet as the last plan: that plan again, no crédit, no new project', async () => {
  const previous = {
    id: 'r0',
    code: 'oldcode234',
    expires_at: new Date(NOW.getTime() + 60_000).toISOString(),
    // An hour ago: sent again later, the plan is sent again.
    created_at: new Date(NOW.getTime() - 60 * 60_000).toISOString(),
    // Another order: the same sheet.
    pieces: [PIECES[1], PIECES[0]],
    sheet: null,
    summary: { pieceCount: 3, lineCount: 2, sheetsUsed: 1, wastePercent: 80, sheet: { height: 278, width: 208 }, unplaced: 0 },
  };
  const { fake, input, cards } = setup({ previous });
  assert.equal(await planAndAnswer(input), 'handled');
  assert.equal(fake.state.rpcCalls.filter((c) => c.name !== 'auth.getUserById').length, 0);
  assert.equal(completed(fake).length, 0);
  const [failed] = failedRows(fake);
  assert.equal(failed.summary.details.sameSheet, 'oldcode234');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].url.endsWith('/oldcode234'), true);
  assert.ok(cards[0].body.endsWith(ACCOUNT_COPY.balance('ar', 19)));
  assert.ok(!fake.state.fromCalls.some((c) => c.table === 'projects'));
});

// bxjxhjff, 20/12/2026: « 260*60*6 / 230*60*4 » typed, then the same list said
// in a voice note; two identical plans 18 s apart. The plan of that same list,
// begun under SAME_SHEET_QUIET_MS ago, is just above: nothing is sent again.
test('the same sheet as a plan begun moments ago: nothing sent, no crédit, the read freed', async () => {
  const { SAME_SHEET_QUIET_MS } = loadTsModule('src/lib/whatsapp/plan-answer.ts');
  assert.equal(SAME_SHEET_QUIET_MS, 3 * 60_000);
  const previous = {
    id: 'r0',
    code: 'oldcode234',
    expires_at: new Date(NOW.getTime() + 60_000).toISOString(),
    created_at: new Date(NOW.getTime() - 18_000).toISOString(),
    pieces: [PIECES[1], PIECES[0]],
    sheet: null,
    summary: { pieceCount: 3, lineCount: 2, sheetsUsed: 1, wastePercent: 80, sheet: { height: 278, width: 208 }, unplaced: 0 },
  };
  const { fake, input, sent, cards } = setup({ previous });
  // That plan went out (a photo_result row since it began).
  fake.state.tables.whatsapp_messages = [{ wamid: 'wamid.plan' }];
  const offers = recordOffers(input);
  assert.equal(await planAndAnswer(input), 'handled');
  assert.deepEqual(sent, []);
  assert.equal(cards.length, 0);
  assert.equal(offers.length, 0);
  assert.equal(fake.state.rpcCalls.filter((c) => c.name !== 'auth.getUserById').length, 0);
  const [failed] = failedRows(fake);
  assert.equal(failed.summary.details.sameSheet, 'oldcode234');
});

// Its picture and its text both failed to go out: the person never saw it.
test('the same sheet as a plan begun moments ago that never went out: that plan again', async () => {
  const previous = {
    id: 'r0',
    code: 'oldcode234',
    expires_at: new Date(NOW.getTime() + 60_000).toISOString(),
    created_at: new Date(NOW.getTime() - 18_000).toISOString(),
    pieces: [PIECES[1], PIECES[0]],
    sheet: null,
    summary: { pieceCount: 3, lineCount: 2, sheetsUsed: 1, wastePercent: 80, sheet: { height: 278, width: 208 }, unplaced: 0 },
  };
  const { fake, input, cards } = setup({ previous });
  fake.state.tables.whatsapp_messages = [];
  await planAndAnswer(input);
  assert.equal(cards.length, 1);
  const lookup = fake.state.fromCalls.find((c) => c.table === 'whatsapp_messages');
  assert.ok(lookup.ops.some(([op, args]) => op === 'eq' && args[0] === 'kind' && args[1] === 'photo_result'));
  assert.ok(lookup.ops.some(([op, args]) => op === 'gte' && args[0] === 'created_at' && args[1] === previous.created_at));
});

test('the same sheet as a plan begun just over SAME_SHEET_QUIET_MS ago: that plan again', async () => {
  const previous = {
    id: 'r0',
    code: 'oldcode234',
    expires_at: new Date(NOW.getTime() + 60_000).toISOString(),
    created_at: new Date(NOW.getTime() - 3 * 60_000 - 1_000).toISOString(),
    pieces: [PIECES[1], PIECES[0]],
    sheet: null,
    summary: { pieceCount: 3, lineCount: 2, sheetsUsed: 1, wastePercent: 80, sheet: { height: 278, width: 208 }, unplaced: 0 },
  };
  const { input, cards } = setup({ previous });
  await planAndAnswer(input);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].url.endsWith('/oldcode234'), true);
});

test('a sheet that differs by one quantity is another sheet', async () => {
  const previous = {
    id: 'r0',
    code: 'oldcode234',
    expires_at: new Date(NOW.getTime() + 60_000).toISOString(),
    pieces: [PIECES[0], { ...PIECES[1], quantity: 2 }],
    summary: { pieceCount: 4, sheet: { height: 278, width: 208 } },
  };
  const { fake, input } = setup({ previous });
  await planAndAnswer(input);
  assert.ok(fake.state.rpcCalls.some((c) => c.name === 'whatsapp_charge_read'));
});

test('a list that cannot be planned: nothing charged', async () => {
  const { fake, input, sent } = setup();
  input.read = { pieces: [{ name: '', height: 0, width: 0, quantity: 1 }], sheet: null };
  assert.equal(await planAndAnswer(input), 'failed');
  assert.equal(fake.state.rpcCalls.length, 0);
  assert.equal(sent[0].failed, 'no usable line');
});

test('without an account (before migration 032): no charge, no project, no balance', async () => {
  const { fake, input, cards } = setup();
  delete input.account;
  await planAndAnswer(input);
  assert.equal(fake.state.rpcCalls.length, 0);
  assert.ok(!fake.state.fromCalls.some((c) => c.table === 'projects'));
  assert.ok(!cards[0].body.includes('💳'));
});

// The login link (spec 2026-12-19-whatsapp-connexion §1): nobody types a
// word, the button under the plan asks for it.
const recordOffers = (input) => {
  const offers = [];
  input.offerLogin = async (text, buttons) => {
    offers.push({ text, buttons });
    return true;
  };
  return offers;
};

test("an account's plan is followed by the button to open the account", async () => {
  const { fake, input, cards } = setup();
  const offers = recordOffers(input);
  input.deliverImage = async (link, caption, kind, card) => {
    cards.push(card);
    assert.equal(offers.length, 0, 'the plan first');
    return true;
  };
  assert.equal(await planAndAnswer(input), 'handled');
  // With the 📄 button of this read (spec 2026-12-20-whatsapp-pdf).
  assert.deepEqual(offers, [{ text: LOGIN_COPY.offer.ar, buttons: [loginOfferButton('ar'), pdfButton('ar', 'r1')] }]);
  assert.ok(fake.state.fromCalls.some((c) => c.table === 'projects'), 'the project is there when the account opens');
});

test('a list over BOT_PLAN_MAX_PIECES gets the 🔑 button only', async () => {
  const { BOT_PLAN_MAX_PIECES } = loadTsModule('src/lib/whatsapp/photo-summary.ts');
  const { input } = setup();
  input.read = { pieces: [{ name: '', height: 30, width: 20, quantity: BOT_PLAN_MAX_PIECES + 1 }], sheet: null };
  const offers = recordOffers(input);
  assert.equal(await planAndAnswer(input), 'handled');
  assert.deepEqual(offers, [{ text: LOGIN_COPY.offer.ar, buttons: [loginOfferButton('ar')] }]);
});

test('the same sheet again gets the button too', async () => {
  const previous = {
    id: 'r0',
    code: 'oldcode234',
    expires_at: new Date(NOW.getTime() + 60_000).toISOString(),
    pieces: [PIECES[1], PIECES[0]],
    summary: { pieceCount: 3, lineCount: 2, sheetsUsed: 1, wastePercent: 80, sheet: { height: 278, width: 208 }, unplaced: 0 },
  };
  const { input } = setup({ previous });
  input.lang = 'fr';
  const offers = recordOffers(input);
  await planAndAnswer(input);
  // The 📄 names the read whose plan is sent again.
  assert.deepEqual(offers, [{ text: LOGIN_COPY.offer.fr, buttons: [loginOfferButton('fr'), pdfButton('fr', 'r0')] }]);
});

test('no button without an account, after a refused charge, or when offerLogin is absent', async () => {
  const none = setup();
  delete none.input.account;
  const noneOffers = recordOffers(none.input);
  await planAndAnswer(none.input);
  assert.equal(noneOffers.length, 0);

  const refused = setup({ charge: { success: false, error: 'INSUFFICIENT_CREDITS', balance: 0 } });
  const refusedOffers = recordOffers(refused.input);
  await planAndAnswer(refused.input);
  assert.equal(refusedOffers.length, 0);

  const absent = setup();
  assert.equal(await planAndAnswer(absent.input), 'handled');
});

test('a button that cannot go out changes nothing', async () => {
  const { input } = setup();
  input.offerLogin = async () => {
    throw new Error('network');
  };
  const errors = test.mock.method(console, 'error', () => {});
  try {
    assert.equal(await planAndAnswer(input), 'handled');
  } finally {
    errors.mock.restore();
  }
});
