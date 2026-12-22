const test = require('node:test');
const assert = require('node:assert/strict');
const { toLine, scoreSheet } = require('../scripts/lib/vision-score');

// The customer's sheet of 22/12/2026: 13,5 read 23.1, then 73.5. The last
// digit of line 3 was written over, 13 and 15 are both accepted.
const SHEET = [
  [13.5, 27.8, 4, 2, 2],
  [65, 51.4, 1, 2, 2],
  [85, [13, 15], 1, 1, 2],
  [85, 13, 1, 1, 2],
  [28.4, 13, 3, 2, 2],
  [61.4, 13, 2, 1, 2],
];
const RIGHT = SHEET.map((line) => line.map((value) => (Array.isArray(value) ? value[0] : value)));

test('a right read is perfect, and either accepted value counts', () => {
  assert.equal(scoreSheet(SHEET, RIGHT).perfect, true);
  const fifteen = RIGHT.map((line) => [...line]);
  fifteen[2][1] = 15;
  assert.equal(scoreSheet(SHEET, fifteen).perfect, true);
});

test('the list the customer received: one wrong size, two lines with a missing edge', () => {
  const received = RIGHT.map((line) => [...line]);
  received[0][0] = 23.1;
  received[1][4] = 1;
  received[4][3] = 1;
  const score = scoreSheet(SHEET, received);
  assert.equal(score.right, 3);
  assert.equal(score.wrongSize, 1);
  assert.equal(score.wrongEdges, 2);
  assert.equal(score.perfect, false);
});

test('a skipped line is one missing line, the lines after it stay right', () => {
  const score = scoreSheet(SHEET, RIGHT.filter((_, i) => i !== 1));
  assert.equal(score.missing, 1);
  assert.equal(score.right, 5);
});

test('a sheet in two columns read across is as right as read down', () => {
  const across = [0, 3, 1, 4, 2, 5].map((i) => RIGHT[i]);
  assert.equal(scoreSheet(SHEET, across).perfect, true);
});

test('an invented line is an extra, and the sheet is not perfect', () => {
  const score = scoreSheet(SHEET, [...RIGHT, [200, 60, 1, 0, 0]]);
  assert.equal(score.extra, 1);
  assert.equal(score.right, 6);
  assert.equal(score.perfect, false);
});

test('a failed read misses every line', () => {
  assert.equal(scoreSheet(SHEET, null).missing, 6);
});

test('a piece becomes a line, its sides counted along each dimension', () => {
  assert.deepEqual(
    toLine({ height: 85, width: 13, quantity: 1, edges: { left: true, right: false, top: true, bottom: true } }),
    [85, 13, 1, 1, 2],
  );
  assert.deepEqual(toLine({ height: 85, width: 13, quantity: 1 }), [85, 13, 1, 0, 0]);
});
