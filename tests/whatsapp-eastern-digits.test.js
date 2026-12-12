const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// The first prospect from abroad (+966, Saudi Arabia, 11/12/2026) wrote his sheet
// in Eastern Arabic digits (٦٣٫٥ x ٢٨٫٥) and said his panel in a voice note:
// « اللوح مترين وثمانين في مية وثلاثة وثمانين ». The transcript kept the words,
// so the panel was missed: his plan came on the default 278 × 208.

const { toLatinDigits } = loadTsModule('src/lib/whatsapp/digits.ts');
const { parseWebhook } = loadTsModule('src/lib/whatsapp/payload.ts');
const { panelSizeAlone, looksLikeMeasurements } = loadTsModule('src/lib/whatsapp/router.ts');
const { panelSizeInMessage } = loadTsModule('src/lib/whatsapp/panel-change.ts');
const { transcribeVoice } =loadTsModule('src/lib/whatsapp/voice.ts');
const { SYSTEM_PROMPT, EASTERN_DIGITS_INSTRUCTION } = loadTsModule('src/lib/vision/read-cut-list.ts');

test('Eastern Arabic and Persian digits become 0-9, the Arabic decimal comma a comma', () => {
  assert.equal(toLatinDigits('٢٨٠ x ١٢٢'), '280 x 122');
  assert.equal(toLatinDigits('۲۸۰×۱۲۲'), '280×122');
  assert.equal(toLatinDigits('٦٣٫٥ x ٢٨٫٥ x ٢'), '63,5 x 28,5 x 2');
  assert.equal(toLatinDigits('Bonjour 180x60'), 'Bonjour 180x60');
});

function textPayload(body) {
  return {
    object: 'whatsapp_business_account',
    entry: [{ id: 'waba', changes: [{ field: 'messages', value: {
      messaging_product: 'whatsapp',
      metadata: { phone_number_id: '1', display_phone_number: '1' },
      contacts: [{ wa_id: '966500000000', profile: { name: 'S' } }],
      messages: [{ from: '966500000000', id: 'wamid.1', timestamp: '1700000000', type: 'text', text: { body } }],
    } }] }],
  };
}

test('a text typed in Eastern Arabic digits reaches the bot in 0-9, so its measurements are seen', () => {
  const [event] = parseWebhook(textPayload('١٨٠ x ٦٠ x ٢'), '1');
  assert.equal(event.text, '180 x 60 x 2');
  assert.equal(looksLikeMeasurements(event.text), true);
});

test('a panel said with « اللوح » and « في » between its sizes is a panel', () => {
  assert.deepEqual(panelSizeAlone('اللوح 280 في 183'), { height: 280, width: 183 });
  assert.deepEqual(panelSizeAlone('لوح 244 في 122'), { height: 244, width: 122 });
  // Said after the plan, in a sentence: the same pieces are planned on it.
  assert.deepEqual(panelSizeInMessage('اللوح عندي 280 في 183'), { height: 280, width: 183 });
  // Pieces stay pieces.
  assert.equal(panelSizeAlone('45 في 195'), null);
  assert.equal(panelSizeInMessage('45 في 195'), null);
});

test('the voice transcript gives numbers in digits, and in 0-9', async () => {
  let prompt = '';
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    prompt = body.messages.at(-1).content.find((p) => p.type === 'text').text;
    return new Response(JSON.stringify({ choices: [{ message: { content: 'اللوح ٢٨٠ في ١٨٣' }, finish_reason: 'stop' }] }), { status: 200 });
  };
  const result = await transcribeVoice({ audioBase64: 'AA==', format: 'mp3', apiKey: 'k', model: 'm', fetchImpl });
  assert.deepEqual(result, { status: 'ok', text: 'اللوح 280 في 183' });
  assert.match(prompt, /en chiffres/);
  assert.match(prompt, /مترين وثمانين/);
});

test('the photo reader is told a sheet may be written in Eastern Arabic digits, in an instruction apart from the base prompt', () => {
  assert.match(EASTERN_DIGITS_INSTRUCTION, /٠١٢٣٤٥٦٧٨٩/);
  assert.match(EASTERN_DIGITS_INSTRUCTION, /quantité est souvent à GAUCHE/);
  assert.doesNotMatch(SYSTEM_PROMPT, /٠١٢٣٤٥٦٧٨٩/);
});
