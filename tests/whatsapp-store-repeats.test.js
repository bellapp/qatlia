const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { createFakeSupabase } = require('./helpers/fake-supabase');

// Two messages close together get one answer (relecture du 20/12/2026): the
// store says which tap came first, and whether the bot just wrote.

const { firstInboundWithBody, botSpokeSince } = loadTsModule('src/lib/whatsapp/store.ts');

const WA = '212626941913';
const SINCE = new Date('2026-12-20T10:40:46Z');
const ops = (fake, name) => fake.state.fromCalls[0].ops.filter(([o]) => o === name).map(([, args]) => args);

test('firstInboundWithBody: the oldest inbound row of the number with exactly this text since then', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_messages = [{ wamid: 'wamid.tap1' }];
  assert.equal(await firstInboundWithBody(fake.client, WA, '2', SINCE), 'wamid.tap1');
  assert.deepEqual(ops(fake, 'eq'), [['wa_id', WA], ['direction', 'user'], ['body', '2']]);
  assert.deepEqual(ops(fake, 'gte'), [['created_at', SINCE.toISOString()]]);
  assert.deepEqual(ops(fake, 'order'), [['id', { ascending: true }]]);
  assert.deepEqual(ops(fake, 'limit'), [[1]]);
});

test('firstInboundWithBody: null when none', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_messages = [];
  assert.equal(await firstInboundWithBody(fake.client, WA, '2', SINCE), null);
});

test('botSpokeSince: true when the bot sent a message with a text since then, claims left out', async () => {
  const fake = createFakeSupabase();
  fake.state.tables.whatsapp_messages = [{ id: 7 }];
  assert.equal(await botSpokeSince(fake.client, WA, SINCE), true);
  assert.deepEqual(ops(fake, 'eq'), [['wa_id', WA], ['direction', 'bot']]);
  assert.deepEqual(ops(fake, 'not'), [['body', 'is', null]]);
  assert.deepEqual(ops(fake, 'neq'), [['kind', 'send_failed']]);
  assert.deepEqual(ops(fake, 'gte'), [['created_at', SINCE.toISOString()]]);

  fake.state.tables.whatsapp_messages = [];
  assert.equal(await botSpokeSince(fake.client, WA, SINCE), false);
});
