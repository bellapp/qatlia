const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// 11/12/2026: the piece list proposed from a drawing (photo.ts) is answered
// « ✅ صحيح » (the plan, the number's one free read) or « ✏️ بدّل » (type it corrected).

const state = {};
function reset() {
  Object.assign(state, {
    proposal: null,
    latest: null,
    reservation: { status: 'reserved', id: 'r9' },
    reserveCalls: [],
    planCalls: [],
    planResult: 'handled',
    failed: [],
    panel: null,
    panelCalls: [],
    delivered: [],
    lastBotKind: 'drawing_proposal',
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  latestDrawingProposal: async () => state.proposal,
  latestPhotoRead: async () => state.latest,
  reservePhotoRead: async (db, waId, now, cap, options) => {
    state.reserveCalls.push({ waId, cap, options });
    return state.reservation;
  },
  failPhotoRead: async (db, id) => {
    state.failed.push(id);
  },
});
stubModule('@/lib/whatsapp/store', {
  lastBotKind: async () => state.lastBotKind,
});
stubModule('@/lib/whatsapp/plan-answer', {
  planAndAnswer: async (input) => {
    state.planCalls.push(input);
    if (state.planResult === 'fail') return input.fail('no plan');
    return 'handled';
  },
});
stubModule('@/lib/whatsapp/photo', {
  typedPanel: async (db, waId, at) => {
    state.panelCalls.push(at);
    return state.panel;
  },
});

const { drawingReply, handleDrawingAnswer } = loadTsModule('src/lib/whatsapp/drawing-answer.ts');
const { PHOTO_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');

const WA = '212600000001';
const NOW = new Date('2026-12-11T12:00:00Z');
const AT = new Date('2026-12-11T11:50:00Z');
const PIECES = [{ name: 'الجناب', height: 80, width: 56, quantity: 2 }];

const answer = (reply, lang = 'ar') =>
  handleDrawingAnswer({
    db: {},
    config: { photoDailyCap: 300 },
    waId: WA,
    reply,
    lang,
    now: NOW,
    deliver: async (text, kind) => {
      state.delivered.push({ text, kind });
      return true;
    },
  });

test('drawingReply: the buttons, or a message that is only a yes or a « change »', () => {
  assert.equal(drawingReply('list_ok'), 'ok');
  // Typed, a yes only counts right under the list (final review 11/12/2026: « واخا » to the assistant).
  for (const text of ['صحيح', 'واخا 👍', 'نعم', 'إيه', 'ايوا', 'تمام', 'Oui', 'ok', "C'est bon !", 'مزيان']) {
    assert.equal(drawingReply(text), 'yes', text);
  }
  for (const text of ['list_edit', 'بدّل', 'بدل', 'Corriger']) assert.equal(drawingReply(text), 'edit', text);
  for (const text of ['صحيح بغيت نزيد رف', '2', '', null, 'Bonjour']) assert.equal(drawingReply(text), null, String(text));
});

test('ok with a proposal : the plan of the proposed pieces, as a typed read, without a model call', async () => {
  reset();
  state.proposal = { pieces: PIECES, at: AT };
  assert.equal(await answer('ok'), 'handled');
  assert.deepEqual(state.reserveCalls, [{ waId: WA, cap: 300, options: { typed: true } }]);
  assert.equal(state.planCalls.length, 1);
  const call = state.planCalls[0];
  assert.equal(call.readId, 'r9');
  assert.deepEqual(call.read, { pieces: PIECES, sheet: null });
  assert.equal(call.typed, true);
  assert.equal(call.lang, 'ar');
});

// The Saudi prospect, 11/12/2026: « 280 في 133 » said before his sheet.
test('ok : a panel typed around the drawing is the plan panel', async () => {
  reset();
  state.proposal = { pieces: PIECES, at: AT };
  state.panel = { height: 280, width: 133 };
  await answer('ok');
  assert.deepEqual(state.panelCalls, [AT]);
  assert.deepEqual(state.planCalls[0].read.sheet, { height: 280, width: 133 });
});

test('ok without a proposal, or for a number already served : nothing', async () => {
  reset();
  assert.equal(await answer('ok'), 'none');
  state.proposal = { pieces: PIECES, at: AT };
  state.latest = { pieceCount: 4, code: 'abc' };
  assert.equal(await answer('ok'), 'none');
  assert.equal(state.reserveCalls.length, 0);
  assert.equal(state.delivered.length, 0);
});

test('ok while another read runs : handled, nothing sent; no read possible : none', async () => {
  reset();
  state.proposal = { pieces: PIECES, at: AT };
  state.reservation = { status: 'busy' };
  assert.equal(await answer('ok'), 'handled');
  assert.equal(state.delivered.length, 0);
  for (const status of ['daily_cap', 'unavailable', 'too_many_failures']) {
    state.reservation = { status };
    assert.equal(await answer('ok'), 'none', status);
  }
  assert.equal(state.planCalls.length, 0);
});

test('ok but no plan : the read is freed and the pieces are asked typed', async () => {
  reset();
  state.proposal = { pieces: PIECES, at: AT };
  state.planResult = 'fail';
  assert.equal(await answer('ok', 'fr'), 'handled');
  assert.deepEqual(state.failed, ['r9']);
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.ourFault.fr, kind: 'photo_failed' }]);
});

test('edit with a proposal : the corrected list is asked; without one : nothing', async () => {
  reset();
  state.proposal = { pieces: PIECES, at: AT };
  assert.equal(await answer('edit'), 'handled');
  assert.deepEqual(state.delivered, [{ text: PHOTO_COPY.drawingEdit.ar, kind: 'fixed' }]);
  assert.match(PHOTO_COPY.drawingEdit.ar, /ميساج واحد/);
  assert.match(PHOTO_COPY.drawingEdit.fr, /un seul message/);
  reset();
  assert.equal(await answer('edit'), 'none');
});

// Final review 11/12/2026: after « ✏️ بدّل » or an assistant reply, a « واخا »
// is not a yes to the list: only right under it, or by its button.
test('a typed yes makes the plan only when the list is the bot\'s last message', async () => {
  reset();
  state.proposal = { pieces: PIECES, at: AT };
  assert.equal(await answer('yes'), 'handled');
  assert.equal(state.planCalls.length, 1);
  for (const kind of ['fixed', 'assistant', null]) {
    reset();
    state.proposal = { pieces: PIECES, at: AT };
    state.lastBotKind = kind;
    assert.equal(await answer('yes'), 'none', String(kind));
    assert.equal(state.reserveCalls.length, 0);
  }
  reset();
  state.proposal = { pieces: PIECES, at: AT };
  state.lastBotKind = 'fixed';
  assert.equal(await answer('ok'), 'handled', 'the button still works');
});
