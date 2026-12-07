const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

const { OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
const { OPTIONS_DEFAULTS } = loadTsModule('src/lib/cutting/binpacking.ts');

const base = { sheet: { width: 208, height: 278 }, pieces: [{ width: 50, height: 100 }] };

test('the API takes the two cuts and refuses anything else', () => {
  assert.equal(OptimizeSchema.parse({ ...base, options: { halfLastPanel: 'vertical' } }).options.halfLastPanel, 'vertical');
  assert.equal(OptimizeSchema.parse({ ...base, options: { halfLastPanel: 'horizontal' } }).options.halfLastPanel, 'horizontal');
  assert.equal(OptimizeSchema.safeParse({ ...base, options: { halfLastPanel: 'diagonal' } }).success, false);
});

test('a client cannot mark a stock panel as a half', () => {
  assert.equal('half' in OptimizeSchema.parse({ ...base, sheet: { ...base.sheet, half: 'vertical' } }).sheet, false);
});

const inputs = (options) => ({
  pieces: [{ height: 100, width: 50, quantity: 1 }],
  sheets: [{ height: 278, width: 208, kerf: 0 }],
  options: { ...OPTIONS_DEFAULTS, ...options },
  cutMode: '2d',
});

// Captured by running planInputsKey(inputs({})) on plan-inputs.ts BEFORE the option existed.
const KEY_BEFORE = 't5hk26qlih47';

test('the plan key changes with the box and with the cut, and not for a project without it', () => {
  const none = planInputsKey(inputs({}));
  assert.equal(planInputsKey(inputs({ halfLastPanel: undefined })), none);
  assert.notEqual(planInputsKey(inputs({ halfLastPanel: 'vertical' })), none);
  assert.notEqual(planInputsKey(inputs({ halfLastPanel: 'vertical' })), planInputsKey(inputs({ halfLastPanel: 'horizontal' })));
});

test('the key of a project saved before the option is the one it had', () => {
  assert.equal(planInputsKey(inputs({})), KEY_BEFORE);
});
