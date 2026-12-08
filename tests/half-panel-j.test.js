const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

const { halfPanelSize } = loadTsModule('src/lib/cutting/half-panel.ts');
const { handleHalfProfiles, planHandleSides } = loadTsModule('src/lib/cutting/handle-panel.ts');

test('J panel: horizontal halves the typed height, vertical the typed width', () => {
  const j = { height: 278, width: 208, kerf: 0, hasHandleProfile: true };
  assert.deepEqual(halfPanelSize(j, 'horizontal'), { height: 139, width: 208 });
  assert.deepEqual(halfPanelSize(j, 'vertical'), { height: 278, width: 104 });
});

test('J panel typed lying down is not turned: the typed height stays the profile side', () => {
  const j = { height: 208, width: 278, kerf: 0, hasHandleProfile: true };
  assert.deepEqual(halfPanelSize(j, 'horizontal'), { height: 104, width: 278 });
  assert.deepEqual(halfPanelSize(j, 'vertical'), { height: 208, width: 139 });
});

test('J panel: the blade is taken off before halving', () => {
  const j = { height: 278, width: 208, kerf: 0.4, hasHandleProfile: true };
  assert.deepEqual(halfPanelSize(j, 'horizontal'), { height: 138.8, width: 208 });
  assert.deepEqual(halfPanelSize(j, 'vertical'), { height: 278, width: 103.8 });
});

test('without hasHandleProfile a panel typed lying down is still read standing up', () => {
  const plain = { height: 208, width: 278, kerf: 0 };
  assert.deepEqual(halfPanelSize(plain, 'vertical'), { height: 104, width: 278 });
  assert.deepEqual(halfPanelSize(plain, 'horizontal'), { height: 208, width: 139 });
  assert.deepEqual(halfPanelSize({ ...plain, hasHandleProfile: false }, 'vertical'), { height: 104, width: 278 });
});

test('handleHalfProfiles: horizontal keeps both profiles, vertical only the left one', () => {
  assert.equal(handleHalfProfiles('horizontal'), 'both');
  assert.equal(handleHalfProfiles('vertical'), 'left');
});

test('planHandleSides: no profile width and no handle piece means no sides', () => {
  const plain = { placedPieces: [{ sheetIndex: 1 }, { sheetIndex: 2 }] };
  assert.deepEqual(planHandleSides(plain, 1), []);
  assert.deepEqual(planHandleSides(plain, 2), []);
});

test('planHandleSides: a J plan without half panel has both sides on every sheet', () => {
  const j = { handleProfileWidth: 3, placedPieces: [{ sheetIndex: 1 }, { sheetIndex: 2 }, { sheetIndex: 3 }] };
  for (const index of [1, 2, 3]) assert.deepEqual(planHandleSides(j, index), ['left', 'right']);
  assert.deepEqual(planHandleSides({ ...j, halfPanel: null }, 3), ['left', 'right']);
});

test('planHandleSides: a vertical half keeps only the left profile, on its own sheet only', () => {
  const j = {
    handleProfileWidth: 3,
    halfPanel: { sheetIndex: 3, cut: 'vertical' },
    placedPieces: [{ sheetIndex: 2 }, { sheetIndex: 3 }],
  };
  assert.deepEqual(planHandleSides(j, 3), ['left']);
  assert.deepEqual(planHandleSides(j, 2), ['left', 'right']);
});

test('planHandleSides: a horizontal half keeps both profiles', () => {
  const j = {
    handleProfileWidth: 3,
    halfPanel: { sheetIndex: 3, cut: 'horizontal' },
    placedPieces: [{ sheetIndex: 2 }, { sheetIndex: 3 }],
  };
  assert.deepEqual(planHandleSides(j, 3), ['left', 'right']);
});

test('planHandleSides: an old plan has sides only on sheets with a handle piece', () => {
  const old = { placedPieces: [{ sheetIndex: 1, handleSide: 'left' }, { sheetIndex: 2 }] };
  assert.deepEqual(planHandleSides(old, 1), ['left', 'right']);
  assert.deepEqual(planHandleSides(old, 2), []);
});
