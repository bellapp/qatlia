const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');
const { createMemoryDb } = require('./helpers/memory-db');

// « 195 or 19,5? » before the plan (owner, 25/12/2026): a customer writes
// « 19:5 », every affordable model reads 195 or 198. The question never costs
// anyone their plan: no answer, it goes as it was read. The store, the plan and
// the project are the real ones, on a database in memory.

const WA = '212600000001';
const READ = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const READS = 'whatsapp_photo_reads';
const state = {};

stubModule('@/lib/whatsapp/account', {
  linkedAccount: async () => 'u1',
  accountBalance: async () => 19,
});

const {
  commaHold,
  commaDoubts,
  commaRemind,
  doubtFor,
  handleCommaAnswer,
  handleCommaVoice,
  sendUnansweredPlan,
  typedSize,
  COMMA_WAIT_MS,
  COMMA_EDIT_WAIT_MS,
} = loadTsModule('src/lib/whatsapp/comma-question.ts');
const { planAndAnswer } = loadTsModule('src/lib/whatsapp/plan-answer.ts');
const { ACCOUNT_COPY, COMMA_COPY, MENU_BUTTON_TITLE_MAX, PDF_COPY, commaButtons, commaChoices, parseCommaTap } = loadTsModule('src/lib/whatsapp/copy.ts');
const piece = (height, width, quantity = 2) => ({ name: '', height, width, quantity });
/** Sheet 21: 19,5 × 120,5 read 198 × 120,5. */
const ONE = [piece(198, 120.5), piece(73.5, 40)];
const SEVERAL = [piece(195, 30.5), piece(245, 40), piece(60, 40)];

function reset() {
  const memory = createMemoryDb({ [READS]: [], whatsapp_messages: [], projects: [], pieces: [] }, {
    unique: { whatsapp_messages: 'wamid' },
    numbered: ['whatsapp_messages'],
    rpc: async (name) => {
      state.charges.push(name);
      return { data: { success: true }, error: null };
    },
  });
  Object.assign(state, { memory, db: memory.client, charges: [], sent: [], waits: [], askWorks: true, waitStarts: true, texts: 0 });
}

/** What the routes do: send, then log the message (deliver.ts). */
async function out(entry, kind) {
  state.sent.push({ ...entry, kind });
  await state.db.from('whatsapp_messages').insert({ wa_id: WA, wamid: `wamid.${(state.texts += 1)}`, direction: 'bot', kind, body: entry.text ?? 'x' });
  return true;
}
const to = (extra = {}) => ({
  db: state.db,
  waId: WA,
  lang: 'ar',
  deliver: (text, kind) => out({ text }, kind),
  deliverImage: (link, _caption, kind, card) => out({ text: card.body, link }, kind),
  offerLogin: (text, buttons) => out({ text, buttons }, 'login_offer'),
  ...extra,
});

/** A sheet just read: its plan made, held when a size is doubtful. */
async function sheet(pieces, { readId = READ, ...extra } = {}) {
  state.memory.rows(READS).push({ id: readId, wa_id: WA, status: 'reading', created_at: new Date().toISOString(), project_id: null });
  return planAndAnswer({
    ...to(),
    readId,
    read: { pieces, sheet: null },
    now: new Date(),
    account: { userId: 'u1', created: false },
    fail: async (reason) => assert.fail(reason),
    hold: commaHold({
      db: state.db,
      waId: WA,
      lang: 'ar',
      ask: async (text, buttons) => state.askWorks && out({ text, buttons }, 'comma_question'),
      startWait: async (plan) => {
        if (state.waitStarts) state.waits.push(plan);
        return state.waitStarts;
      },
    }),
    ...extra,
  });
}
const MINUTE = 60 * 1000;
/** The person answers `after` ms from now: ten seconds, the time to look at the sheet. */
const answer = (text, extra = {}, after = 10_000) => handleCommaAnswer({ ...to(extra), text, now: new Date(Date.now() + after) });
const voice = () => handleCommaVoice(to());
const silence = (plan) => sendUnansweredPlan({ ...to(), ...plan, sleep: async (ms) => assert.equal(ms, COMMA_WAIT_MS) });
const sent = (kind) => state.sent.filter((message) => message.kind === kind);
const read = (id = READ) => state.memory.rows(READS).find((row) => row.id === id);
const button = (n, message = sent('comma_question')[0]) => message.buttons[n].id;
const ltr = (text) => `\u2066${text}\u2069`;

test('one doubtful size: its line and the two sizes, before any plan', async () => {
  reset();
  await sheet(ONE);
  assert.deepEqual(state.sent.map((m) => m.kind), ['comma_question']);
  const [question] = state.sent;
  assert.equal(question.text, `✍️ قبل ما نصيفط ليك المخطط، شوف هاد السطر فالورقة ديالك:\n${ltr('198 × 120,5')}\nواش ${ltr('198')} ولا ${ltr('19,8')}؟`);
  assert.deepEqual(question.buttons.map((b) => b.title), ['198', '19,8', '✏️ قياس آخر']);
  // The plan is made, charged once and saved already: only its send waits.
  assert.equal(read().status, 'ok');
  assert.deepEqual(state.charges, ['whatsapp_charge_read']);
  assert.equal(state.memory.rows('projects').length, 1);
  assert.deepEqual(state.waits, [{ readId: READ, code: read().code }]);
});

