const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// Chants read from a scanned cut list (user request, 2026-11-12). The model
// reports how many edges run along each dimension; the server turns that into
// sides, one edge going on the left (height) or the top (width) by default.
// What the model reads from real handwriting cannot be tested here; these
// tests pin down what the server does with whatever it answers.

const UUID = '11111111-2222-4333-8444-555555555555';
const IMAGE = `data:image/png;base64,${'a'.repeat(64)}`;

const state = { user: null, fetchBodies: [] };

stubModule('@/lib/supabase/server', {
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
  }),
});
stubModule('@supabase/supabase-js', {
  createClient: () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      insert: async () => ({ data: null, error: null }),
      single: async () => ({ data: null, error: null }),
      then: (resolve) => Promise.resolve({ data: null, error: null }).then(resolve),
    };
    return {
      from: () => chain,
      rpc: async (name) => {
        if (name === 'ensure_profile') return { data: 5, error: null };
        if (name === 'consume_credit') return { data: { success: true, balance: 4 }, error: null };
        return { data: null, error: null };
      },
    };
  },
});

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://real.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'sbsvc_real',
  OPENROUTER_API_KEY: 'or_real',
};

async function scan(modelContent) {
  state.user = { id: UUID, email: 'artisan@example.ma' };
  state.fetchBodies = [];
  state.checkBodies = [];
  const savedEnv = {};
  for (const key of [...Object.keys(ENV), 'OPENAI_API_KEY', 'NODE_ENV']) savedEnv[key] = process.env[key];
  Object.assign(process.env, ENV);
  delete process.env.OPENAI_API_KEY;
  delete process.env.NODE_ENV;
  const originalFetch = globalThis.fetch;
  // An array gives one answer per model call, in order (the retry tests).
  const answers = Array.isArray(modelContent) ? [...modelContent] : null;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    // The check by the small model (src/lib/vision/doubts.ts) is not one of the reads counted here.
    const isCheck = body.model === 'meta/muse-ember-1.1';
    state[isCheck ? 'checkBodies' : 'fetchBodies'].push(body);
    const content = isCheck ? '{"pieces": []}' : answers ? answers.shift() : modelContent;
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const { POST } = loadTsModule('src/app/api/vision/route.ts');
    const res = await POST(new Request('https://qatlia.example/api/vision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: IMAGE }),
    }));
    return { status: res.status, body: await res.json() };
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const edgeMarks = () => loadTsModule('src/lib/pieces/edge-marks.ts');

// ─── Counts to sides ────────────────────────────────────────────────────────

test('one edge along the height goes on the left, two on both long sides', () => {
  const { edgesFromCounts } = edgeMarks();
  assert.deepEqual(edgesFromCounts(1, 0), { left: true, right: false, top: false, bottom: false });
  assert.deepEqual(edgesFromCounts(2, 0), { left: true, right: true, top: false, bottom: false });
});

test('one edge along the width goes on the top, two on both short sides', () => {
  const { edgesFromCounts } = edgeMarks();
  assert.deepEqual(edgesFromCounts(0, 1), { left: false, right: false, top: true, bottom: false });
  assert.deepEqual(edgesFromCounts(0, 2), { left: false, right: false, top: true, bottom: true });
});

test('a drawn rectangle (2 and 2) bands all four sides', () => {
  const { edgesFromCounts } = edgeMarks();
  assert.deepEqual(edgesFromCounts(2, 2), { left: true, right: true, top: true, bottom: true });
});

test('no mark, or anything that is not a clean 0, 1 or 2, bands nothing', () => {
  const { edgesFromCounts, readEdgeCount } = edgeMarks();
  assert.equal(edgesFromCounts(0, 0), undefined);
  assert.equal(edgesFromCounts(undefined, undefined), undefined);
  for (const garbage of [3, -1, 1.5, 'deux', '1.0', '', null, true, {}, NaN, Infinity]) {
    assert.equal(readEdgeCount(garbage), 0, `${String(garbage)} must not become an edge`);
  }
  assert.equal(readEdgeCount(' 2 '), 2, 'a numeric string is accepted');
});

// ─── /api/vision ────────────────────────────────────────────────────────────

