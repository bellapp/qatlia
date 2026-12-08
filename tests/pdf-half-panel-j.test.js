const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');

// Half panel on a J (handle) panel (spec 2026-12-07) in the cut-plan PDF: the
// half page draws the profiles the half keeps (a vertical half one, at left; a
// horizontal half two, at the half's own size) and names the sheet « J · Demi-panneau ».
// Unticked, a J PDF stays exactly what it was.

const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');
const { buildPdfPayload } = loadTsModule('src/lib/pdf-payload.ts');

const OPTIONS = { considerMaterial: false, grainDirection: false };
const J = { id: 'j', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true, handleProfileWidth: 3 };
const PLAIN = { id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1 };
// Four per sheet (two bands of two): 14 doors fill three sheets and half of a fourth.
const doors = (quantity) => [{ id: 'door', name: 'Porte', height: 100, width: 139, quantity, material: 'mdf' }];

const BEFORE = require(path.join(__dirname, 'fixtures', 'pdf-half-panel-j-unticked-before.json'));

const MM_PT = 72 / 25.4;
const MENTION_FR = 'Panneau à poignée J';
const MENTION_EN = 'J-handle panel';

function planOf(sheet, pieces, half) {
  return optimizeCutting2D(pieces, [sheet], { ...OPTIONS, ...(half ? { halfLastPanel: half } : {}) });
}

function payload(sheet, pieces, result, locale = 'fr') {
  // Through JSON, like the browser sends it.
  return JSON.parse(JSON.stringify(buildPdfPayload('Test', sheet, pieces, result, 'cm', locale)));
}

function routeWith(t) {
  t.after(restoreStubs);
  stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => null });
  return loadTsModule('src/app/api/export-pdf/route.ts').POST;
}

async function rawOf(POST, body) {
  const res = await POST(
    new Request('http://localhost/api/export-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
  assert.equal(res.status, 200);
  return Buffer.from(await res.arrayBuffer()).toString('latin1');
}

/** Every text run of the PDF, in drawing order; the day's date is masked. */
function textRuns(raw) {
  return [...raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\d{2}\/\d{2}\/\d{4}/g, 'DATE'));
}

/** Every text run, Latin (between parentheses) or Arabic (hex glyphs), in drawing order. */
function anyRuns(raw) {
  return [...raw.matchAll(/(\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f]+>) Tj/g)].map((m) => m[1]);
}

/**
 * The profile bands drawn, in drawing order, as { x, width } in points. A band is
 * a filled rectangle wider than a piece's handle strip: 3 cm against 1,2 cm at
 * the same scale, so at least 4.5 pt when the strip is 4.01 pt (the half at its
 * largest scale in these plans).
 */
function bands(raw) {
  return [...raw.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re\nf\n/g)]
    .map((m) => ({ x: Number(m[1]), width: Number(m[3]) }))
    .filter((r) => r.width > 4.5);
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 0.05, `${label}: ${actual} is not ${expected}`);
}

test('the J plans of the fixture end with a half panel', () => {
  const vertical = planOf(J, doors(15), 'vertical');
  assert.deepEqual(vertical.halfPanel, { sheetIndex: 3, width: 104, height: 278, cut: 'vertical' });
  const horizontal = planOf(J, doors(14), 'horizontal');
  assert.deepEqual(horizontal.halfPanel, { sheetIndex: 3, width: 208, height: 139, cut: 'horizontal' });
  assert.equal(vertical.handleProfileWidth, 3);
});

test('a vertical J half: one profile at left on the half page, two on the whole-panel page', async (t) => {
  const POST = routeWith(t);
  const pieces = doors(15);
  const raw = await rawOf(POST, payload(J, pieces, planOf(J, pieces, 'vertical')));
  const found = bands(raw);
  // Whole-panel page: left and right band (3 cm at scale 0.59); half page: left only.
  assert.equal(found.length, 3, 'two bands on the whole page, one on the half page');
  const [left, right, halfLeft] = found;
  near(left.x, 14 * MM_PT, 'whole page, left band');
  assert.ok(right.x > left.x + 200, 'whole page, right band far from the left one');
  near(halfLeft.x, 14 * MM_PT, 'half page, its only band, at left');
  near(halfLeft.width, left.width, 'same scale, same band width');
});