test('no doubtful size: the plan at once, nothing asked', async () => {
  reset();
  await sheet([piece(180, 60.5), piece(60, 40)]);
  assert.deepEqual(state.sent.map((m) => m.kind), ['photo_result', 'login_offer']);
});

test('typed measures are never asked about', async () => {
  reset();
  state.db.rpc = async () => ({ data: { success: true, charged: 1, list_id: null, lists_left: 4, balance: 19 }, error: null });
  await sheet(ONE, { typed: true });
  assert.equal(sent('comma_question').length, 0);
  assert.equal(sent('photo_result').length, 1);
});

// The sheet that started it: 19,5 read 198, so neither button is right.
test('« ✏️ », then « 19:5 »: the plan with 19,5, its project too, for nothing more', async () => {
  reset();
  await sheet(ONE);
  const before = read().code;
  assert.equal(await answer(button(2)), 'handled');
  assert.equal(state.sent.at(-1).text, COMMA_COPY.edit.ar);
  assert.equal(sent('photo_result').length, 0);

  assert.equal(await answer('19:5'), 'handled');
  assert.deepEqual(read().pieces.map((p) => [p.height, p.width]), [[19.5, 120.5], [73.5, 40]]);
  assert.notEqual(read().code, before);
  const [plan] = sent('photo_result');
  assert.ok(plan.text.startsWith(COMMA_COPY.fixed('ar', 198, 19.5)), plan.text);
  assert.ok(plan.text.endsWith(ACCOUNT_COPY.balance('ar', 19)));
  assert.ok(plan.link.includes(read().code));
  assert.equal(sent('login_offer').length, 1);
  assert.equal(state.charges.length, 1);
  const [project] = state.memory.rows('projects');
  assert.equal(project.options_json.pieces[0].height, 19.5);
  assert.equal(project.options_json.whatsappCode, read().code);
  assert.deepEqual(state.memory.rows('pieces').map((p) => p.height), [19.5, 73.5]);
});

test('a size typed right under the question answers it, without a tap', async () => {
  for (const text of ['19,5', '19.5 سم', '١٩٫٥', 'هي 19,5']) {
    reset();
    await sheet(ONE);
    assert.equal(await answer(text), 'handled', text);
    assert.equal(read().pieces[0].height, 19.5, text);
  }
});

test('the tap on 19,8 corrects, the tap on 198 keeps, a typed yes keeps', async () => {
  reset();
  await sheet(ONE);
  await answer(button(1));
  assert.equal(read().pieces[0].height, 19.8);

  for (const keep of [(n) => button(n), () => 'نعم', () => '198']) {
    reset();
    await sheet(ONE);
    const { code } = read();
    assert.equal(await answer(keep(0)), 'handled');
    assert.equal(read().code, code);
    assert.equal(sent('photo_result').length, 1);
    assert.ok(sent('photo_result')[0].text.startsWith('✅'));
  }
});

test('several doubtful sizes: one question for all, a typed size corrects the one it is about', async () => {
  reset();
  await sheet(SEVERAL);
  assert.equal(sent('comma_question').length, 1);
  const [question] = state.sent;
  assert.ok(question.text.includes(`${ltr('195 × 30,5')}\n${ltr('245 × 40')}`), question.text);
  assert.deepEqual(question.buttons.map((b) => b.title), ['✅ صحيحين', '✏️ كاينة غالطة']);
  await answer(button(1));
  await answer('24,5');
  assert.deepEqual(read().pieces.map((p) => p.height), [195, 24.5, 60]);
  assert.equal(sent('photo_result').length, 1);
});

test('no answer: the plan as it was read, naming the size; then the right size still corrects it', async () => {
  reset();
  await sheet(ONE);
  assert.equal(await silence(state.waits[0]), 'sent');
  const [plan] = sent('photo_result');
  assert.ok(plan.text.startsWith(COMMA_COPY.unanswered('ar', [198])), plan.text);
  assert.equal(sent('login_offer').length, 1);

  // The plan and its buttons came since: a size alone, close to the doubtful one.
  assert.equal(await answer('19,5'), 'handled');
  assert.equal(read().pieces[0].height, 19.5);
  assert.equal(sent('photo_result').length, 2);
});

test('a late tap on the question corrects too, or says the plan is above', async () => {
  reset();
  await sheet(ONE);
  await silence(state.waits[0]);
  await answer(button(0));
  assert.equal(state.sent.at(-1).text, COMMA_COPY.above.ar);
  await answer(button(1));
  assert.equal(read().pieces[0].height, 19.8);
  // The same tap again: corrected already.
  await answer(button(1));
  assert.equal(state.sent.at(-1).text, COMMA_COPY.above.ar);
  assert.equal(sent('photo_result').length, 2);
});

