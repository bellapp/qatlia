const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

const ROOT = path.resolve(__dirname, '..');
const load = (rel) => loadTsModule(path.join(ROOT, rel));
const { piecesFromCarcasses, proposalText } = load('src/lib/whatsapp/drawing-pieces.ts');
const { edgesFromCounts } = load('src/lib/pieces/edge-marks.ts');
const { looksLikeMeasurements } = load('src/lib/whatsapp/router.ts');

const sizes = (pieces) => pieces.map(({ height, width, quantity }) => [height, width, quantity]);
const ONE = { height: 80, width: 60, depth: 56, dividers: 0, shelves: 1, doors: 1 };

// The owner's rules, 11/12/2026: 18 mm, sides full height, top and bottom between them,
// shelves 2 cm less deep, overlay doors 3 mm smaller, no back panel.
test('one carcass: sides, top and bottom, a shelf, a door', () => {
  const p = piecesFromCarcasses([ONE], 'ar');
  assert.deepEqual(sizes(p), [[80, 56, 2], [56.4, 56, 2], [56.4, 54, 1], [79.7, 59.7, 1]]);
  assert.deepEqual(p[0].edges, edgesFromCounts(1, 0));
  assert.deepEqual(p[1].edges, edgesFromCounts(1, 0));
  assert.deepEqual(p[2].edges, edgesFromCounts(1, 0));
  assert.deepEqual(p[3].edges, edgesFromCounts(2, 2));
  assert.deepEqual(p.map((x) => x.name), ['الجناب', 'الفوق والتحت', 'رف', 'باب']);
});

test('a 240 wardrobe in 3 cases is one carcass with 2 dividers', () => {
  const q = piecesFromCarcasses([{ height: 200, width: 240, depth: 60, dividers: 2, shelves: 3, doors: 6 }], 'fr');
  assert.deepEqual(sizes(q), [[200, 60, 2], [236.4, 60, 2], [196.4, 60, 2], [77.6, 58, 3], [199.7, 39.7, 6]]);
  assert.deepEqual(q.map((x) => x.name), ['côtés', 'dessus et dessous', 'séparations', 'étagère', 'porte']);
  assert.deepEqual(q[2].edges, edgesFromCounts(1, 0));
});

test('identical carcasses add up; no shelf, door or divider gives no line', () => {
  const box = { height: 72, width: 40, depth: 56, dividers: 0, shelves: 0, doors: 0 };
  const r = piecesFromCarcasses([box, box], 'ar');
  assert.deepEqual(sizes(r), [[72, 56, 4], [36.4, 56, 4]]);
});

test('the proposal shows the rules, one line per piece, and asks', () => {
  const p = piecesFromCarcasses([ONE], 'ar');
  const t = proposalText([ONE], p, 'ar');
  assert.match(t, /18 مم/);
  assert.match(t, /بلا ظهر/);
  assert.match(t, /صندوق 1 — 80x60x56/);
  assert.match(t, /80x56x2 \(الجناب/);
  assert.match(t, /79\.7x59\.7x1 \(باب/);
  assert.match(t, /واش صحيح/);
  assert.doesNotMatch(t, /البياسات|كريدي/);
  const fr = proposalText([ONE], piecesFromCarcasses([ONE], 'fr'), 'fr');
  assert.match(fr, /18 mm/);
  assert.match(fr, /sans fond/);
  assert.match(fr, /C'est bon \?/);
  assert.ok(looksLikeMeasurements(p.map((x) => `${x.height}x${x.width}x${x.quantity}`).join('\n')));
});

// Final review 11/12/2026: a carcass whose rules give a piece of 0 cm or less
// (too narrow for its dividers, too shallow for a shelf) is left out, never shown.
test('a carcass that gives a piece of 0 cm or less is left out', () => {
  const narrow = { height: 80, width: 10, depth: 56, dividers: 5, shelves: 1, doors: 0 };
  const shallow = { height: 80, width: 60, depth: 1.5, dividers: 0, shelves: 1, doors: 0 };
  assert.deepEqual(piecesFromCarcasses([narrow, shallow], 'ar'), []);
  assert.deepEqual(sizes(piecesFromCarcasses([narrow, ONE], 'ar')), sizes(piecesFromCarcasses([ONE], 'ar')));
});

// WhatsApp caps a text with reply buttons at 1024 characters.
test('PROPOSAL_MAX_CHARS stays under the WhatsApp buttons body cap', () => {
  const { PROPOSAL_MAX_CHARS } = load('src/lib/whatsapp/drawing-pieces.ts');
  assert.ok(PROPOSAL_MAX_CHARS <= 1024);
});
