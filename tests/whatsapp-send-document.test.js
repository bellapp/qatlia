const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

/**
 * sendDocument (src/lib/whatsapp/send.ts): the cut plan to print, sent as a
 * WhatsApp document (plan docs/superpowers/plans/2026-12-20-whatsapp-pdf.md,
 * Task 2). Meta and YCloud take the same shape: type document, with link,
 * filename and caption.
 */

const load = (rel) => loadTsModule(path.join(path.resolve(__dirname, '..'), rel));
const { sendDocument } = load('src/lib/whatsapp/send.ts');

const CONFIG = {
  appSecret: 's',
  verifyToken: 'v',
  accessToken: 'SECRET-TOKEN-123',
  phoneNumberId: 'PNID',
  graphVersion: 'v23.0',
  enabled: true,
  handoffMode: 'coexistence',
  scope: 'ads',
  ycloud: null,
};
const YCLOUD_CONFIG = { ...CONFIG, ycloud: { apiKey: 'YC-SECRET-KEY', from: '+212726263686' } };
const DOCUMENT = {
  link: 'https://example.supabase.co/storage/v1/object/public/whatsapp-pdfs/abc123.pdf',
  filename: 'QatliA_plan_abc123.pdf',
  caption: '📄 ها هي ورقة المخطط ديالك',
};

function fakeFetch(respond) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return respond();
  };
  impl.calls = calls;
  return impl;
}

test('a document goes as type document, with its link, file name and caption, to Meta and to YCloud', async () => {
  const yc = fakeFetch(() => new Response(JSON.stringify({ id: 'yc9', wamid: 'wamid.DOC' }), { status: 200 }));
  assert.equal(await sendDocument(YCLOUD_CONFIG, '212600000000', DOCUMENT, yc), 'wamid.DOC');
  assert.equal(yc.calls[0].url, 'https://api.ycloud.com/v2/whatsapp/messages/sendDirectly');
  assert.deepEqual(yc.calls[0].body, { from: '+212726263686', to: '+212600000000', type: 'document', document: DOCUMENT });

  const meta = fakeFetch(() => new Response(JSON.stringify({ messages: [{ id: 'wamid.G' }] }), { status: 200 }));
  assert.equal(await sendDocument(CONFIG, '212600000000', DOCUMENT, meta), 'wamid.G');
  assert.deepEqual(meta.calls[0].body, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: '212600000000',
    type: 'document',
    document: DOCUMENT,
  });
});

test('sendDocument returns null when the provider refuses it', async () => {
  const errors = test.mock.method(console, 'error', () => {});
  const f = fakeFetch(() => new Response('{}', { status: 400 }));
  assert.equal(await sendDocument(YCLOUD_CONFIG, '1', DOCUMENT, f), null);
  errors.mock.restore();
});