test('answered: the end of the wait sends nothing', async () => {
  for (const n of [0, 1]) {
    reset();
    await sheet(ONE);
    await answer(button(n));
    assert.equal(await silence(state.waits[0]), 'silent');
    assert.equal(sent('photo_result').length, 1);
  }
});

test('a double tap, or a tap as the wait ends: one plan', async () => {
  reset();
  await sheet(ONE);
  await Promise.all([answer(button(0)), answer(button(0)), silence(state.waits[0])]);
  assert.equal(sent('photo_result').length, 1);
  assert.equal(state.charges.length, 1);
});

test('a double tap on the corrected size: one plan, and its link still opens', async () => {
  reset();
  await sheet(ONE);
  await Promise.all([answer(button(1)), answer(button(1)), silence(state.waits[0])]);
  assert.equal(sent('photo_result').length, 1);
  assert.ok(sent('photo_result')[0].link.includes(read().code));
});

test('a no, or a number inside other words: the right size is asked, never guessed', async () => {
  for (const text of ['ماشي 198', '198 غالطة', 'pas 198', 'لا', 'non', 'هاد القياس غالط', '73,5', '8']) {
    reset();
    await sheet(ONE);
    assert.equal(await answer(text), 'handled', text);
    assert.equal(state.sent.at(-1).text, COMMA_COPY.edit.ar, text);
    assert.equal(read().pieces[0].height, 198, text);
    assert.equal(sent('photo_result').length, 0, text);
    // Then whatever is written is that size.
    await answer('59,5');
    assert.equal(read().pieces[0].height, 59.5, text);
  }
});

test('« 19 ونص » is 19,5', async () => {
  for (const text of ['19 ونص', '19 و نص', '19 et demi']) {
    reset();
    await sheet(ONE);
    await answer(text);
    assert.equal(read().pieces[0].height, 19.5, text);
  }
});

test('the same photo sent again during the wait: no plan with the size still in doubt', async () => {
  reset();
  await sheet(ONE);
  await sheet(ONE, { readId: OTHER });
  assert.deepEqual(state.sent.map((m) => m.kind), ['comma_question']);
  assert.equal(state.charges.length, 1);
  await silence(state.waits[0]);
  assert.equal(sent('photo_result').length, 1);
});

test('the database fails at the end of the wait: the plan still goes', async () => {
  for (const table of [READS, 'whatsapp_messages']) {
    reset();
    await sheet(ONE);
    const from = state.db.from;
    // The messages are looked up twice there: was « ✏️ » tapped, then the claim.
    let failures = table === 'whatsapp_messages' ? 2 : 1;
    state.db.from = (name) => {
      if (name === table && failures > 0) {
        failures -= 1;
        throw new Error('down');
      }
      return from(name);
    };
    const errors = test.mock.method(console, 'error', () => {});
    try {
      assert.equal(await sendUnansweredPlan({ ...to(), ...state.waits[0], sleep: async () => {} }), 'sent', table);
    } finally {
      errors.mock.restore();
      state.db.from = from;
    }
    assert.equal(sent('photo_result').length, 1, table);
  }
});

test('the plan made again on a panel typed meanwhile went out: the end of the wait sends nothing', async () => {
  reset();
  await sheet(ONE);
  read().code = 'newpanel23';
  assert.equal(await silence(state.waits[0]), 'silent');
  assert.equal(state.sent.length, 1);
});

test('the question cannot go out, or nothing would end the wait: the plan at once', async () => {
  for (const off of ['askWorks', 'waitStarts']) {
    reset();
    state[off] = false;
    await sheet(ONE);
    assert.equal(sent('photo_result').length, 1, off);
    assert.equal(sent('login_offer').length, 1, off);
  }
});

test('two sheets of an album: each tap reaches its own sheet', async () => {
  reset();
  await sheet(ONE);
  await sheet([piece(195, 40.5)], { readId: OTHER });
  const [first, second] = sent('comma_question');
  await answer(button(1, first));
  assert.equal(read().pieces[0].height, 19.8);
  assert.equal(read(OTHER).pieces[0].height, 195);
  await answer(button(1, second));
  assert.equal(read(OTHER).pieces[0].height, 19.5);
  assert.equal(sent('photo_result').length, 2);
});

test("a new account's free credits are said with its plan, whenever it goes", async () => {
  reset();
  await sheet(ONE, { account: { userId: 'u1', created: true } });
  await answer(button(1));
  assert.ok(sent('photo_result')[0].text.includes(ACCOUNT_COPY.created.ar));
});

// Failed reads shut the number for the day (photo-store.ts).
test('sheets waiting for an answer are no failed reads', async () => {
  reset();
  for (let n = 1; n <= 4; n += 1) await sheet(ONE.map((p) => ({ ...p, quantity: n })), { readId: `${n}${READ.slice(1)}` });
  assert.deepEqual(state.memory.rows(READS).map((row) => row.status), ['ok', 'ok', 'ok', 'ok']);
});

