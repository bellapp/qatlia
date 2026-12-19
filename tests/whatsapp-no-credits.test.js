const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// An empty balance is said once per number and 10 minutes (spec
// 2026-12-19-whatsapp-comptes): an album of four photos sent at zero gets one
// « recharge » text, not four. The claim is a unique wamid, like the
// « already read » answer (photo.ts claimAlready).

const state = {};
function reset() {
  Object.assign(state, { count: 0, countError: null, claims: new Set(), claimCalls: [], delivered: [] });
}
reset();

stubModule('@/lib/whatsapp/store', {
  countBotMessages: async (db, waId, kind, since) => {
    if (state.countError) throw state.countError;
    return kind === 'no_credits' ? state.count : 0;
  },
  recordOutbound: async (db, row) => {
    state.claimCalls.push(row);
    if (state.claims.has(row.wamid)) return false;
    state.claims.add(row.wamid);
    return true;
  },
});

const { sayNoCredits, NO_CREDITS_COOLDOWN_MS } = loadTsModule('src/lib/whatsapp/no-credits.ts');
const { ACCOUNT_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');

const WA = '212600000001';
const NOW = new Date('2026-12-19T12:00:00Z');
const deliver = async (text, kind) => {
  state.delivered.push({ text, kind });
  return true;
};

test('the empty balance is said once for photos sent together', async () => {
  reset();
  await Promise.all([1, 2, 3, 4].map(() => sayNoCredits({}, WA, 'ar', NOW, deliver)));
  assert.deepEqual(state.delivered, [{ text: ACCOUNT_COPY.noCredits.ar, kind: 'no_credits' }]);
  assert.equal(state.claimCalls[0].kind, 'no_credits_claim');
  assert.equal(state.claimCalls[0].body, null);
});

test('not said again within 10 minutes of the last one', async () => {
  reset();
  state.count = 1;
  await sayNoCredits({}, WA, 'fr', NOW, deliver);
  assert.equal(state.delivered.length, 0);
  assert.equal(NO_CREDITS_COOLDOWN_MS, 10 * 60 * 1000);
});

test('a failing lookup still says it: a short text rather than silence', async () => {
  reset();
  state.countError = new Error('db down');
  await sayNoCredits({}, WA, 'fr', NOW, deliver);
  assert.deepEqual(state.delivered, [{ text: ACCOUNT_COPY.noCredits.fr, kind: 'no_credits' }]);
});

test('a send that throws is caught', async () => {
  reset();
  await sayNoCredits({}, WA, 'fr', NOW, async () => {
    throw new Error('network');
  });
});
