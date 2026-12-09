const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// 09/12/2026: the OpenRouter key reached its $10 limit. Voice notes failed from
// 22:31 the day before, the assistant at 13:45, photo reads at 14:20, and the
// owner learned it from a customer's screenshot (« il fallait me prévenir »).
// The site now tells the owner on WhatsApp: when the key runs low, and when
// OpenRouter refuses a request for credit.

const {
  isCreditRefusal,
  alertOwner,
  reportCreditRefusal,
  checkOpenRouterBalance,
  resetOwnerAlertMemory,
  ALERT_EVERY_MS,
  BALANCE_CHECK_EVERY_MS,
  DEFAULT_ALERT_TEMPLATE,
} = loadTsModule('src/lib/alerts/owner-alert.ts');

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-09T14:20:00Z');

const ENV = {
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify',
  WHATSAPP_ACCESS_TOKEN: 'access',
  WHATSAPP_PHONE_NUMBER_ID: 'PNID',
  YCLOUD_API_KEY: 'yc-key',
  WHATSAPP_FROM_NUMBER: '+212726263686',
  OWNER_WHATSAPP_NUMBER: '+212 661 00 00 00',
  OPENROUTER_API_KEY: 'sk-or-real',
};

/** The owner_alerts table: one row per kind, with the time of the last alert. */
function fakeDb({ failing = false } = {}) {
  const rows = new Map();
  const result = (data, error = null) => Promise.resolve({ data, error });
  return {
    rows,
    from(table) {
      assert.equal(table, 'owner_alerts');
      return {
        update(values) {
          const filters = {};
          const chain = {
            eq(column, value) { filters[column] = value; return chain; },
            lt(column, value) { filters.lt = value; return chain; },
            select() {
              if (failing) return result(null, { message: 'relation "owner_alerts" does not exist', code: '42P01' });
              const row = rows.get(filters.kind);
              if (row && Date.parse(row) < Date.parse(filters.lt)) {
                rows.set(filters.kind, values.last_at);
                return result([{ kind: filters.kind }]);
              }
              return result([]);
            },
          };
          return chain;
        },
        insert(values) {
          return {
            select() {
              if (failing) return result(null, { message: 'relation "owner_alerts" does not exist', code: '42P01' });
              if (rows.has(values.kind)) return result(null, { message: 'duplicate key', code: '23505' });
              rows.set(values.kind, values.last_at);
              return result([{ kind: values.kind }]);
            },
          };
        },
      };
    },
  };
}

/** Records every request; `answer(url, body)` gives the response. */
function fakeFetch(answer = () => new Response(JSON.stringify({ id: 'yc1', wamid: 'wamid.A' }), { status: 200 })) {
  const calls = [];
  const impl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), body, headers: init.headers });
    return answer(String(url), body);
  };
  impl.calls = calls;
  return impl;
}

const sends = (f) => f.calls.filter((c) => c.url.includes('ycloud.com'));

test('a refusal for credit: 402 always, 403 only when the body speaks of a limit or of credit', () => {
  assert.equal(isCreditRefusal(402, ''), true);
  assert.equal(isCreditRefusal(403, '{"error":{"message":"Key limit exceeded (total limit). $10.00 of $10.00 used"}}'), true);
  assert.equal(isCreditRefusal(403, '{"error":{"message":"Insufficient credits"}}'), true);
  assert.equal(isCreditRefusal(403, '{"error":{"message":"Input was flagged by moderation"}}'), false);
  for (const status of [200, 400, 401, 429, 500, 502]) assert.equal(isCreditRefusal(status, 'limit exceeded'), false);
});

test('without the owner number, nothing is sent', async () => {
  resetOwnerAlertMemory();
  const f = fakeFetch();
  const env = { ...ENV, OWNER_WHATSAPP_NUMBER: '' };
  assert.equal(await alertOwner('openrouter_refused', 'x', { env, fetchImpl: f, db: fakeDb(), now: T0 }), false);
  assert.equal(f.calls.length, 0);
});

test('the alert goes to the owner as the approved template, the text as its one variable', async () => {
  resetOwnerAlertMemory();
  const f = fakeFetch();
  assert.equal(await alertOwner('openrouter_refused', 'la clé est épuisée', { env: ENV, fetchImpl: f, db: fakeDb(), now: T0 }), true);
  const [call] = sends(f);
  assert.equal(call.url, 'https://api.ycloud.com/v2/whatsapp/messages/sendDirectly');
  assert.equal(call.body.to, '+212661000000');
  assert.equal(call.body.from, '+212726263686');
  assert.deepEqual(call.body.template, {
    name: DEFAULT_ALERT_TEMPLATE,
    language: { code: 'fr', policy: 'deterministic' },
    components: [{ type: 'body', parameters: [{ type: 'text', text: 'la clé est épuisée' }] }],
  });
});

test('the template is not approved yet: the alert goes as a plain text', async () => {
  resetOwnerAlertMemory();
  const f = fakeFetch((_url, body) =>
    body.type === 'template'
      ? new Response(JSON.stringify({ error: { code: 'TEMPLATE_NOT_FOUND', message: 'template not found' } }), { status: 400 })
      : new Response(JSON.stringify({ id: 'yc2', wamid: 'wamid.T' }), { status: 200 }),
  );
  assert.equal(await alertOwner('openrouter_refused', 'la clé est épuisée', { env: ENV, fetchImpl: f, db: fakeDb(), now: T0 }), true);
  const [first, second] = sends(f);
  assert.equal(first.body.type, 'template');
  assert.equal(second.body.type, 'text');
  assert.match(second.body.text.body, /Alerte QatliA/);
  assert.match(second.body.text.body, /la clé est épuisée/);
});

