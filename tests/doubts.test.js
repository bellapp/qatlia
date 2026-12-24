const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loadTsModule } = require('./helpers/load-ts-module');
const { loadComponentModule } = require('./helpers/render-component');

// Owner, 24/12/2026: colour in yellow the values the model is not sure of, so that the
// artisan checks them quickly on the paper. In doubt = a second, small model reads otherwise.

const { doubtfulFields, lostCommaFields, toDoubts, withoutDoubts } = loadTsModule('src/lib/vision/doubts.ts');
const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
const { OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
const line = (height, width, quantity, edges) => ({ height, width, quantity, ...(edges ? { edges } : {}) });

test('the fields the check reads otherwise are in doubt, the others are not', () => {
  const read = [line(195, 120.5, 2), line(60, 40, 1), line(173.5, 30, 4, { left: true, right: true })];
  const check = [line(19.5, 120.5, 2), line(60, 40, 1), line(73.5, 30, 8, { left: true })];
  assert.deepEqual(doubtfulFields(read, check), [['height'], [], ['height', 'quantity', 'edges']]);
});

test('sizes are compared to the millimetre, as the atelier shows them', () => {
  assert.deepEqual(doubtfulFields([line(35.3, 13, 4)], [line(35.33, 13, 4)]), [[]]);
  assert.deepEqual(doubtfulFields([line(35.3, 13, 4)], [line(35.4, 13, 4)]), [['height']]);
});

test('which side an edge is on is not read from the sheet: only how many run along each measure', () => {
  assert.deepEqual(doubtfulFields([line(50, 40, 1, { left: true })], [line(50, 40, 1, { right: true })]), [[]]);
  assert.deepEqual(doubtfulFields([line(50, 40, 1, { left: true })], [line(50, 40, 1, { top: true })]), [['edges']]);
});

test('the check may read a sheet in two columns in another order', () => {
  const read = [line(10, 20, 1), line(30, 40, 2), line(50, 60, 3)];
  assert.deepEqual(doubtfulFields(read, [read[2], read[0], line(30, 45, 2)]), [[], ['width'], []]);
});

test('a line the check does not have, or an empty check, raises no doubt', () => {
  assert.deepEqual(doubtfulFields([line(10, 20, 1), line(200, 90, 7, { left: true, top: true })], [line(10, 20, 1)]), [[], []]);
  assert.deepEqual(doubtfulFields([line(10, 20, 1)], []), [[]]);
  assert.deepEqual(doubtfulFields([], [line(10, 20, 1)]), []);
});

test('a size that may have lost its comma is in doubt, whatever the check reads', () => {
  // Sheet 21: « 19:5 » read 195 by both models. 205 is there twice, 120 and 170 end in 0.
  const read = [line(205, 33, 1), line(120, 30, 3), line(205, 7, 4), line(7, 170, 2), line(195, 120.5, 2), line(98.9, 30, 4)];
  assert.deepEqual(lostCommaFields(read), [[], [], [], [], ['height'], []]);
  assert.deepEqual(lostCommaFields([line(195, 60, 2), line(60, 40, 1)]), [[], []], 'no comma on this sheet: nothing says one was lost');
  assert.deepEqual(lostCommaFields([]), []);
});

test('doubts from the network or a saved project are checked, and go once looked at', () => {
  assert.deepEqual(toDoubts(['edges', 'height', 'height', 'x', 3]), ['height', 'edges']);
  for (const none of [undefined, null, 'height', [], ['x'], {}]) assert.equal(toDoubts(none), undefined);
  const piece = { id: 'a', doubts: ['height', 'edges'] };
  assert.deepEqual(withoutDoubts(piece, ['height']), { id: 'a', doubts: ['edges'] });
  assert.deepEqual(withoutDoubts(piece), { id: 'a' });
  assert.equal(withoutDoubts(piece, ['width']), piece, 'nothing to change: the same piece');
});

test('a doubt changes neither the plan nor what makes it outdated', () => {
  const piece = { id: 'a', name: 'A', height: 60, width: 40, quantity: 2 };
  const inputs = { sheets: [{ height: 280, width: 207, kerf: 0.3 }], options: {}, cutMode: '2d' };
  const doubtful = { ...piece, doubts: ['height'] };
  assert.equal(planInputsKey({ ...inputs, pieces: [doubtful] }), planInputsKey({ ...inputs, pieces: [piece] }));
  assert.equal(OptimizeSchema.safeParse({ sheet: { height: 280, width: 207 }, pieces: [doubtful] }).success, true);
});

test('a project is saved without its doubts: the admin counts a job by its list', () => {
  const source = fs.readFileSync(path.resolve('src/app/(site)/atelier/page.tsx'), 'utf8');
  const start = source.indexOf('const persistProject = async (');
  assert.ok(start > 0);
  assert.match(source.slice(start, source.indexOf('\n  };', start)), /pieces: pieces\.map\(\(piece\) => withoutDoubts\(piece\)\)/);
});

for (const locale of ['fr', 'en', 'ar']) {
  test(`${locale}: only the doubtful values are marked, with one line that says why`, () => {
    const { PiecesManager } = loadComponentModule('src/components/PiecesManager.tsx', locale);
    const render = (pieces) => renderToStaticMarkup(React.createElement(PiecesManager, { pieces, onUpdatePieces: () => {}, defaultMaterial: 'mdf', displayUnit: 'cm' }));
    const pieces = [
      { id: 'a', name: 'A', height: 195, width: 120.5, quantity: 2, doubts: ['height', 'edges'] },
      { id: 'b', name: 'B', height: 50, width: 40, quantity: 1, doubts: ['quantity'] },
      { id: 'c', name: 'C', height: 70, width: 30, quantity: 1 },
    ];
    const html = render(pieces);
    assert.deepEqual([...html.matchAll(/data-doubt="(\w+)"/g)].map((match) => match[1]), ['height', 'edges', 'quantity']);
    assert.match(html, /data-testid="pieces-doubts"[\s\S]*?3/);
    assert.doesNotMatch(html, /pieces\.doubts/, 'every text is translated');
    assert.doesNotMatch(render(pieces.map((piece) => withoutDoubts(piece))), /data-doubt|pieces-doubts/, 'nothing more on a list without a doubt');
  });
}
