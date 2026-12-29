const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Which one is wrong? », of more than three sizes (29/12/2026): WhatsApp
// takes three reply buttons at most, a list takes ten.

const ROOT = path.resolve(__dirname, '..');
const { sendList } = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/send.ts'));
const { parseWebhook } = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/payload.ts'));
const { parseCommaTap } = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/copy.ts'));

const CONFIG = {
  appSecret: 's', verifyToken: 'v', accessToken: 'SECRET-TOKEN-123', phoneNumberId: 'PNID', graphVersion: 'v23.0',
  enabled: true, handoffMode: 'coexistence', scope: 'ads', ycloud: null,
};
const YCLOUD_CONFIG = { ...CONFIG, ycloud: { apiKey: 'YC-SECRET-KEY', from: '+212726263686' } };
const READ = '11111111-1111-4111-8111-111111111111';
const ROWS = [0, 1, 2, 3].map((n) => ({ id: `comma:${READ}:line:${n}h`, title: `27${n} × 46` }));

test('a list: one button, one section, the rows with their ids, to Meta and to YCloud', async () => {
  for (const [config, response, id] of [
    [CONFIG, { messages: [{ id: 'wamid.L' }] }, 'wamid.L'],
    [YCLOUD_CONFIG, { id: 'yc1', wamid: 'wamid.Y' }, 'wamid.Y'],
  ]) {
    const calls = [];
    const fetchImpl = async (_url, init) => {
      calls.push(JSON.parse(init.body));
      return new Response(JSON.stringify(response), { status: 200 });
    };
    assert.equal(await sendList(config, '212600000000', 'body', 'اختار', ROWS, fetchImpl), id);
    assert.equal(calls[0].type, 'interactive');
    assert.deepEqual(calls[0].interactive, {
      type: 'list',
      body: { text: 'body' },
      action: { button: 'اختار', sections: [{ title: 'اختار', rows: ROWS }] },
    });
  }
});

test('a row chosen comes back as its id, like a tap on a button', () => {
  // The shape of Meta's documentation (webhooks/reference/messages/interactive).
  const body = {
    object: 'whatsapp_business_account',
    entry: [{
      id: '1',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '1', phone_number_id: 'PNID' },
          messages: [{
            context: { from: '1', id: 'wamid.A' },
            from: '212600000000',
            id: 'wamid.B',
            timestamp: '1749854575',
            type: 'interactive',
            interactive: { type: 'list_reply', list_reply: { id: ROWS[2].id, title: ROWS[2].title } },
          }],
        },
      }],
    }],
  };
  const [event] = parseWebhook(body, 'PNID');
  assert.equal(event.kind, 'text');
  assert.equal(event.text, ROWS[2].id);
  assert.deepEqual(parseCommaTap(event.text), { readId: READ, answer: { line: 2, field: 'height', to: null } });
});