test('the same alert goes once every 6 hours, even from another server instance', async () => {
  resetOwnerAlertMemory();
  const db = fakeDb();
  const f = fakeFetch();
  assert.equal(await alertOwner('openrouter_refused', 'a', { env: ENV, fetchImpl: f, db, now: T0 }), true);
  resetOwnerAlertMemory(); // another instance: only the table knows
  assert.equal(await alertOwner('openrouter_refused', 'a', { env: ENV, fetchImpl: f, db, now: T0 + ALERT_EVERY_MS - 1000 }), false);
  assert.equal(await alertOwner('openrouter_low', 'b', { env: ENV, fetchImpl: f, db, now: T0 + 1000 }), true, 'another kind is not held back');
  assert.equal(await alertOwner('openrouter_refused', 'a', { env: ENV, fetchImpl: f, db, now: T0 + ALERT_EVERY_MS + 1000 }), true);
  assert.equal(sends(f).length, 3);
});

test('the table missing: the alert still goes, held back by this instance only', async () => {
  resetOwnerAlertMemory();
  const db = fakeDb({ failing: true });
  const f = fakeFetch();
  assert.equal(await alertOwner('openrouter_refused', 'a', { env: ENV, fetchImpl: f, db, now: T0 }), true);
  assert.equal(await alertOwner('openrouter_refused', 'a', { env: ENV, fetchImpl: f, db, now: T0 + HOUR }), false);
  assert.equal(sends(f).length, 1);
});

test('a refusal is reported with what stopped working and what to do', async () => {
  resetOwnerAlertMemory();
  const f = fakeFetch();
  await reportCreditRefusal('lecture des photos', { env: ENV, fetchImpl: f, db: fakeDb(), now: T0 });
  const text = sends(f)[0].body.template.components[0].parameters[0].text;
  assert.match(text, /OpenRouter/);
  assert.match(text, /lecture des photos/);
  assert.match(text, /openrouter\.ai/);
  assert.doesNotMatch(text, /[\n\t]| {5}/, 'a template variable takes no new line, no tab, no run of spaces');
});

test('reporting a refusal never throws', async () => {
  resetOwnerAlertMemory();
  const f = async () => { throw new TypeError('network down'); };
  await reportCreditRefusal('vocaux', { env: ENV, fetchImpl: f, db: fakeDb(), now: T0 });
});

function keyAnswer(data) {
  return (url) =>
    url.startsWith('https://openrouter.ai/api/v1/key')
      ? new Response(JSON.stringify({ data }), { status: 200 })
      : new Response(JSON.stringify({ id: 'yc3', wamid: 'wamid.L' }), { status: 200 });
}

test('the key running low (under $2 or under 20 % of its limit): the owner is told how much is left', async () => {
  resetOwnerAlertMemory();
  const f = fakeFetch(keyAnswer({ limit: 10, limit_remaining: 1.4, usage: 8.6 }));
  await checkOpenRouterBalance({ env: ENV, fetchImpl: f, db: fakeDb(), now: T0 });
  const keyCall = f.calls.find((c) => c.url === 'https://openrouter.ai/api/v1/key');
  assert.equal(keyCall.headers.Authorization, 'Bearer sk-or-real');
  const text = sends(f)[0].body.template.components[0].parameters[0].text;
  assert.match(text, /1\.40 \$/);
  assert.match(text, /10\.00 \$/);

  resetOwnerAlertMemory();
  const share = fakeFetch(keyAnswer({ limit: 50, limit_remaining: 9, usage: 41 }));
  await checkOpenRouterBalance({ env: ENV, fetchImpl: share, db: fakeDb(), now: T0 });
  assert.equal(sends(share).length, 1, '9 $ left of 50 $ is under 20 %');
});

test('enough left, or no limit on the key: no alert', async () => {
  for (const data of [{ limit: 10, limit_remaining: 6 }, { limit: null, limit_remaining: null, usage: 120 }]) {
    resetOwnerAlertMemory();
    const f = fakeFetch(keyAnswer(data));
    await checkOpenRouterBalance({ env: ENV, fetchImpl: f, db: fakeDb(), now: T0 });
    assert.equal(sends(f).length, 0);
  }
});

test('the balance is asked at most once an hour', async () => {
  resetOwnerAlertMemory();
  const db = fakeDb();
  const f = fakeFetch(keyAnswer({ limit: 10, limit_remaining: 6 }));
  await checkOpenRouterBalance({ env: ENV, fetchImpl: f, db, now: T0 });
  await checkOpenRouterBalance({ env: ENV, fetchImpl: f, db, now: T0 + 60_000 });
  resetOwnerAlertMemory();
  await checkOpenRouterBalance({ env: ENV, fetchImpl: f, db, now: T0 + BALANCE_CHECK_EVERY_MS - 60_000 });
  await checkOpenRouterBalance({ env: ENV, fetchImpl: f, db, now: T0 + BALANCE_CHECK_EVERY_MS + 60_000 });
  assert.equal(f.calls.filter((c) => c.url.startsWith('https://openrouter.ai')).length, 2);
});

test('without the owner number or the OpenRouter key, the balance is not asked', async () => {
  for (const env of [{ ...ENV, OWNER_WHATSAPP_NUMBER: '' }, { ...ENV, OPENROUTER_API_KEY: '' }]) {
    resetOwnerAlertMemory();
    const f = fakeFetch(keyAnswer({ limit: 10, limit_remaining: 0 }));
    await checkOpenRouterBalance({ env, fetchImpl: f, db: fakeDb(), now: T0 });
    assert.equal(f.calls.length, 0);
  }
});