test('an ordinary message is not taken, and costs no lookup', async () => {
  reset();
  await sheet(ONE);
  const from = state.db.from;
  state.db.from = () => assert.fail('no lookup');
  for (const text of ['سلام', '1', '2', '60x40x2', '280*207', 'pdf', 'login', '', null, '19 و 25', 'comma:nope:ok']) {
    assert.equal(await answer(text), 'none', String(text));
  }
  state.db.from = from;
});

test('a number typed later about something else is not taken', async () => {
  reset();
  await sheet(ONE);
  await silence(state.waits[0]);
  for (const text of ['100', '7', '18', '20', '73,5', 'بغيت 19 لوحة', 'لا', 'نعم']) assert.equal(await answer(text), 'none', text);
  assert.equal(read().pieces[0].height, 198);
});

test('a size far from every doubtful one is not guessed: asked again', async () => {
  reset();
  await sheet(SEVERAL);
  assert.equal(await answer('5'), 'handled');
  assert.equal(state.sent.at(-1).text, COMMA_COPY.edit.ar);
  assert.equal(sent('photo_result').length, 0);
});

// Jamal CHERKAOUI, 25/12/2026 21:50: « ok » to « I am reading your sheet », in
// the second the question went out, was taken as « 231 is right »: the plan
// left 11 s later, unchecked.
test('a yes written as the question goes out is not its answer: nothing sent, the plan still waits', async () => {
  for (const text of ['ok', 'واخا']) {
    reset();
    await sheet(ONE);
    assert.equal(await answer(text, {}, 1000), 'handled', text);
    assert.deepEqual(state.sent.map((m) => m.kind), ['comma_question'], text);
    // The tap, even at once, is an answer; without one the plan goes after the wait.
    assert.equal(await silence(state.waits[0]), 'sent', text);
  }
  reset();
  await sheet(ONE);
  assert.equal(await answer(button(0), {}, 1000), 'handled');
  assert.equal(sent('photo_result').length, 1);
});

// His « 231 », typed after the plan, went to the assistant (« مسجلة 231 »).
test('one of the two sizes asked about, typed after the plan went: it answers, whatever was said since', async () => {
  reset();
  await sheet(ONE);
  await silence(state.waits[0]);
  assert.equal(await answer('198'), 'handled');
  assert.equal(state.sent.at(-1).text, COMMA_COPY.above.ar);
  assert.equal(sent('photo_result').length, 1);

  // Something else answered in between: the other size still corrects.
  await out({ text: 'جواب' }, 'assistant');
  assert.equal(await answer('19,8'), 'handled');
  assert.equal(read().pieces[0].height, 19.8);
  assert.equal(sent('photo_result').length, 2);
});

test('the question still waiting, something else answered meanwhile: the size typed is its answer', async () => {
  for (const [text, height] of [['198', 198], ['19,5', 19.5]]) {
    reset();
    await sheet(ONE);
    await out({ text: 'جواب' }, 'assistant');
    assert.equal(await answer(text), 'handled', text);
    assert.equal(read().pieces[0].height, height, text);
    assert.equal(sent('photo_result').length, 1, text);
    assert.equal(await silence(state.waits[0]), 'silent', text);
  }
});

test('ten minutes later a whole number is about something else', async () => {
  reset();
  await sheet(ONE);
  await silence(state.waits[0]);
  await out({ text: 'جواب' }, 'assistant');
  for (const text of ['198', '19,8']) assert.equal(await answer(text, {}, 11 * MINUTE), 'none', text);
  assert.equal(read().pieces[0].height, 198);
});

// Ouahibi Jalal, 26/12/2026 10:38: « all right », then « one is wrong » 7 s
// later. « Write the right size » went out, then the plan of the first tap:
// under it only a size with a comma was taken.
test('« ✏️ » as the plan goes out: the size written under the plan corrects it, whole or not', async () => {
  for (const [text, height] of [['159', 159], ['19,5', 19.5]]) {
    reset();
    await sheet(SEVERAL);
    await answer(button(0));
    await answer(button(1));
    assert.equal(state.sent.at(-1).text, COMMA_COPY.edit.ar);
    // The plan of the first tap lands after « write the right size ».
    await out({ text: 'المخطط' }, 'photo_result');
    await out({ text: 'الحساب' }, 'login_offer');
    const plans = sent('photo_result').length;

    assert.equal(await answer(text), 'handled', text);
    assert.deepEqual(read().pieces.map((p) => p.height), [height, 245, 60], text);
    assert.equal(sent('photo_result').length, plans + 1, text);
    assert.ok(sent('photo_result').at(-1).text.startsWith(COMMA_COPY.fixed('ar', 195, height)), text);
    assert.equal(state.charges.length, 1, text);
  }
});

test('« write the right size » asked long ago: a whole number is no longer that size', async () => {
  reset();
  await sheet(SEVERAL);
  await answer(button(0));
  await answer(button(1));
  await out({ text: 'المخطط' }, 'photo_result');
  assert.equal(await answer('159', {}, 11 * MINUTE), 'none');
  assert.equal(read().pieces[0].height, 195);
});

