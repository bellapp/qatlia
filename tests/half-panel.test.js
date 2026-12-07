const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

const { halfPanelSize, halfPanelPrice, panelCount, isHalfCut } = loadTsModule('src/lib/cutting/half-panel.ts');

test('vertical keeps the long side, horizontal the short one', () => {
  assert.deepEqual(halfPanelSize({ height: 278, width: 208, kerf: 0 }, 'vertical'), { height: 278, width: 104 });
  assert.deepEqual(halfPanelSize({ height: 278, width: 208, kerf: 0 }, 'horizontal'), { height: 139, width: 208 });
});

test('a panel typed lying down is read standing up', () => {
  assert.deepEqual(halfPanelSize({ height: 208, width: 278, kerf: 0 }, 'vertical'), { height: 104, width: 278 });
  assert.deepEqual(halfPanelSize({ height: 208, width: 278, kerf: 0 }, 'horizontal'), { height: 208, width: 139 });
});

test('the blade is taken off before halving, to 0.01 cm', () => {
  assert.deepEqual(halfPanelSize({ height: 278, width: 208, kerf: 0.3 }, 'vertical'), { height: 278, width: 103.85 });
  assert.deepEqual(halfPanelSize({ height: 278, width: 208, kerf: 0.3 }, 'horizontal'), { height: 138.85, width: 208 });
});

test('a square panel: vertical halves the width, horizontal the height', () => {
  assert.deepEqual(halfPanelSize({ height: 200, width: 200 }, 'vertical'), { height: 200, width: 100 });
  assert.deepEqual(halfPanelSize({ height: 200, width: 200 }, 'horizontal'), { height: 100, width: 200 });
});

test('the half costs half the panel, to the cent, half up', () => {
  assert.equal(halfPanelPrice(450), 225);
  assert.equal(halfPanelPrice(333.33), 166.67);
  assert.equal(halfPanelPrice(0), 0);
});

test('the count shown: whole panels plus the half', () => {
  assert.deepEqual(panelCount(4, true), { whole: 3, half: true });
  assert.deepEqual(panelCount(1, true), { whole: 0, half: true });
  assert.deepEqual(panelCount(4, false), { whole: 4, half: false });
  assert.deepEqual(panelCount(0, true), { whole: 0, half: false });
});

test('only the two cuts are cuts', () => {
  assert.equal(isHalfCut('vertical'), true);
  assert.equal(isHalfCut('horizontal'), true);
  assert.equal(isHalfCut('diagonal'), false);
  assert.equal(isHalfCut(true), false);
});
