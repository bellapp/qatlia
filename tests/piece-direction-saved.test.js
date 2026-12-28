const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Sens des pièces » travels with the job: the API accepts it, a plan made in
// another direction is another plan, and a saved project gives its own back.

const { OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
const { restoredOptions } = loadTsModule('src/lib/projects/restore.ts');

const PIECES = [{ id: 'a', name: 'A', height: 100, width: 40, quantity: 2 }];
const SHEETS = [{ id: 's0', height: 278, width: 208, kerf: 0.3, margin: 0, grainDirection: false }];
const BASE = { kerfWidth: 3, optimizationPriority: 'linear_guillotine' };

test('the API accepts both directions and refuses any other', () => {
  const parse = (pieceDirection) => OptimizeSchema.safeParse({ sheets: SHEETS, pieces: PIECES, options: { ...BASE, pieceDirection } });
  for (const direction of ['vertical', 'horizontal']) {
    const parsed = parse(direction);
    assert.equal(parsed.success, true);
    assert.equal(parsed.data.options.pieceDirection, direction);
  }
  assert.equal(parse('diagonal').success, false);
});

test('the plan key changes with the direction, and only then', () => {
  const key = (options) => planInputsKey({ pieces: PIECES, sheets: SHEETS, options: { ...BASE, ...options }, cutMode: '2d' });
  const plain = key({});
  assert.equal(key({ pieceDirection: undefined }), plain);
  assert.equal(new Set([plain, key({ pieceDirection: 'vertical' }), key({ pieceDirection: 'horizontal' })]).size, 3);
});

test('a saved project gives its own direction back, never the one on screen', () => {
  const current = { ...BASE, pieceDirection: 'vertical' };
  assert.equal(restoredOptions(current, { kerfWidth: 4, pieceDirection: 'horizontal' }).pieceDirection, 'horizontal');
  for (const saved of [{ kerfWidth: 4 }, { pieceDirection: null }, { pieceDirection: 'diagonal' }, { pieceDirection: ['vertical'] }]) {
    assert.equal('pieceDirection' in restoredOptions(current, saved), false, JSON.stringify(saved));
  }
  const both = restoredOptions(current, { pieceDirection: 'vertical', halfLastPanel: 'horizontal' });
  assert.deepEqual([both.pieceDirection, both.halfLastPanel], ['vertical', 'horizontal']);
});
