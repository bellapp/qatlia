const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// The 📄 button under an account's plan (spec 2026-12-20-whatsapp-pdf, plan
// Task 4): a tap sends the PDF of that read's current plan as a WhatsApp
// document. Never a button that answers nothing: a read gone gets « not here
// any more » with 🔑, anything that fails on the way gets the plan's link.

const READ_ID = '0fe7a3a6-28fe-4603-a77f-6f0508fb1eda';
const WA = '212600000001';
const NOW = new Date('2026-12-20T12:00:00Z');
const CONFIG = { accessToken: 't', phoneNumberId: 'p', graphVersion: 'v23.0', ycloud: null };
const PIECES = [
  { name: '', height: 80, width: 56, quantity: 2 },
  { name: '', height: 60, width: 40, quantity: 1 },
];
const SHEET = { height: 278, width: 208 };
const STORED = 'https://ref.supabase.co/storage/v1/object/public/whatsapp-pdfs/newcode123.pdf';

const state = {};
function reset(over = {}) {
  Object.assign(state, {
    read: { code: 'newcode123', draft: { pieces: PIECES, sheet: SHEET } },
    readThrows: false,
    builds: [],
    buildThrows: false,
    stores: [],
    storeResult: STORED,
    documents: [],
    documentResult: 'wamid.DOC',
    texts: [],
    buttons: [],
    recorded: [],
    ...over,
  });
}
reset();

stubModule('@/lib/whatsapp/photo-store', {
  readForPdf: async (db, waId, readId, now) => {
    state.readCall = { waId, readId, now };
    if (state.readThrows) throw new Error('db down');
    return state.read;
  },
});
stubModule('@/lib/whatsapp/plan-pdf-store', {
  storePlanPdf: async (db, code, bytes) => {
    state.stores.push({ code, bytes });
    return state.storeResult;
  },
});
stubModule('@/lib/exports/cut-plan-pdf', {
  buildCutPlanPdf: async (data, business, options) => {
    state.builds.push({ data, business, options });
    if (state.buildThrows) throw new Error('jsPDF failed');
    return { bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer, fileNames: { ascii: 'x.pdf', utf8: 'x.pdf' } };
  },
});
stubModule('@/lib/whatsapp/send', {
  sendDocument: async (config, to, document) => {
    state.documents.push({ to, document });
    return state.documentResult;
  },
  sendText: async (config, to, body) => {
    state.texts.push({ to, body });
    return 'wamid.T';
  },
  sendButtons: async (config, to, body, buttons) => {
    state.buttons.push({ to, body, buttons });
    return 'wamid.B';
  },
  sendPlanCard: async () => 'wamid.C',
});
stubModule('@/lib/whatsapp/store', {
  SEND_FAILED_KIND: 'send_failed',
  PANEL_NOTED_KIND: 'panel_noted',
  recordOutbound: async (db, row) => {
    state.recorded.push(row);
    return true;
  },
});

const { sendPlanPdf, PLAN_PDF_KIND } = loadTsModule('src/lib/whatsapp/plan-pdf.ts');
const { PDF_COPY, PDF_BUTTON_PREFIX, pdfButton, pdfTapReadId, isPdfRequest, loginOfferButton, MENU_BUTTON_TITLE_MAX } = loadTsModule('src/lib/whatsapp/copy.ts');
const { photoLink, previewPlanFor } = loadTsModule('src/lib/whatsapp/photo-summary.ts');

const run = (lang = 'ar') => sendPlanPdf({ db: {}, config: CONFIG, waId: WA, readId: READ_ID, lang, now: NOW });