test('the model is asked for the chants column and the quantity column takes precedence', async () => {
  await scan(JSON.stringify({ pieces: [{ name: '', height: 63, width: 55, quantity: 2 }] }));
  const prompt = state.fetchBodies[0].messages[0].content;
  assert.match(prompt, /edgesHeight/);
  assert.match(prompt, /edgesWidth/);
  assert.match(prompt, /dans une colonne dédiée aux chants/);
  assert.match(prompt, /un trait dans une colonne de chants, ou un trait au bout de la ligne après la quantité, n'est jamais une quantité/);
});

// Owner, 28/11/2026: a sheet with no chants column marks them at the end of
// the row, after the circled quantity: "262 x 70 ① ||" is two chants along the
// height (the right and left sides).
test('without a chants column, strokes at the end of the row, after the quantity, are the chants', async () => {
  await scan(JSON.stringify({ pieces: [{ name: '', height: 262, width: 70, quantity: 1, edgesHeight: 2, edgesWidth: 0 }] }));
  const prompt = state.fetchBodies[0].messages[0].content;
  assert.match(prompt, /sur une fiche sans colonne de chants, par des traits écrits au BOUT de la ligne, à droite de la quantité/);
  assert.match(prompt, /"262 x 70  ①  \|\|" : quantité 1 et 2 chants le long de la hauteur/);
  assert.match(prompt, /entouré d'un cercle \(ex: "①" -> 1\)/);
});

// Owner, 29/11/2026: other artisans mark the chants by underlining the
// dimension, with no chants column and nothing at the end of the row: one
// stroke under a number is one chant along that side, two strokes two
// ("45 x 37 → 4" with both numbers underlined twice: four chants). The
// quantity follows an arrow. Sheets of the two older kinds read as before.
test('without a column or end-of-row strokes, the strokes under a dimension are chants along that side', async () => {
  await scan(JSON.stringify({ pieces: [{ name: '', height: 45, width: 37, quantity: 4, edgesHeight: 2, edgesWidth: 2 }] }));
  const prompt = state.fetchBodies[0].messages[0].content;
  assert.match(prompt, /ils se notent de trois façons, et SEULEMENT de ces trois façons/);
  assert.match(prompt, /c\) sur une fiche sans colonne de chants ni traits au bout des lignes, par des traits tracés SOUS une cote/);
  assert.match(prompt, /chaque trait sous un nombre est un chant le long de CE côté-là/);
  assert.match(prompt, /avec deux traits sous chaque cote : edgesHeight 2, edgesWidth 2/);
  assert.match(prompt, /écrit après une flèche \(ex: "45 x 37 -> 4" -> quantity: 4\)/);
  assert.doesNotMatch(prompt, /n'est jamais un chant\. Un signe/, 'the old "an underline is never a chant" rule is gone');
});

test('a sheet follows one way: the column first, then the end-of-row strokes, then the underlines', async () => {
  await scan(JSON.stringify({ pieces: [{ name: '', height: 63, width: 55, quantity: 2 }] }));
  const prompt = state.fetchBodies[0].messages[0].content;
  assert.match(prompt, /si elle a une colonne de chants, seule cette colonne compte ; sinon, si des lignes ont des traits au bout, seuls ces traits comptent ; c'est seulement sans l'une ni l'autre que les traits sous les cotes sont des chants/);
  assert.match(prompt, /Une ligne qui ne donne qu'un matériau ou une épaisseur \(ex: "chêne 18mm", "5mm"\) n'est jamais une pièce/);
});

// Rawaj, 12/12/2026: a Gulf ad sends visitors to qatlia.ma/ar, and the first
// prospect from abroad (+966) wrote his sheet in ٠-٩ with the count on the left.
// The site's scan gets the bot's reading rules, not its panel instruction.
test('the site scan is told a sheet may be in Eastern Arabic digits and the photo turned, on the retry too', async () => {
  await scan([JSON.stringify({ pieces: [] }), JSON.stringify({ pieces: [{ name: '', height: 63.5, width: 28.5, quantity: 2 }] })]);
  assert.equal(state.fetchBodies.length, 2);
  for (const body of state.fetchBodies) {
    const prompt = body.messages[0].content;
    assert.match(prompt, /٠١٢٣٤٥٦٧٨٩/);
    assert.match(prompt, /quantité est souvent à GAUCHE/);
    assert.match(prompt, /la photo peut être tournée/);
    assert.doesNotMatch(prompt, /Format du panneau/);
  }
});

// 22/12/2026: more reasoning read the customers' sheets worse, for twice the price.
test('the site scan asks for a low reasoning effort, as the bot does, on the retry too', async () => {
  await scan([JSON.stringify({ pieces: [] }), JSON.stringify({ pieces: [{ name: '', height: 50, width: 40, quantity: 1 }] })]);
  assert.deepEqual(state.fetchBodies.map((body) => body.reasoning), [{ effort: 'low' }, { effort: 'low' }]);
});

test('an equals sign between the dimensions and the quantity is declared a separator, not edges', async () => {
  await scan(JSON.stringify({ pieces: [{ name: '', height: 88, width: 32, quantity: 4 }] }));
  const prompt = state.fetchBodies[0].messages[0].content;
  assert.match(prompt, /SEULES les marques des façons a\), b\) ou c\) comptent/);
  assert.match(prompt, /"88 x 32 = 4"\), est un signe égal qui sépare la quantité : ce n'est JAMAIS un chant ; ne le confonds pas avec deux traits tracés SOUS un nombre/);
});

