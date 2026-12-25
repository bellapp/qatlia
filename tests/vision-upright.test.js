const test = require('node:test');
const assert = require('node:assert/strict');
const jpeg = require('jpeg-js');
const { loadTsModule } = require('./helpers/load-ts-module');

// A sheet photographed on its side is turned upright before the read
// (src/lib/vision/upright.ts, measured 25/12/2026). The fake model below looks
// at the picture it is sent: upright is when the red corner is at the top left.

const { uprightPhoto } = loadTsModule('src/lib/vision/upright.ts');

const RED = [220, 20, 20], GREEN = [20, 180, 20], BLUE = [20, 20, 220], WHITE = [240, 240, 240];

/** A photo with a colour per corner, clockwise from the top left. */
function photo(corners, width = 64, height = 32) {
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const right = x >= width / 2, low = y >= height / 2;
      data.set(corners[low ? (right ? 2 : 3) : right ? 1 : 0], (y * width + x) * 4);
    }
  }
  return `data:image/jpeg;base64,${jpeg.encode({ data, width, height }, 95).data.toString('base64')}`;
}

const UPRIGHT = [RED, GREEN, BLUE, WHITE];
/** The upright sheet as a camera would give it, needing `turns` quarter turns clockwise. */
const lying = (turns, ...size) => photo([...UPRIGHT.slice(turns), ...UPRIGHT.slice(0, turns)], ...size);

/** How many quarter turns clockwise the picture still needs, and its size. */
function look(dataUrl) {
  const { data, width, height } = jpeg.decode(Buffer.from(dataUrl.split(',')[1], 'base64'));
  const at = (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];
  const corners = [at(2, 2), at(width - 3, 2), at(width - 3, height - 3), at(2, height - 3)];
  const red = corners.findIndex(([r, g, b]) => r > 150 && g < 100 && b < 100);
  return { need: (4 - red) % 4, width, height };
}

const SIDE = ['haut', 'gauche', 'bas', 'droite'];
const says = (need) => JSON.stringify({ haut_des_chiffres: SIDE[need] });

async function run(dataUrl, { answer = (need) => says(need), options, env = { OPENROUTER_API_KEY: 'or_real' }, fetchImpl } = {}) {
  const asked = [], bodies = [];
  const keys = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_MODEL'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, env);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl ?? (async (url, init) => {
    const body = JSON.parse(init.body);
    bodies.push({ url, signal: init.signal, ...body });
    const seen = look(body.messages[0].content[1].image_url.url);
    asked.push(seen.need);
    return new Response(JSON.stringify({ choices: [{ message: { content: answer(seen.need) } }] }), { status: 200 });
  });
  try {
    return { result: await uprightPhoto(dataUrl, options), asked, bodies };
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('an upright photo costs one question and goes on untouched', async () => {
  const image = lying(0);
  const { result, asked } = await run(image);
  assert.equal(result.dataUrl, image, 'the very same bytes');
  assert.equal(result.turns, 0);
  assert.deepEqual(asked, [0]);
});

for (const turns of [1, 2, 3]) {
  test(`a photo needing ${turns} quarter turn(s) is turned upright, once the model has seen it upright`, async () => {
    const { result, asked } = await run(lying(turns));
    assert.equal(result.turns, turns);
    assert.deepEqual(asked, [turns, 0]);
    const seen = look(result.dataUrl);
    assert.equal(seen.need, 0);
    assert.deepEqual([seen.width, seen.height], turns === 2 ? [64, 32] : [32, 64]);
  });
}

// 25/12/2026: the small model knows upright from lying (221 answers of 224), but mixes up left and right.
test('the wrong side named: the opposite is tried next, and the photo ends upright', async () => {
  const { result, asked } = await run(lying(1), { answer: (need) => says(need === 1 ? 3 : need) });
  assert.deepEqual(asked, [1, 2, 0]);
  assert.equal(result.turns, 1);
  assert.equal(look(result.dataUrl).need, 0);
});

test('never seen upright: four questions at most, and the photo as it came', async () => {
  const image = lying(1);
  const { result, asked } = await run(image, { answer: () => says(1) });
  assert.equal(asked.length, 4);
  assert.deepEqual([...asked].sort(), [0, 1, 2, 3], 'each direction asked once');
  assert.equal(result.dataUrl, image);
  assert.equal(result.turns, 0);
});

test('an answer that says nothing: the photo as it came, no more questions', async () => {
  const image = lying(1);
  const { result, asked } = await run(image, { answer: () => 'je ne sais pas' });
  assert.equal(result.dataUrl, image);
  assert.equal(asked.length, 1);
});

test('a refusal, a network failure or a body cut: the photo as it came, never a throw', async () => {
  const image = lying(1);
  const refused = await run(image, { fetchImpl: async () => new Response('no credit', { status: 402 }) });
  assert.equal(refused.result.dataUrl, image);
  const down = await run(image, { fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(down.result.dataUrl, image);
  const cut = await run(image, { fetchImpl: async () => new Response('{"choi', { status: 200 }) });
  assert.equal(cut.result.dataUrl, image);
});

test('out of time between two questions: the photo as it came', async () => {
  const image = lying(1);
  const slow = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason));
  });
  // The deadline's own timer does not keep Node alive.
  const alive = setInterval(() => {}, 1000);
  try {
    const { result } = await run(image, { fetchImpl: slow, options: { timeoutMs: 30 } });
    assert.equal(result.dataUrl, image);
  } finally {
    clearInterval(alive);
  }
});

