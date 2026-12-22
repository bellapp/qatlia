const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// The model, asked only when the rule (panel-size.ts) finds no panel in a
// message that may give one (owner's call, 13/12/2026: « A et C »). Its answer
// is checked against a whole panel's sizes; any failure means no panel.

const { askPanelSize, PANEL_MODEL_TIMEOUT_MS } = loadTsModule('src/lib/whatsapp/panel-model.ts');

const reply = (content, status = 200) => async () =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status });
const ask = (fetchImpl, extra = {}) => askPanelSize({ text: 'طول 280 عرض 210', apiKey: 'k', model: 'm', fetchImpl, ...extra });

test('the deadline is 4 seconds', () => {
  assert.equal(PANEL_MODEL_TIMEOUT_MS, 4000);
});

test('a panel the model finds, in cm, longer side first', async () => {
  assert.deepEqual(await ask(reply('{"panel":{"long":280,"short":210}}')), { height: 280, width: 210 });
  assert.deepEqual(await ask(reply('{"panel":{"long":210,"short":280}}')), { height: 280, width: 210 });
});

// brahim, 21/12/2026: he cuts on half panels.
test('half a panel is a panel, and the model is told so', async () => {
  let body;
  const answer = await ask(async (_url, init) => {
    body = JSON.parse(init.body);
    return reply('{"panel":{"long":280,"short":105}}')();
  });
  assert.deepEqual(answer, { height: 280, width: 105 });
  assert.match(body.messages[0].content, /demi-panneau/);
});

test('outside a whole panel\'s sizes, no panel: nothing is converted here', async () => {
  assert.equal(await ask(reply('{"panel":{"long":2.8,"short":2.1}}')), null);
  assert.equal(await ask(reply('{"panel":{"long":250,"short":60}}')), null);
});

test('no panel, bad JSON, a refusal or no answer in time: no panel', async () => {
  assert.equal(await ask(reply('{"panel":null}')), null);
  assert.equal(await ask(reply('pas du json')), null);
  assert.equal(await ask(reply('{}', 402)), null);
  const never = (_url, init) =>
    new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const started = Date.now();
  assert.equal(await ask(never, { timeoutMs: 50 }), null);
  assert.ok(Date.now() - started < 1000);
});

test('the bot\'s model gets the prospect\'s text', async () => {
  let body;
  const fetchImpl = async (_url, init) => {
    body = JSON.parse(init.body);
    return reply('{"panel":null}')();
  };
  await ask(fetchImpl);
  assert.equal(body.model, 'm');
  assert.equal(body.messages.at(-1).role, 'user');
  assert.equal(body.messages.at(-1).content, 'طول 280 عرض 210');
  assert.deepEqual(body.response_format, { type: 'json_object' });
});