test('« ✏️ » during the wait: the plan waits longer for the size, then goes as it was read', async () => {
  reset();
  await sheet(ONE);
  await answer(button(2));
  const sleeps = [];
  const wait = (plan) => sendUnansweredPlan({ ...to(), ...plan, sleep: async (ms) => void sleeps.push(ms) });
  assert.equal(await wait(state.waits[0]), 'sent');
  assert.deepEqual(sleeps, [COMMA_WAIT_MS, COMMA_EDIT_WAIT_MS]);
  assert.ok(sent('photo_result')[0].text.startsWith(COMMA_COPY.unanswered('ar', [198])));
  // The two waits fit in the request that holds them (photo-retry: 300 s), with time to send.
  assert.ok(COMMA_WAIT_MS + COMMA_EDIT_WAIT_MS <= 240 * 1000);

  // The size written during the longer wait: its plan, and nothing at the end.
  reset();
  await sheet(ONE);
  await answer(button(2));
  await answer('19,5');
  assert.equal(await wait(state.waits[0]), 'silent');
  assert.equal(sent('photo_result').length, 1);
});

// champions soualem de boxe, 26/12/2026 10:25: a voice note in answer to
// « write the right size » went to the assistant, which spoke of the panels.
test('a voice note in answer to « write the right size »: asked again, in writing, once', async () => {
  reset();
  await sheet(SEVERAL);
  await answer(button(0));
  await answer(button(1));
  assert.equal(await voice(), 'handled');
  assert.equal(state.sent.at(-1).text, COMMA_COPY.editVoice.ar);
  assert.equal(state.sent.at(-1).kind, 'comma_edit_voice');
  // A second voice note is heard as any other.
  assert.equal(await voice(), 'none');
  // The size written then is that size.
  assert.equal(await answer('24,5'), 'handled');
  assert.deepEqual(read().pieces.map((p) => p.height), [195, 24.5, 60]);
});

test('a voice note under anything else is heard as usual', async () => {
  reset();
  await sheet(ONE);
  assert.equal(await voice(), 'none');
  await silence(state.waits[0]);
  assert.equal(await voice(), 'none');
  assert.equal(sent('comma_edit_voice').length, 0);
});

test('the plan expired: a tap is told where to find it', async () => {
  reset();
  await sheet(ONE);
  const tap = button(1);
  read().expires_at = new Date(Date.now() - 1000).toISOString();
  assert.equal(await answer(tap), 'handled');
  assert.equal(state.sent.at(-1).text, PDF_COPY.gone.ar);
});

test('another number cannot answer for this one', async () => {
  reset();
  await sheet(ONE);
  const tap = button(1);
  await answer(tap, { waId: '212600000009' });
  assert.equal(read().pieces[0].height, 198);
});

// 29/12/2026: of 8 questions, the 3 answered « ✅ » worked; the 5 answered in
// writing, by voice or with « ✏️ » waited to the end.
/** Rachid's sheet: « 174 or 17,4? ». */
const RACHID = [piece(174, 40), piece(60.5, 40)];
/** Hermano Madira's: five sizes asked about at once. */
const FIVE = [piece(274, 46), piece(195, 46), piece(212, 36), piece(119, 40), piece(209, 68), piece(60.5, 30)];
/** What the routes give to send buttons, or a list. */
const choice = { askChoice: (text, buttons, kind) => out({ text, buttons }, kind) };
const remind = () => commaRemind({ db: state.db, waId: WA, lang: 'ar', ...choice });
/** The same photo again, arrived `after` ms from now. */
const again = (pieces, after, readId = OTHER) => {
  const photoAt = new Date(Date.now() + after);
  return sheet(pieces, { readId, remind: (plan) => remind()(plan, photoAt) });
};
const spoken = (text, after = 10_000) => answer(text, { ...choice, spoken: true }, after);

test('the whole line written back answers the question: no list of one piece', async () => {
  for (const [text, height] of [
    ['174*40', 174],
    ['را قلت ليك 174*40', 174],
    ['174 × 40', 174],
    ['40x174', 174],
    ['174 على 40', 174],
    ['17,4*40', 17.4],
    ['١٧٫٤×٤٠', 17.4],
  ]) {
    reset();
    await sheet(RACHID);
    assert.equal(await answer(text), 'handled', text);
    assert.deepEqual(read().pieces.map((p) => p.height), [height, 60.5], text);
    assert.equal(sent('photo_result').length, 1, text);
    assert.equal(state.memory.rows(READS).length, 1, text);
    assert.equal(state.charges.length, 1, text);
    assert.equal(await silence(state.waits[0]), 'silent', text);
  }
});

test('the line written after the plan went, or after something else was said, is still its answer', async () => {
  reset();
  await sheet(RACHID);
  await silence(state.waits[0]);
  assert.equal(await answer('174*40'), 'handled');
  assert.equal(state.sent.at(-1).text, COMMA_COPY.above.ar);
  await out({ text: 'جواب' }, 'assistant');
  assert.equal(await answer('17,4*40'), 'handled');
  assert.equal(read().pieces[0].height, 17.4);
  // Later it is a list like any other.
  assert.equal(await answer('174*40', {}, 11 * MINUTE), 'none');
});

