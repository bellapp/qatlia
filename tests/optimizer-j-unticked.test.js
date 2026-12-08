const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { CASES } = require('./fixtures/optimizer-j-unticked-cases');
const SNAPSHOT = require('./fixtures/optimizer-j-unticked-before.json');

// The « demi-panneau » box unticked on a J panel: the plan, its price and its
// cuts are exactly those computed before the J half panel existed.

const ROOT = path.resolve(__dirname, '..');
const { optimizeCutting2D } = loadTsModule(path.join(ROOT, 'src/lib/cutting/binpacking.ts'));

test('J plans, box unticked: same as before the J half panel', () => {
  assert.equal(SNAPSHOT.cases.length, CASES.length);
  assert.ok(CASES.length >= 8);
  CASES.forEach((c, n) => {
    assert.equal(SNAPSHOT.cases[n].name, c.name);
    const result = JSON.parse(JSON.stringify(optimizeCutting2D(c.pieces, [c.sheet], c.options)));
    assert.deepEqual(result, SNAPSHOT.cases[n].result, c.name);
  });
});

test('the J unticked cases cover extra sheets, unplaced pieces and both kerfs and margins', () => {
  const results = SNAPSHOT.cases.map((c) => c.result);
  assert.ok(results.every((r) => r.handleProfileWidth === 3));
  assert.ok(results.some((r) => r.sheetsUsed >= 3), 'a plan spilling onto extra sheets');
  assert.ok(results.some((r) => r.unplacedPieces.some((p) => p.unplacedReasonCode === 'handle_both_sides')));
  assert.ok(results.some((r) => r.unplacedPieces.some((p) => p.unplacedReasonCode === 'no_matching_stock')));
  assert.ok(results.every((r) => !('halfPanel' in r)));
});