test("a tap on its read: the PDF of the read's current code goes as a document, logged plan_pdf", async () => {
  for (const lang of ['ar', 'fr']) {
    reset();
    assert.equal(await run(lang), 'sent');
    assert.deepEqual(state.readCall, { waId: WA, readId: READ_ID, now: NOW });

    assert.equal(state.builds.length, 1);
    const { data, business, options } = state.builds[0];
    assert.equal(business, null);
    assert.deepEqual(options, { botPlan: true });
    assert.equal(data.locale, lang);
    assert.equal(data.currency, 'MAD');
    assert.equal(data.material, '');
    assert.equal(data.projectName, 'QatliA');
    assert.equal(data.displayUnit, 'cm');
    assert.equal(data.sheet.width, SHEET.width);
    assert.equal(data.sheet.height, SHEET.height);
    // The plan the bot drew for this read, with no costing in it.
    const plan = previewPlanFor({ pieces: PIECES, sheet: SHEET });
    assert.equal(data.result.sheetsUsed, plan.sheetsUsed);
    assert.equal(data.result.placedPieces.length, plan.placedPieces.length);
    assert.equal(data.result.costingInput, undefined);

    assert.equal(state.stores.length, 1);
    assert.equal(state.stores[0].code, 'newcode123');
    assert.ok(state.stores[0].bytes instanceof Uint8Array);
    assert.deepEqual(state.documents, [
      { to: WA, document: { link: STORED, filename: 'QatliA_plan_newcode123.pdf', caption: PDF_COPY.caption[lang] } },
    ]);
    assert.equal(PLAN_PDF_KIND, 'plan_pdf');
    assert.deepEqual(state.recorded, [{ waId: WA, wamid: 'wamid.DOC', direction: 'bot', kind: 'plan_pdf', body: PDF_COPY.caption[lang] }]);
    assert.equal(state.texts.length + state.buttons.length, 0);
  }
});

test("another number's read, an unknown id or an expired read: the gone text with the 🔑 button, never a document", async () => {
  for (const read of [null, 'expired']) {
    for (const lang of ['ar', 'fr']) {
      reset({ read });
      assert.equal(await run(lang), 'expired');
      assert.deepEqual(state.buttons, [{ to: WA, body: PDF_COPY.gone[lang], buttons: [loginOfferButton(lang)] }]);
      assert.equal(state.documents.length, 0);
      assert.equal(state.builds.length, 0);
    }
  }
  // The database failing to answer: the same, never an exception.
  const errors = test.mock.method(console, 'error', () => {});
  reset({ readThrows: true });
  assert.equal(await run('ar'), 'expired');
  assert.equal(state.buttons.length, 1);
  errors.mock.restore();
});

test('a list too long to plan, a PDF that cannot be built or stored, or a refused document: the plan\'s link as text', async () => {
  const errors = test.mock.method(console, 'error', () => {});
  const cases = [
    { read: { code: 'newcode123', draft: { pieces: [{ name: '', height: 30, width: 20, quantity: 1001 }], sheet: SHEET } } },
    { buildThrows: true },
    { storeResult: null },
    { documentResult: null },
  ];
  for (const over of cases) {
    for (const lang of ['ar', 'fr']) {
      reset(over);
      assert.equal(await run(lang), 'link', JSON.stringify(Object.keys(over)));
      assert.deepEqual(state.texts, [{ to: WA, body: PDF_COPY.fallback(lang, photoLink('newcode123')) }]);
    }
  }
  // A refused document is logged as a failed send.
  reset({ documentResult: null });
  await run('ar');
  assert.ok(state.recorded.some((row) => row.kind === 'send_failed' && row.wamid === null));
  errors.mock.restore();
});

// Final review, 20/12: the plan and the payload were built outside any try; a
// throw there left the artisan with nothing.
test('a plan that throws while being made again: the link, never silence', async () => {
  const errors = test.mock.method(console, 'error', () => {});
  // A draft whose pieces make the optimizer throw (a getter that fails when read).
  const broken = { name: '', width: 56, quantity: 1 };
  Object.defineProperty(broken, 'height', { enumerable: true, get() { throw new Error('bad piece'); } });
  reset({ read: { code: 'newcode123', draft: { pieces: [broken], sheet: SHEET } } });
  assert.equal(await run('fr'), 'link');
  assert.deepEqual(state.texts, [{ to: WA, body: PDF_COPY.fallback('fr', photoLink('newcode123')) }]);
  errors.mock.restore();
});