test('two sizes that are not the line asked about go on as before: a panel, a piece', async () => {
  for (const text of ['عبار ورقا 278*208', '280x122', '100*40', '174*55', '60.5*40', '174*40*2', '174*40\n60*30']) {
    reset();
    await sheet(RACHID);
    assert.equal(await answer(text), 'none', text);
    assert.equal(read().pieces[0].height, 174, text);
  }
});

test('« not 174*40 »: the right size is asked', async () => {
  reset();
  await sheet(RACHID);
  assert.equal(await answer('ماشي 174*40'), 'handled');
  assert.equal(state.sent.at(-1).text, COMMA_COPY.edit.ar);
  assert.equal(sent('photo_result').length, 0);
});

test('a line with its two sizes in doubt: both are taken from what is written', async () => {
  reset();
  await sheet([piece(195, 245), piece(60.5, 40)]);
  assert.equal(await answer('19,5*24,5'), 'handled');
  assert.deepEqual([read().pieces[0].height, read().pieces[0].width], [19.5, 24.5]);
  assert.equal(sent('photo_result').length, 1);
});

// Rachid, 09:05: two photos, the assistant answered his voice note, then « اه صحاح ».
test('« they are right », written after the bot said something else: the plan at once', async () => {
  for (const text of ['اه صحاح', 'صحيحين خويا', 'راهم صحاح', 'oui c’est juste']) {
    reset();
    await sheet(SEVERAL);
    await out({ text: 'جواب' }, 'assistant');
    assert.equal(await answer(text), 'handled', text);
    assert.equal(sent('photo_result').length, 1, text);
    assert.ok(sent('photo_result')[0].text.startsWith('✅'), text);
    assert.equal(await silence(state.waits[0]), 'silent', text);
  }
});

test('« they are right » right under the question, in more words than one', async () => {
  for (const text of ['اه صحاح', 's7i7 khoya', 'كلشي صحيح', 'نعم خويا', 'أه راه مضبوطين', 'oui tout est juste', '✅ صحيحين']) {
    reset();
    await sheet(SEVERAL);
    assert.equal(await answer(text), 'handled', text);
    assert.equal(sent('photo_result').length, 1, text);
  }
});

test('a yes to something else, or words that do not say they are right, are left alone', async () => {
  // Only « right » says the sizes are right once the bot spoke of something else.
  for (const text of ['واخا', 'نعم', 'واش صحيح؟', 'صحيح ولكن بغيت لوحة خرى', 'غير صحيح شوية']) {
    reset();
    await sheet(SEVERAL);
    await out({ text: 'واش بغيتي المستشار؟' }, 'assistant');
    assert.equal(await answer(text), 'none', text);
    assert.equal(sent('photo_result').length, 0, text);
  }
});

test('the plan already out (a panel typed meanwhile, or the wait over): « right » sends no second one', async () => {
  reset();
  await sheet(SEVERAL);
  await out({ text: 'المخطط' }, 'photo_result');
  assert.equal(await answer('صحيحين'), 'none');
  assert.equal(sent('photo_result').length, 1);

  reset();
  await sheet(SEVERAL);
  await silence(state.waits[0]);
  assert.equal(await answer('صحيحين'), 'none');
  assert.equal(sent('photo_result').length, 1);
});

test('said by voice: a yes sends the plan, a size is never taken from it', async () => {
  for (const text of ['اه راه صحيحين خويا', 'السلام عليكم، نعم صحاح', '195']) {
    reset();
    await sheet(SEVERAL);
    assert.equal(await spoken(text), 'handled', text);
    assert.equal(sent('photo_result').length, 1, text);
  }
  for (const text of ['19,5', 'لا غالطة', '19.5 على 30.5']) {
    reset();
    await sheet(SEVERAL);
    assert.equal(await spoken(text), 'handled', text);
    assert.equal(state.sent.at(-1).text, COMMA_COPY.editVoice.ar, text);
    assert.equal(state.sent.at(-1).kind, 'comma_edit_voice', text);
    assert.deepEqual(read().pieces.map((p) => p.height), [195, 245, 60], text);
    // The plan waits for the size, which is then written.
    assert.equal(await answer('19,5'), 'handled', text);
    assert.equal(read().pieces[0].height, 19.5, text);
  }
});

test('a voice note about something else goes to the assistant', async () => {
  for (const text of ['بغيت تجمع ليا هاد الجوج ديال الوراق', 'بغيت 3 لوحات', 'شحال من لوحة خاصني؟', '']) {
    reset();
    await sheet(SEVERAL);
    assert.equal(await spoken(text), 'none', text);
    assert.equal(sent('photo_result').length, 0, text);
  }
});