test('no time left, no OpenRouter key, a PDF, a PNG or a broken file: nothing is asked', async () => {
  const image = lying(1);
  const cases = [
    [image, { options: { timeoutMs: 0 } }],
    [image, { options: { timeoutMs: -500 } }],
    [image, { env: {} }],
    [image, { env: { OPENAI_API_KEY: 'sk-real' } }],
    [`data:application/pdf;base64,${'J'.repeat(16)}`, {}],
    [`data:image/png;base64,${'a'.repeat(64)}`, {}],
    ['data:image/jpeg;base64,AAAA', {}],
  ];
  for (const [dataUrl, extra] of cases) {
    const { result, asked } = await run(dataUrl, extra);
    assert.equal(result.dataUrl, dataUrl);
    assert.equal(asked.length, 0);
  }
});

test('the question: the small model, a small picture, a private provider, a deadline; the turned photo keeps its size', async () => {
  const { result, bodies } = await run(lying(1, 1600, 1200));
  const [body] = bodies;
  assert.equal(body.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(body.model, 'google/gemini-3.5-flash-lite');
  assert.deepEqual(body.provider, { zdr: true, data_collection: 'deny' });
  assert.deepEqual(body.reasoning, { effort: 'low' });
  assert.ok(body.signal instanceof AbortSignal);
  const small = look(body.messages[0].content[1].image_url.url);
  assert.deepEqual([small.width, small.height], [768, 576]);
  const big = look(result.dataUrl);
  assert.deepEqual([big.width, big.height, big.need], [1200, 1600, 0]);
});

test('a thin pen stroke survives the small picture', async () => {
  const width = 1600, height = 1200;
  const data = Buffer.alloc(width * height * 4, 255);
  // One column in black, one the reduction by nearest pixel would skip.
  for (let y = 0; y < height; y++) data.set([0, 0, 0], (y * width + 801) * 4);
  const image = `data:image/jpeg;base64,${jpeg.encode({ data, width, height }, 95).data.toString('base64')}`;
  let darkest = 255;
  await run(image, {
    fetchImpl: async (_url, init) => {
      const sent = JSON.parse(init.body).messages[0].content[1].image_url.url;
      const seen = jpeg.decode(Buffer.from(sent.split(',')[1], 'base64'));
      for (let x = 0; x < seen.width; x++) darkest = Math.min(darkest, seen.data[(300 * seen.width + x) * 4]);
      return new Response(JSON.stringify({ choices: [{ message: { content: says(0) } }] }), { status: 200 });
    },
  });
  assert.ok(darkest < 190, `the stroke is still there (${darkest})`);
});
