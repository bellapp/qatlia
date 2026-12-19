const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// The login link goes out as a button (spec 2026-12-19-whatsapp-connexion):
// the address is only in the button, never in the text, so WhatsApp shows no
// preview and a forwarded screenshot shows no link.

const ROOT = path.resolve(__dirname, '..');
const { sendLinkButton } = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/send.ts'));

const CONFIG = {
  appSecret: 's', verifyToken: 'v', accessToken: 'SECRET-TOKEN-123', phoneNumberId: 'PNID', graphVersion: 'v23.0',
  enabled: true, handoffMode: 'coexistence', scope: 'ads', ycloud: null,
};
const YCLOUD_CONFIG = { ...CONFIG, ycloud: { apiKey: 'YC-SECRET-KEY', from: '+212726263686' } };
const LINK = { text: 'Ouvrir mon compte', url: 'https://qatlia.ma/auth/whatsapp?t=abc' };

function fakeFetch(respond) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return respond();
  };
  impl.calls = calls;
  return impl;
}

test('a link button: cta_url without header, the address only in the button', async () => {
  for (const [config, response, id] of [
    [CONFIG, { messages: [{ id: 'wamid.L' }] }, 'wamid.L'],
    [YCLOUD_CONFIG, { id: 'yc1', wamid: 'wamid.Y' }, 'wamid.Y'],
  ]) {
    const f = fakeFetch(() => new Response(JSON.stringify(response), { status: 200 }));
    assert.equal(await sendLinkButton(config, '212600000000', 'body', LINK, f), id);
    const sent = f.calls[0].body;
    assert.equal(sent.type, 'interactive');
    assert.equal(sent.interactive.type, 'cta_url');
    assert.equal('header' in sent.interactive, false);
    assert.deepEqual(sent.interactive.body, { text: 'body' });
    assert.deepEqual(sent.interactive.action, { name: 'cta_url', parameters: { display_text: 'Ouvrir mon compte', url: LINK.url } });
  }
});

test('a refused link button: null', async () => {
  const f = fakeFetch(() => new Response('{}', { status: 400 }));
  assert.equal(await sendLinkButton(CONFIG, '212600000000', 'body', LINK, f), null);
});