// Hermano Madira, 11:33: « one is wrong », of five; « write the right size » did not say which.
test('« one is wrong », of several: which one, then its right size, whatever it is', async () => {
  reset();
  await sheet(FIVE);
  await answer(button(1), choice);
  const which = state.sent.at(-1);
  assert.equal(which.text, COMMA_COPY.which.ar);
  assert.equal(which.kind, 'comma_edit');
  assert.deepEqual(which.buttons.map((b) => b.title), ['274 × 46', '195 × 46', '212 × 36', '119 × 40', '209 × 68'].map(ltr));

  await answer(which.buttons[4].id, choice, 20_000);
  const one = state.sent.at(-1);
  assert.equal(one.text, COMMA_COPY.editOne('ar', FIVE[4], 209));
  assert.deepEqual(one.buttons.map((b) => b.title), ['20,9']);
  assert.equal(sent('photo_result').length, 0);

  // Far from 209, close to another line: it is still that line's.
  assert.equal(await answer('27', choice, 30_000), 'handled');
  assert.deepEqual(read().pieces.map((p) => p.height), [274, 195, 212, 119, 27, 60.5]);
  assert.ok(sent('photo_result')[0].text.startsWith(COMMA_COPY.fixed('ar', 209, 27)));

  // One more, written after that plan: about the line it is close to, not the one just corrected.
  assert.equal(await answer('21,2', choice, 40_000), 'handled');
  assert.deepEqual(read().pieces.map((p) => p.height), [274, 195, 21.2, 119, 27, 60.5]);
  assert.equal(state.charges.length, 1);
});

test('the wrong one chosen, then the size offered tapped', async () => {
  reset();
  await sheet(SEVERAL);
  await answer(button(1), choice);
  // Each answer comes seconds after the one before: the notes are dated by it.
  await answer(state.sent.at(-1).buttons[1].id, choice, 20_000);
  await answer(state.sent.at(-1).buttons[0].id, choice, 30_000);
  assert.deepEqual(read().pieces.map((p) => p.height), [195, 24.5, 60]);
  assert.equal(sent('photo_result').length, 1);
  // Then a size written alone is about the other one.
  await answer('19,5', choice, 40_000);
  assert.deepEqual(read().pieces.map((p) => p.height), [19.5, 24.5, 60]);
});

// Asked which one is wrong, many write it instead of opening the list: that names it, it does not say it is right.
test('« one is wrong », then the wrong size written as it was read: its right size is asked, no plan', async () => {
  for (const text of ['209', '209*68', '209 غالطة', 'ماشي 209*68']) {
    for (const between of [false, true]) {
      reset();
      await sheet(FIVE);
      await answer(button(1), choice);
      // Something else answered meanwhile (a voice note, a photo): the same.
      if (between && /^209(\*68)?$/.test(text)) await out({ text: 'جواب' }, 'assistant');
      assert.equal(await answer(text, choice, 20_000), 'handled', text);
      assert.equal(state.sent.at(-1).text, COMMA_COPY.editOne('ar', FIVE[4], 209), text);
      assert.equal(sent('photo_result').length, 0, text);
      assert.equal(await answer('20,9', choice, 30_000), 'handled', text);
      assert.deepEqual(read().pieces.map((p) => p.height), [274, 195, 212, 119, 20.9, 60.5], text);
      assert.equal(sent('photo_result').length, 1, text);
    }
  }
});

test('the one chosen written again as it was read: it was right, the plan goes', async () => {
  reset();
  await sheet(FIVE);
  await answer(button(1), choice);
  await answer('209', choice, 20_000);
  assert.equal(await answer('209', choice, 30_000), 'handled');
  assert.equal(read().pieces[4].height, 209);
  assert.equal(sent('photo_result').length, 1);
});

test('« 212 is wrong », written right under the question: that one', async () => {
  reset();
  await sheet(FIVE);
  await answer('212 غالطة', choice);
  assert.equal(state.sent.at(-1).text, COMMA_COPY.editOne('ar', FIVE[2], 212));
});

test('the same photo again and the list refused: the question goes, never silence', async () => {
  reset();
  await sheet(FIVE);
  await answer(button(1), choice);
  const refused = commaRemind({ db: state.db, waId: WA, lang: 'ar', askChoice: async (text, buttons, kind) => buttons.length <= 3 && out({ text, buttons }, kind) });
  const photoAt = new Date(Date.now() + 60_000);
  await sheet(FIVE, { readId: OTHER, remind: (plan) => refused(plan, photoAt) });
  assert.ok(state.sent.at(-1).text.startsWith(COMMA_COPY.sameSheet.ar));
  assert.deepEqual(state.sent.at(-1).buttons, sent('comma_question')[0].buttons);
});

test('the choice cannot be sent: « write the right size », as before', async () => {
  reset();
  await sheet(FIVE);
  await answer(button(1), { askChoice: async () => false });
  assert.equal(state.sent.at(-1).text, COMMA_COPY.edit.ar);
  assert.equal(await answer('20,9'), 'handled');
  assert.equal(read().pieces[4].height, 20.9);
});

test('the same photo twice before the question could be read: one question', async () => {
  reset();
  await sheet(FIVE);
  await again(FIVE, -8_000);
  assert.deepEqual(state.sent.map((m) => m.kind), ['comma_question']);
});