test('the underlined sheet: every row keeps its quantity and gets the chants the model counted', async () => {
  const rows = [
    { name: '', height: 100, width: 30, quantity: 2, edgesHeight: 0, edgesWidth: 2 },
    { name: '', height: 45, width: 37, quantity: 4, edgesHeight: 2, edgesWidth: 2 },
    { name: '', height: 17, width: 37, quantity: 4, edgesHeight: 1, edgesWidth: 0 },
    { name: '', height: 37, width: 35, quantity: 2, edgesHeight: 0, edgesWidth: 0 },
  ];
  const { status, body } = await scan(JSON.stringify({ pieces: rows }));
  assert.equal(status, 200);
  const { edgesFromCounts } = edgeMarks();
  assert.deepEqual(body.pieces.map((p) => p.quantity), [2, 4, 4, 2]);
  assert.deepEqual(body.pieces.map((p) => p.edges), [
    edgesFromCounts(0, 2),
    edgesFromCounts(2, 2),
    edgesFromCounts(1, 0),
    undefined,
  ]);
});

test('the user\'s sheet: a stroke gives a left edge, a rectangle all four, quantities untouched', async () => {
  const { status, body } = await scan(JSON.stringify({
    pieces: [
      { name: '', height: 63, width: 55, quantity: 2, edgesHeight: 1, edgesWidth: 0 },
      { name: '', height: 84.4, width: 32, quantity: 10, edgesHeight: 1, edgesWidth: 0 },
      { name: '', height: 87.5, width: 43.8, quantity: 4, edgesHeight: 2, edgesWidth: 2 },
    ],
  }));
  assert.equal(status, 200);
  assert.deepEqual(body.pieces.map((p) => p.quantity), [2, 10, 4]);
  assert.deepEqual(body.pieces[0].edges, { left: true, right: false, top: false, bottom: false });
  assert.deepEqual(body.pieces[1].edges, { left: true, right: false, top: false, bottom: false });
  assert.deepEqual(body.pieces[2].edges, { left: true, right: true, top: true, bottom: true });
});

test('a reply without edge fields returns pieces exactly as before', async () => {
  const { body } = await scan(JSON.stringify({ pieces: [{ name: 'Côté G', height: 41.8, width: 38, quantity: 7 }] }));
  assert.deepEqual(body.pieces, [{ name: 'Côté G', height: 41.8, width: 38, quantity: 7 }]);
});

test('an unreadable edge count bands nothing', async () => {
  const { body } = await scan(JSON.stringify({ pieces: [{ name: '', height: 50, width: 20, quantity: 6, edgesHeight: 3, edgesWidth: 'beaucoup' }] }));
  assert.equal('edges' in body.pieces[0], false);
});

// Owner, 28/11/2026: a clear sheet once came back "no measurement", and the
// same photo read again gave its four pieces every time.
test('a read with no pieces is tried once more, and the second answer counts', async () => {
  const { status, body } = await scan([
    JSON.stringify({ pieces: [] }),
    JSON.stringify({ pieces: [{ name: '', height: 262, width: 70, quantity: 1 }] }),
  ]);
  assert.equal(state.fetchBodies.length, 2);
  assert.equal(status, 200);
  assert.equal(body.pieces[0].height, 262);
});

test('two reads with no pieces: one retry only, then the error', async () => {
  const { status, body } = await scan([JSON.stringify({ pieces: [] }), 'pas du JSON', JSON.stringify({ pieces: [] })]);
  assert.equal(state.fetchBodies.length, 2);
  assert.equal(state.checkBodies.length, 1, 'the check is not repeated with the retry');
  assert.equal(status, 422);
  assert.equal(body.error, 'AI_PARSE_ERROR');
});

test('a read with pieces is never sent twice', async () => {
  await scan(JSON.stringify({ pieces: [{ name: '', height: 50, width: 40, quantity: 1 }] }));
  assert.equal(state.fetchBodies.length, 1);
});

test('a truncated reply still salvages its complete rows with their edges', async () => {
  const truncated = '{"pieces": [{"name":"","height":63,"width":55,"quantity":2,"edgesHeight":1,"edgesWidth":0},{"name":"","height":179.6,"width":34,"quantity":1,"edgesHeight":2,"edgesWidth":2},{"name":"","height":88,"wid';
  const { status, body } = await scan(truncated);
  assert.equal(status, 200);
  assert.equal(body.pieces.length, 2);
  assert.deepEqual(body.pieces[0].edges, { left: true, right: false, top: false, bottom: false });
  assert.deepEqual(body.pieces[1].edges, { left: true, right: true, top: true, bottom: true });
});
