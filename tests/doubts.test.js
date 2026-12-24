const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loadTsModule } = require('./helpers/load-ts-module');
const { loadComponentModule } = require('./helpers/render-component');

// Owner, 24/12/2026: colour in yellow the values that may be wrong, so that the artisan checks
// them quickly on the paper; not too many. In doubt = a size that may have lost its comma.

const { lostCommaFields, toDoubts, withoutDoubts } = loadTsModule('src/lib/vision/doubts.ts');
const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
const { OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
const line = (height, width) => ({ height, width });

test('a size that may have lost its comma is in doubt, the others are not', () => {
  // The owner's sheet: « 19:5 » read 195. 205 is there twice, 120 and 170 end in 0.
  const read = [line(205, 33), line(120, 30), line(205, 7), line(7, 170), line(195, 120.5), line(98.9, 30)];
  assert.deepEqual(lostCommaFields(read), [[], [], [], [], ['height'], []]);
  assert.deepEqual(lostCommaFields([line(60, 108), line(65.5, 49)]), [['width'], []]);
  assert.deepEqual(lostCommaFields([line(195, 60), line(60, 40)]), [[], []], 'no comma on this sheet: nothing says one was lost');
  assert.deepEqual(lostCommaFields([]), []);
});

test('doubts from the network or a kept draft are checked, and go once looked at', () => {
  assert.deepEqual(toDoubts(['width', 'height', 'height', 'edges', 3]), ['height', 'width']);
  for (const none of [undefined, null, 'height', [], ['x'], {}]) assert.equal(toDoubts(none), undefined);
  const piece = { id: 'a', doubts: ['height', 'width'] };
  assert.deepEqual(withoutDoubts(piece, ['height']), { id: 'a', doubts: ['width'] });
  assert.deepEqual(withoutDoubts(piece), { id: 'a' });
  const other = { id: 'b', doubts: ['height'] };
  assert.equal(withoutDoubts(other, ['width']), other, 'nothing to change: the same piece');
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
  test(`${locale}: only the doubtful sizes are marked, with one line that says why`, () => {
    const { PiecesManager } = loadComponentModule('src/components/PiecesManager.tsx', locale);
    const render = (pieces) => renderToStaticMarkup(React.createElement(PiecesManager, { pieces, onUpdatePieces: () => {}, defaultMaterial: 'mdf', displayUnit: 'cm' }));
    const pieces = [
      { id: 'a', name: 'A', height: 195, width: 120.5, quantity: 2, doubts: ['height'] },
      { id: 'b', name: 'B', height: 50, width: 108, quantity: 1, doubts: ['width'] },
      { id: 'c', name: 'C', height: 70, width: 30, quantity: 1 },
    ];
    const html = render(pieces);
    assert.deepEqual([...html.matchAll(/data-doubt="(\w+)"/g)].map((match) => match[1]), ['height', 'width']);
    assert.match(html, /data-testid="pieces-doubts"[\s\S]*?2/);
    assert.doesNotMatch(html, /pieces\.doubts/, 'every text is translated');
    assert.doesNotMatch(render(pieces.map((piece) => withoutDoubts(piece))), /data-doubt|pieces-doubts/, 'nothing more on a list without a doubt');
  });
}
