const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const load = (rel) => loadTsModule(path.join(PROJECT_ROOT, rel));

const { verifySignature } = load('src/lib/whatsapp/signature.ts');
const { parseWebhook } = load('src/lib/whatsapp/payload.ts');
const { getWhatsAppConfig } = load('src/lib/whatsapp/config.ts');

const PHONE_ID = '100200300';
const CUSTOMER = '212600000000';

const sign = (body, secret) => `sha256=${crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;

function messagesPayload(message, extra = {}) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: PHONE_ID, display_phone_number: '212611000000' },
              contacts: [{ wa_id: CUSTOMER, profile: { name: 'Sara' } }],
              messages: [{ from: CUSTOMER, id: 'wamid.1', timestamp: '1700000000', ...message }],
              ...extra,
            },
          },
        ],
      },
    ],
  };
}

test('verifySignature accepts a valid signature over a UTF-8 body', () => {
  const body = JSON.stringify({ text: 'مرحبا 👋' });
  assert.equal(verifySignature(body, sign(body, 's3cret'), 's3cret'), true);
});

test('verifySignature rejects a re-serialised body', () => {
  const body = JSON.stringify({ text: 'مرحبا 👋' });
  const header = sign(body, 's3cret');
  assert.equal(verifySignature(`${body} `, header, 's3cret'), false);
});

test('verifySignature rejects a wrong secret', () => {
  const body = '{"a":1}';
  assert.equal(verifySignature(body, sign(body, 'other'), 's3cret'), false);
});

test('verifySignature rejects missing, malformed and wrong-length headers', () => {
  const body = '{"a":1}';
  assert.equal(verifySignature(body, null, 's3cret'), false);
  assert.equal(verifySignature(body, 'sha256=', 's3cret'), false);
  assert.equal(verifySignature(body, 'md5=abc', 's3cret'), false);
  assert.equal(verifySignature(body, 'sha256=abcd', 's3cret'), false);
  assert.equal(verifySignature(body, sign(body, 's3cret').slice('sha256='.length), 's3cret'), false);
});

test('parseWebhook returns a text inbound event with profile name and referral', () => {
  const referral = { source_type: 'ad', source_id: '123' };
  const events = parseWebhook(messagesPayload({ type: 'text', text: { body: 'Salam' }, referral }), PHONE_ID);
  assert.deepEqual(events, [
    {
      type: 'inbound',
      wamid: 'wamid.1',
      waId: CUSTOMER,
      profileName: 'Sara',
      kind: 'text',
      text: 'Salam',
      referral,
      mediaId: null,
    },
  ]);
});

test('parseWebhook ignores status-only payloads, other numbers and invalid bodies', () => {
  const statusOnly = {
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: PHONE_ID },
              statuses: [{ id: 'wamid.9', status: 'delivered', recipient_id: CUSTOMER }],
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(parseWebhook(statusOnly, PHONE_ID), []);
  assert.deepEqual(parseWebhook(messagesPayload({ type: 'text', text: { body: 'x' } }), 'another-id'), []);
  assert.deepEqual(parseWebhook(null, 'x'), []);
  assert.deepEqual(parseWebhook('nope', 'x'), []);
  assert.deepEqual(parseWebhook({ entry: 'bad' }, 'x'), []);
  assert.deepEqual(parseWebhook({ entry: [{ changes: [{ field: 'other', value: {} }] }] }, PHONE_ID), []);
});

test('parseWebhook maps audio, image and unknown types to kinds', () => {
  const [audio] = parseWebhook(messagesPayload({ type: 'audio', audio: { id: 'a1' } }), PHONE_ID);
  assert.equal(audio.kind, 'audio');
  assert.equal(audio.text, null);
  assert.equal(audio.referral, null);

  const [image] = parseWebhook(
    messagesPayload({ type: 'image', image: { id: 'i1', caption: 'ma fiche' } }),
    PHONE_ID,
  );
  assert.equal(image.kind, 'image');
  assert.equal(image.text, 'ma fiche');
  assert.equal(image.mediaId, 'i1');
  // A voice note is downloaded and transcribed (plan 2026-11-20-whatsapp-vocal).
  assert.equal(audio.mediaId, 'a1');
  const [document] = parseWebhook(messagesPayload({ type: 'document', document: { id: 'd1' } }), PHONE_ID);
  assert.equal(document.mediaId, null);

  const [other] = parseWebhook(messagesPayload({ type: 'poll' }), PHONE_ID);
  assert.equal(other.kind, 'other');
  assert.equal(other.text, null);
});

test('parseWebhook yields null profileName when no contact matches', () => {
  const payload = messagesPayload({ type: 'text', text: { body: 'x' } });
  payload.entry[0].changes[0].value.contacts = [{ wa_id: '999', profile: { name: 'Other' } }];
  const [event] = parseWebhook(payload, PHONE_ID);
  assert.equal(event.profileName, null);
});

test('parseWebhook turns coexistence echoes into echo events addressed to the customer', () => {
  const payload = {
    entry: [
      {
        changes: [
          {
            field: 'smb_message_echoes',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: PHONE_ID, display_phone_number: '212611000000' },
              message_echoes: [
                { from: '212611000000', to: '212611111111', id: 'wamid.e', timestamp: '1', type: 'text', text: { body: 'Bonjour' } },
              ],
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(parseWebhook(payload, PHONE_ID), [
    { type: 'echo', waId: '212611111111', text: 'Bonjour', wamid: 'wamid.e' },
  ]);
  assert.deepEqual(parseWebhook(payload, 'another-id'), []);
});

const FULL_ENV = {
  WHATSAPP_APP_SECRET: 'secret-value',
  WHATSAPP_VERIFY_TOKEN: 'verify-value',
  WHATSAPP_ACCESS_TOKEN: 'token-value',
  WHATSAPP_PHONE_NUMBER_ID: PHONE_ID,
};

test('getWhatsAppConfig returns null when anything required is missing or a placeholder', () => {
  assert.equal(getWhatsAppConfig({}), null);
  for (const key of Object.keys(FULL_ENV)) {
    const env = { ...FULL_ENV };
    delete env[key];
    assert.equal(getWhatsAppConfig(env), null, `missing ${key}`);
    assert.equal(getWhatsAppConfig({ ...FULL_ENV, [key]: 'your_value_here' }), null, `placeholder ${key}`);
  }
});

test('an echo without an id has a null wamid', () => {
  const payload = {
    entry: [
      {
        changes: [
          {
            field: 'smb_message_echoes',
            value: {
              metadata: { phone_number_id: PHONE_ID },
              message_echoes: [{ to: '212611111111', type: 'text', text: { body: 'Bonjour' } }],
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(parseWebhook(payload, PHONE_ID), [{ type: 'echo', waId: '212611111111', text: 'Bonjour', wamid: null }]);
});

test('getWhatsAppConfig accepts a secret that merely contains xxx or todo, and rejects exact placeholders', () => {
  for (const key of Object.keys(FULL_ENV)) {
    for (const value of ['abcXXXdef', 'tokTODOen', 'My-Xxx-Value']) {
      assert.ok(getWhatsAppConfig({ ...FULL_ENV, [key]: value }), `${key}=${value}`);
    }
    for (const value of ['changeme', 'TODO', ' xxx ', 'Placeholder', 'your_token', '<token>', '   ']) {
      assert.equal(getWhatsAppConfig({ ...FULL_ENV, [key]: value }), null, `${key}=${value}`);
    }
  }
});

test('getWhatsAppConfig reads the audience scope: ads by default, all only when asked', () => {
  assert.equal(getWhatsAppConfig(FULL_ENV).scope, 'ads');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_BOT_SCOPE: 'all' }).scope, 'all');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_BOT_SCOPE: 'ads' }).scope, 'ads');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_BOT_SCOPE: 'everyone' }).scope, 'ads');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_BOT_SCOPE: 'ALL' }).scope, 'ads');
});

test('getWhatsAppConfig applies defaults and strict enabled/handoff parsing', () => {
  const base = getWhatsAppConfig(FULL_ENV);
  assert.equal(base.appSecret, 'secret-value');
  assert.equal(base.verifyToken, 'verify-value');
  assert.equal(base.accessToken, 'token-value');
  assert.equal(base.phoneNumberId, PHONE_ID);
  assert.equal(base.graphVersion, 'v23.0');
  assert.equal(base.enabled, false);
  assert.equal(base.handoffMode, 'coexistence');
  assert.equal(base.scope, 'ads');
  assert.equal(base.model, 'google/gemini-3.7-flash');
  assert.equal(base.openrouterKey, null);

  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_BOT_ENABLED: 'true' }).enabled, true);
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_BOT_ENABLED: 'TRUE' }).enabled, false);
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_HANDOFF_MODE: 'x' }).handoffMode, 'coexistence');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_HANDOFF_MODE: 'redirect' }).handoffMode, 'redirect');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_GRAPH_VERSION: 'v24.0' }).graphVersion, 'v24.0');
});

test('getWhatsAppConfig resolves the model and OpenRouter key', () => {
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, OPENROUTER_MODEL: 'm' }).model, 'm');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, OPENROUTER_MODEL: 'm', WHATSAPP_BOT_MODEL: 'b' }).model, 'b');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, OPENROUTER_API_KEY: 'sk-or-real' }).openrouterKey, 'sk-or-real');
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, OPENROUTER_API_KEY: 'your_key' }).openrouterKey, null);
});

test('getWhatsAppConfig sends through YCloud only when both the key and the sender number are set', () => {
  const both = { ...FULL_ENV, YCLOUD_API_KEY: 'yc-key', WHATSAPP_FROM_NUMBER: '+212726263686' };
  assert.equal(getWhatsAppConfig(FULL_ENV).ycloud, null);
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, YCLOUD_API_KEY: 'yc-key' }).ycloud, null);
  assert.equal(getWhatsAppConfig({ ...FULL_ENV, WHATSAPP_FROM_NUMBER: '+212726263686' }).ycloud, null);
  assert.deepEqual(getWhatsAppConfig(both).ycloud, { apiKey: 'yc-key', from: '+212726263686' });
  // A number typed without the plus or with separators is normalised to E.164.
  assert.equal(getWhatsAppConfig({ ...both, WHATSAPP_FROM_NUMBER: '212 726-263686' }).ycloud.from, '+212726263686');
  assert.equal(getWhatsAppConfig({ ...both, YCLOUD_API_KEY: 'your_key' }).ycloud, null);
  assert.equal(getWhatsAppConfig({ ...both, WHATSAPP_FROM_NUMBER: 'abc' }).ycloud, null);
  // YCloud is optional: the Meta credentials alone still give a config.
  assert.ok(getWhatsAppConfig(FULL_ENV));
});

test('parseWebhook reads a reply-button tap as a text event carrying the button id', () => {
  const [event] = parseWebhook(
    messagesPayload({
      type: 'interactive',
      interactive: { type: 'button_reply', button_reply: { id: '2', title: 'Tarifs · الأثمنة' } },
      context: { from: '212726263686', id: 'wamid.GREETING' },
    }),
    PHONE_ID,
  );
  assert.equal(event.kind, 'text');
  assert.equal(event.text, '2');
  assert.equal(event.wamid, 'wamid.1');
  assert.equal(event.waId, CUSTOMER);
});

test('parseWebhook reads a template quick-reply tap from its payload, else its text', () => {
  const [withPayload] = parseWebhook(messagesPayload({ type: 'button', button: { payload: '3', text: 'Conseiller' } }), PHONE_ID);
  assert.equal(withPayload.kind, 'text');
  assert.equal(withPayload.text, '3');
  const [textOnly] = parseWebhook(messagesPayload({ type: 'button', button: { text: 'Oui' } }), PHONE_ID);
  assert.equal(textOnly.kind, 'text');
  assert.equal(textOnly.text, 'Oui');
});

test('parseWebhook keeps other interactive replies and malformed taps as other, without text', () => {
  for (const message of [
    { type: 'interactive', interactive: { type: 'product', product: { retailer_id: 'x', title: 'X' } } },
    { type: 'interactive', interactive: { type: 'list_reply' } },
    { type: 'interactive', interactive: { type: 'button_reply' } },
    { type: 'interactive', interactive: 'garbage' },
    { type: 'button', button: 42 },
  ]) {
    const [event] = parseWebhook(messagesPayload(message), PHONE_ID);
    assert.equal(event.kind, 'other', JSON.stringify(message));
    assert.equal(event.text, null);
  }
});

// 19 prospects of the ad (20-22/11/2026) never got a word from the bot: all of
// them had a WhatsApp username, so Meta sent no phone number. `from` and
// `contacts[].wa_id` are then omitted and the user is only its business-scoped
// id (BSUID) in `from_user_id` / `contacts[].user_id`. The parser required
// `from` and dropped those messages without a trace.
const BSUID = 'MA.1163870366035687';
function usernamePayload(message) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { phone_number_id: PHONE_ID, display_phone_number: '212611000000' },
          contacts: [{ profile: { name: 'Adil', username: 'adilbois' }, user_id: BSUID }],
          messages: [{ from_user_id: BSUID, id: 'wamid.U1', timestamp: '1700000000', type: 'text', text: { body: 'مرحبا' }, ...message }],
        },
      }],
    }],
  };
}

test('a user with a username and no phone number is read by its business-scoped id', () => {
  const [event] = parseWebhook(usernamePayload({}), PHONE_ID);
  assert.equal(event.type, 'inbound');
  assert.equal(event.waId, BSUID);
  assert.equal(event.profileName, 'Adil');
  assert.equal(event.text, 'مرحبا');
});

test('the phone number stays the identity when Meta still sends it with the business-scoped id', () => {
  const payload = messagesPayload({ from_user_id: BSUID, type: 'text', text: { body: 'salam' } });
  payload.entry[0].changes[0].value.contacts = [{ wa_id: CUSTOMER, user_id: BSUID, profile: { name: 'Sara' } }];
  const [event] = parseWebhook(payload, PHONE_ID);
  assert.equal(event.waId, CUSTOMER);
  assert.equal(event.profileName, 'Sara');
});

test('a message with neither a phone number nor a business-scoped id is still dropped', () => {
  const payload = usernamePayload({});
  delete payload.entry[0].changes[0].value.messages[0].from_user_id;
  assert.deepEqual(parseWebhook(payload, PHONE_ID), []);
});

// Mostafa Barke, 28/11/2026: a sheet sent as a document got « ما قدرتش نحل
// هاد الرسالة ». A picture or a PDF sent as a document is read like a photo.
test('parseWebhook reads a picture or a PDF sent as a document like a photo', () => {
  for (const mime_type of ['image/jpeg', 'image/png', 'application/pdf']) {
    const [event] = parseWebhook(
      messagesPayload({ type: 'document', document: { id: 'd2', mime_type, filename: 'fiche', caption: 'ma fiche' } }),
      PHONE_ID,
    );
    assert.equal(event.kind, 'image', mime_type);
    assert.equal(event.mediaId, 'd2');
    assert.equal(event.text, 'ma fiche');
  }
});

test('parseWebhook keeps any other document as a document, not downloaded', () => {
  // A HEIC or GIF picture is not downloaded either (media.ts): never "je lis" then "retake it".
  for (const mime_type of ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/heic', 'image/gif']) {
    const [event] = parseWebhook(messagesPayload({ type: 'document', document: { id: 'd3', mime_type } }), PHONE_ID);
    assert.equal(event.kind, 'document', mime_type);
    assert.equal(event.mediaId, null);
  }
});

// azdine and نورالدين, 28/11/2026: the example sheet the bot sends after the
// greeting, sent back: Meta gives the photo's sha256, the bot knows its own.
test('parseWebhook keeps the sha256 of a photo, and only when Meta gives one', () => {
  const [image] = parseWebhook(
    messagesPayload({ type: 'image', image: { id: 'i9', sha256: 'XOyYWdtlY+9gOZKbxLmgjQr61mREwWhDQqwCWtHo13Q=' } }),
    PHONE_ID,
  );
  assert.equal(image.mediaSha256, 'XOyYWdtlY+9gOZKbxLmgjQr61mREwWhDQqwCWtHo13Q=');
  const [plain] = parseWebhook(messagesPayload({ type: 'image', image: { id: 'i10' } }), PHONE_ID);
  assert.equal('mediaSha256' in plain, false);
});

// « الحمد لله », 01/12/2026 22:09: several photos sent at once came as one
// album that Meta does not deliver (type unsupported, error 131051), and no
// photo followed. The album gets its own kind so the bot can answer it.
test('parseWebhook reads an unsupported album as kind album, with nothing to download', () => {
  const body = messagesPayload({
    type: 'unsupported',
    errors: [{ code: 131051, title: 'Message type unknown' }],
    unsupported: { type: 'album' },
  });
  const [event] = parseWebhook(body, PHONE_ID);
  assert.equal(event.kind, 'album');
  assert.equal(event.mediaId, null);
  assert.equal(event.text, null);
});

// Youness Bouzbaira, 14/12/2026: « Message type unknown » (not an album) got
// no answer. It gets its own kind, so the bot can answer it.
test('parseWebhook reads any other unsupported message as kind unsupported, with nothing to download', () => {
  for (const unsupported of [{ type: 'poll' }, { type: 'unknown' }, undefined]) {
    const body = messagesPayload({
      type: 'unsupported',
      errors: [{ code: 131051, title: 'Message type unknown' }],
      ...(unsupported ? { unsupported } : {}),
    });
    const [event] = parseWebhook(body, PHONE_ID);
    assert.equal(event.kind, 'unsupported');
    assert.equal(event.mediaId, null);
    assert.equal(event.text, null);
  }
});