// An artisan's sheet of 23/12/2026: 96 pieces on a 280 × 207 panel, a plan of
// 18 panels. He tapped 📄 twice and got the link twice: the export refused every
// plan over 100 m² of panels (its total areas are cm², bounded as m²).
test('a large plan (18 panels) goes as a document too, not as a link', async () => {
  const piece = (height, width, quantity) => ({ name: '', height, width, quantity });
  const draft = {
    pieces: [
      piece(247.5, 91, 14), piece(231.5, 91, 2), piece(245.5, 91, 2), piece(227.5, 91, 2), piece(239.5, 91, 2),
      piece(237.5, 91, 4), piece(220, 91, 2), piece(243, 91, 2), piece(223.5, 91, 2),
      piece(190, 13, 16), piece(190, 8, 16), piece(280, 8, 32),
    ],
    sheet: { height: 280, width: 207 },
  };
  reset({ read: { code: 'newcode123', draft } });
  assert.equal(await run('ar'), 'sent');
  assert.equal(state.builds.length, 1);
  assert.equal(state.builds[0].data.result.sheetsUsed, 18);
  assert.equal(state.documents.length, 1);
  assert.equal(state.texts.length, 0);
});

// The log said « plan not exportable » and nothing else: the cause was found
// by making the plan again by hand. It names the refused fields now.
test('a plan the export refuses: the link, and the log names the refused field', async () => {
  const errors = test.mock.method(console, 'error', () => {});
  try {
    // 101 pieces of one panel each: 101 panels, over the 100 the export draws.
    reset({ read: { code: 'newcode123', draft: { pieces: [{ name: '', height: 270, width: 200, quantity: 101 }], sheet: SHEET } } });
    assert.equal(await run('ar'), 'link');
    assert.deepEqual(state.texts, [{ to: WA, body: PDF_COPY.fallback('ar', photoLink('newcode123')) }]);
    assert.equal(state.builds.length, 0);
    const logged = errors.mock.calls.map((call) => call.arguments.map(String).join(' ')).join('\n');
    assert.match(logged, /plan not exportable: .*result\.sheetsUsed/);
  } finally {
    errors.mock.restore();
  }
});

test('pdfTapReadId reads the uuid after pdf:, nothing else', () => {
  assert.equal(PDF_BUTTON_PREFIX, 'pdf:');
  assert.equal(pdfTapReadId(`pdf:${READ_ID}`), READ_ID);
  assert.equal(pdfTapReadId(` pdf:${READ_ID} `), READ_ID);
  for (const text of ['pdf:', 'pdf:abc', '2', null, `xpdf:${READ_ID}`, `pdf:${READ_ID} merci`]) {
    assert.equal(pdfTapReadId(text), null, String(text));
  }
  assert.equal(pdfButton('ar', READ_ID).id, `pdf:${READ_ID}`);
});

// الرزاق (21/12/2026) typed « Pdf » and got the login link; med before him.
test('isPdfRequest: the plan to print asked in a few words, nothing else', () => {
  for (const text of [
    'Pdf', 'PDF', 'pdf.', 'pdf svp', 'le pdf', 'plan pdf', 'بغيت pdf', 'صيفط ليا pdf عافاك', 'بي دي اف', 'bghit pdf',
    'ورقة المخطط', '📄 ورقة المخطط', 'بغيت ورقة المخطط ديالي', 'طبع', 'بغيت نطبع المخطط', 'imprimer', 'imprimer le plan', 'Plan à imprimer',
  ]) {
    assert.equal(isPdfRequest(text), true, text);
  }
  for (const text of [
    null, '', '📄', 'pdf غالط', 'pdf ما تحلش', 'شحال الثمن ديال pdf', 'المخطط', 'المخطط غالط', 'plan', 'بغيت', '180x60x2', `pdf:${READ_ID}`,
  ]) {
    assert.equal(isPdfRequest(text), false, String(text));
  }
});

test('the button titles fit WhatsApp\'s 20 characters and say no « PDF » in darija', () => {
  const ar = pdfButton('ar', READ_ID).title;
  const fr = pdfButton('fr', READ_ID).title;
  assert.equal(ar, '📄 ورقة المخطط');
  assert.equal(fr, '📄 Plan à imprimer');
  for (const title of [ar, fr]) assert.ok([...title].length <= MENU_BUTTON_TITLE_MAX, title);
  for (const text of [ar, PDF_COPY.caption.ar, PDF_COPY.gone.ar, PDF_COPY.fallback('ar', 'https://qatlia.ma/w/x')]) {
    assert.ok(!/pdf/i.test(text.replace('https://qatlia.ma/w/x', '')), text);
  }
});