test('a horizontal J half: two profiles on the half page, at the half\'s own size', async (t) => {
  const POST = routeWith(t);
  const pieces = doors(14);
  const raw = await rawOf(POST, payload(J, pieces, planOf(J, pieces, 'horizontal')));
  const found = bands(raw);
  assert.equal(found.length, 4, 'two bands on each page');
  const [, , halfLeft, halfRight] = found;
  // The half is 208 x 139 cm: scale = min(269 / 208, 164 / 139) mm per cm.
  const scale = Math.min(269 / 208, 164 / 139);
  const bandW = 3 * scale * MM_PT;
  near(halfLeft.x, 14 * MM_PT, 'half page, left band');
  near(halfLeft.width, bandW, 'half page, left band width');
  near(halfRight.width, bandW, 'half page, right band width');
  near(halfRight.x, (14 + 208 * scale) * MM_PT - bandW, 'half page, right band at the half\'s own right edge');
});

test('the half page of a J plan is named with the J mention and « Demi-panneau », in fr and en', async (t) => {
  const POST = routeWith(t);
  const pieces = doors(15);
  const result = planOf(J, pieces, 'vertical');
  const fr = textRuns(await rawOf(POST, payload(J, pieces, result, 'fr')));
  assert.equal(fr.filter((run) => run === `${MENTION_FR} · Demi-panneau`).length, 1, 'the half page, on one line');
  assert.equal(fr.filter((run) => run === MENTION_FR).length, 1, 'the whole-panel page keeps the J mention alone');
  const en = textRuns(await rawOf(POST, payload(J, pieces, result, 'en')));
  assert.equal(en.filter((run) => run === `${MENTION_EN} · Half panel`).length, 1);
  assert.equal(en.filter((run) => run === MENTION_EN).length, 1);
});

test('a horizontal J half carries the same two names', async (t) => {
  const POST = routeWith(t);
  const pieces = doors(14);
  const fr = textRuns(await rawOf(POST, payload(J, pieces, planOf(J, pieces, 'horizontal'), 'fr')));
  assert.equal(fr.filter((run) => run === `${MENTION_FR} · Demi-panneau`).length, 1);
});

test('in Arabic the half page draws the half name, a dot, the Latin J and the J mention, laid out right to left', async (t) => {
  const POST = routeWith(t);
  const pieces = doors(15);
  const half = anyRuns(await rawOf(POST, payload(J, pieces, planOf(J, pieces, 'vertical'), 'ar')));
  const jRuns = half.map((run, index) => (run === '(J)' ? index : -1)).filter((index) => index >= 0);
  assert.equal(jRuns.length, 2, 'one Latin J run on each of the two pages');
  const [, onHalfPage] = jRuns;
  // Left to right on the half page: half name, dot, J, space, the rest of the J mention.
  assert.ok(half[onHalfPage - 2].startsWith('<'), 'the Arabic half name is drawn first (leftmost)');
  assert.equal(half[onHalfPage - 1], '( \xb7 )');
  assert.equal(half[onHalfPage + 1], '( )');
  assert.ok(half[onHalfPage + 2].startsWith('<'), 'then the Arabic J mention');
  // The whole-panel page is the J mention alone: its J is not preceded by the dot.
  const [onWholePage] = jRuns;
  assert.notEqual(half[onWholePage - 1], '( \xb7 )');
});

test('a plain half keeps « Demi-panneau » alone, a whole J panel keeps the J mention alone', async (t) => {
  const POST = routeWith(t);
  const plainPieces = [{ id: 'full', height: 278, width: 208, quantity: 3 }, { id: 'a', height: 230, width: 50, quantity: 2 }];
  const plainRuns = textRuns(await rawOf(POST, payload(PLAIN, plainPieces, planOf(PLAIN, plainPieces, 'vertical'))));
  assert.ok(plainRuns.includes('Demi-panneau'));
  assert.ok(!plainRuns.some((run) => run.includes('poignée')));
  assert.equal(bands(await rawOf(POST, payload(PLAIN, plainPieces, planOf(PLAIN, plainPieces, 'vertical')))).length, 0, 'no profile on a plain panel');

  const pieces = doors(14);
  const wholeRuns = textRuns(await rawOf(POST, payload(J, pieces, planOf(J, pieces))));
  assert.equal(wholeRuns.filter((run) => run === MENTION_FR).length, 2, 'both pages');
  assert.ok(!wholeRuns.some((run) => run.includes(`${MENTION_FR} ·`)));
});

test('unticked: the PDF of the same J plan is the one from before the half panel', async (t) => {
  const POST = routeWith(t);
  const pieces = doors(14);
  const result = planOf(J, pieces);
  assert.equal(result.halfPanel, undefined);
  for (const locale of ['fr', 'en']) {
    const runs = textRuns(await rawOf(POST, payload(J, pieces, result, locale)));
    assert.deepEqual(runs, BEFORE[locale].text, locale);
  }
});