test('the same photo again under the question: said, and asked again; one plan in the end', async () => {
  reset();
  await sheet(FIVE);
  await again(FIVE, 20_000);
  const asked = state.sent.at(-1);
  assert.equal(state.sent.length, 2);
  assert.equal(asked.kind, 'comma_question');
  assert.ok(asked.text.startsWith(COMMA_COPY.sameSheet.ar), asked.text);
  assert.deepEqual(asked.buttons, state.sent[0].buttons);
  assert.equal(state.charges.length, 1);
  assert.equal(state.waits.length, 1);
  await answer(asked.buttons[0].id);
  assert.equal(await silence(state.waits[0]), 'silent');
  assert.equal(sent('photo_result').length, 1);
});

test('« one is wrong », then the photo again (« this one »): which one is asked, and the plan still waits longer', async () => {
  reset();
  await sheet(FIVE);
  await answer(button(1), choice);
  await again(FIVE, 60_000);
  const asked = state.sent.at(-1);
  assert.equal(asked.kind, 'comma_edit');
  assert.equal(asked.text, `${COMMA_COPY.sameSheet.ar}\n\n${COMMA_COPY.which.ar}`);
  assert.equal(asked.buttons.length, 5);
  const sleeps = [];
  assert.equal(await sendUnansweredPlan({ ...to(), ...state.waits[0], sleep: async (ms) => void sleeps.push(ms) }), 'sent');
  assert.deepEqual(sleeps, [COMMA_WAIT_MS, COMMA_EDIT_WAIT_MS]);
});

test('the same photo again once the plan went out: nothing more, as before', async () => {
  reset();
  await sheet(FIVE);
  await silence(state.waits[0]);
  const before = state.sent.length;
  await again(FIVE, 20_000);
  assert.equal(state.sent.length, before);
});

test('the choices fit what WhatsApp takes: 10 rows, short titles, no two alike', () => {
  const many = Array.from({ length: 14 }, (_, n) => piece(1195 + 10 * n, 1200.5));
  for (const pieces of [many, [piece(195, 245), piece(60.5, 40)], [piece(1195, 1245), piece(60.5, 40)]]) {
    const buttons = commaChoices('ar', READ, pieces, commaDoubts(pieces));
    assert.ok(buttons.length >= 2 && buttons.length <= 10);
    assert.equal(new Set(buttons.map((b) => b.title)).size, buttons.length);
    for (const { id, title } of buttons) {
      assert.ok(title.length <= MENU_BUTTON_TITLE_MAX, title);
      assert.equal(parseCommaTap(id)?.readId, READ, id);
    }
  }
  assert.deepEqual(parseCommaTap(`comma:${READ}:line:4h`).answer, { line: 4, field: 'height', to: null });
  assert.deepEqual(parseCommaTap(`comma:${READ}:line:0w>20.9`).answer, { line: 0, field: 'width', to: 20.9 });
});

test('typedSize, doubtFor and the button ids', () => {
  for (const text of ['19:5', '19.5 cm', 'راه 19,5', "c'est 19,5", 'C’est 19,5.']) assert.equal(typedSize(text), 19.5, text);
  for (const text of ['non', 'ماشي 198', '198 غالطة']) assert.equal(typedSize(text), 'unclear', text);
  for (const text of ['3', '60x40', '19,5 و 20', 'شحال الثمن ديال هاد 100 ورقة', '9999']) assert.equal(typedSize(text), null, text);
  const doubts = commaDoubts(SEVERAL);
  assert.deepEqual(doubts.map((d) => [d.line, d.field, d.value]), [[0, 'height', 195], [1, 'height', 245]]);
  assert.equal(doubtFor(doubts, 19.5, 0.1).value, 195);
  assert.equal(doubtFor(doubts, 246, 0.1).value, 245);
  assert.equal(doubtFor(doubts, 60, 0.1), null);
  for (const lang of ['fr', 'ar']) {
    for (const values of [[198], [1195], [195, 245]]) {
      for (const { id, title } of commaButtons(lang, READ, values)) {
        assert.ok(title.length <= MENU_BUTTON_TITLE_MAX, title);
        assert.equal(parseCommaTap(id)?.readId, READ, id);
      }
    }
  }
  assert.deepEqual(parseCommaTap(`comma:${READ}:198>19.8`).answer, { from: 198, to: 19.8 });
});

test('the texts: simple words, no cost, in both languages', () => {
  const texts = ['fr', 'ar'].flatMap((lang) => [
    COMMA_COPY.question(lang, [ONE[0]], [198]),
    COMMA_COPY.question(lang, SEVERAL.slice(0, 2), [195, 245]),
    COMMA_COPY.edit[lang],
    COMMA_COPY.editVoice[lang],
    COMMA_COPY.which[lang],
    COMMA_COPY.editOne(lang, ONE[0], 198),
    COMMA_COPY.sameSheet[lang],
    COMMA_COPY.listButton[lang],
    COMMA_COPY.fixed(lang, 198, 19.5),
    COMMA_COPY.unanswered(lang, [198]),
    COMMA_COPY.above[lang],
  ]);
  for (const text of texts) assert.doesNotMatch(text, /رصيد|كريدي|crédit|virgule|فاصلة|فيشة|https?:|دابا/, text);
});
