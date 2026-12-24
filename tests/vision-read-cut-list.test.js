const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// The cut-list reader shared by the site's scan (/api/vision) and the WhatsApp
// bot (plan 2026-11-19, Task 2). The site's prompt and settings must stay the same:
// tests/fixtures/vision-request.json was captured from /api/vision before the
// reader was extracted.

const FIXTURE = require('./fixtures/vision-request.json');
const IMAGE = `data:image/png;base64,${'a'.repeat(64)}`;

const { readCutList, classifyPhoto, classifyImage, parseCarcasses, CLASSIFY_PROMPT, ORIENTATION_INSTRUCTION, EASTERN_DIGITS_INSTRUCTION, QUICK_FIVE_INSTRUCTION, LINE_BOX_INSTRUCTION } = loadTsModule('src/lib/vision/read-cut-list.ts');

async function read(modelAnswer, options, { env = { OPENROUTER_API_KEY: 'or_real' }, status = 200, rawBody, fetchImpl } = {}) {
  const bodies = [];
  const keys = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_MODEL'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, env);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl ?? (async (_url, init) => {
    bodies.push({ ...JSON.parse(init.body), signal: init.signal });
    const text = rawBody ?? JSON.stringify({ choices: [{ message: { content: modelAnswer } }] });
    return new Response(text, { status, headers: { 'Content-Type': 'application/json' } });
  });
  try {
    return { result: await readCutList(IMAGE, options), bodies };
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const answer = (obj) => JSON.stringify(obj);

test('default options send the prompt and the settings the site sent before', async () => {
  const { bodies } = await read(answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }));
  const body = bodies[0];
  assert.equal(body.messages[0].content, FIXTURE.system);
  assert.equal(body.messages[1].content[0].text, FIXTURE.user);
  assert.equal(body.messages[1].content[1].image_url.url, IMAGE);
  assert.equal(body.model, FIXTURE.model);
  assert.equal(body.max_tokens, FIXTURE.max_tokens);
  assert.deepEqual(body.response_format, FIXTURE.response_format);
});

// Measured 23/12/2026 on 19 customers' sheets, three times each: the finer image
// halves the wrong edges (46 -> 22). `original` is OpenRouter's own value.
test('a photo is asked in its finest detail on OpenRouter, for the site and the bot; OpenAI gets no detail', async () => {
  const pieces = answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] });
  const imageUrl = async (options, extra) => (await read(pieces, options, extra)).bodies[0].messages[1].content[1].image_url;
  assert.deepEqual(await imageUrl({ easternDigits: true }), { url: IMAGE, detail: 'original' });
  assert.deepEqual(await imageUrl({ readPanel: true }), { url: IMAGE, detail: 'original' });
  assert.deepEqual(await imageUrl({ readPanel: true }, { env: { OPENAI_API_KEY: 'sk-real' } }), { url: IMAGE });
});

// سعيد, 09/12/2026: the read again spent 7679 of its 8000 tokens reasoning and
// gave nothing (finish « length »); 26 of 118 first reads in 3 days ran out of
// their 40 s. Measured 10/12/2026 on 7 prospects' photos: effort « low », the
// same pieces in 3 to 7 s, against 20 s and more without.
test('reasoningEffort is sent as the reasoning effort; without it the site request has no reasoning field', async () => {
  const site = await read(answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }));
  assert.equal('reasoning' in site.bodies[0], false);
  const bot = await read(answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }), { readPanel: true, reasoningEffort: 'low' });
  assert.deepEqual(bot.bodies[0].reasoning, { effort: 'low' });
  assert.equal(bot.bodies[0].max_tokens, FIXTURE.max_tokens);
});

test('pieces are normalised as the site did, with no sheet by default', async () => {
  const { result } = await read(
    answer({
      sheet: { height: 280, width: 207 },
      pieces: [
        { name: 'Pièce 3', height: '41.8', width: 38, quantity: '7', edgesHeight: 2, edgesWidth: 0 },
        { name: ' Côté G ', height: -60, width: 40, quantity: 0 },
      ],
    })
  );
  assert.deepEqual(result, {
    status: 'ok',
    sheet: null,
    pieces: [
      { name: '', height: 41.8, width: 38, quantity: 7, edges: { left: true, right: true, top: false, bottom: false } },
      { name: 'Côté G', height: 60, width: 40, quantity: 1 },
    ],
  });
});

test('readPanel adds one instruction after the site prompt and returns the sheet read', async () => {
  const { result, bodies } = await read(
    answer({ sheet: { height: 280, width: 207 }, pieces: [{ height: 50, width: 40, quantity: 2 }] }),
    { readPanel: true }
  );
  const system = bodies[0].messages[0].content;
  assert.ok(system.startsWith(FIXTURE.system), 'the site prompt comes first, unchanged');
  assert.ok(system.length > FIXTURE.system.length);
  assert.match(system.slice(FIXTURE.system.length), /"sheet"/);
  assert.match(system.slice(FIXTURE.system.length), /panneau/i);
  assert.deepEqual(result.sheet, { height: 280, width: 207 });
});

for (const sheet of [{ height: 0, width: 207 }, { height: 'abc', width: 100 }, { height: -5, width: 10 }, 'grand', null]) {
  test(`readPanel with an unusable sheet ${JSON.stringify(sheet)} gives sheet null`, async () => {
    const { result } = await read(answer({ sheet, pieces: [{ height: 50, width: 40, quantity: 1 }] }), { readPanel: true });
    assert.equal(result.status, 'ok');
    assert.equal(result.sheet, null);
  });
}

test('no pieces, or an answer that is not JSON : unreadable', async () => {
  assert.deepEqual((await read(answer({ pieces: [] }))).result, { status: 'unreadable' });
  assert.deepEqual((await read('je ne vois pas de fiche')).result, { status: 'unreadable' });
});

// Owner, 28/11/2026: a failed scan left nothing to explain it.
test('a read with no pieces logs the model, the answer start and the token counts, never the image or the key', async () => {
  const logged = [];
  const originalWarn = console.warn;
  console.warn = (...args) => logged.push(args.join(' '));
  try {
    await read(answer({ pieces: [] }), undefined, { env: { OPENROUTER_API_KEY: 'or_real', OPENROUTER_MODEL: 'google/gemini-3.8-flash' } });
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(logged.length, 1);
  assert.match(logged[0], /no pieces/);
  assert.match(logged[0], /google\/gemini-3\.8-flash/);
  assert.match(logged[0], /\\"pieces\\":\[\]/);
  assert.doesNotMatch(logged[0], /or_real|base64/);
});

// 23/11/2026: the bot's photo read is left exactly as it was (the reads that
// give plans today); what the photo showed is asked in a separate call
// (classifyPhoto), only after a read with no pieces.
const PANEL_INSTRUCTION_BEFORE = `

Format du panneau : si la fiche indique le format du panneau à découper (ex : "panneau 280x207", "plaque 244 x 122", "لوحة 280×207"), ajoute au même objet JSON un champ "sheet": { "height": 280, "width": 207 } en centimètres (convertis les millimètres), et ne compte JAMAIS cette ligne comme une pièce. Si la fiche n'indique aucun format de panneau, n'ajoute pas de champ "sheet".`;

// 22/12/2026, a customer's sheet: every model tried read his « 63,5 » as 63.1 or 63.2.
test('the quick five rule: a slanted stroke after the comma is a 5, unless it looks like the sheet\'s 1s', () => {
  assert.match(QUICK_FIVE_INSTRUCTION, /« 63,\/ » = 63\.5/);
  assert.match(QUICK_FIVE_INSTRUCTION, /s'il leur ressemble, c'est un 1/);
});

test('the bot read sends the site prompt, the three reading rules and the panel instruction, nothing else', async () => {
  const { bodies } = await read(answer({ pieces: [{ height: 50, width: 40, quantity: 1 }] }), { readPanel: true });
  assert.equal(
    bodies[0].messages[0].content,
    FIXTURE.system + ORIENTATION_INSTRUCTION + EASTERN_DIGITS_INSTRUCTION + QUICK_FIVE_INSTRUCTION + PANEL_INSTRUCTION_BEFORE,
  );
  assert.equal(bodies[0].messages[1].content[0].text, FIXTURE.user);
});

test('easternDigits adds the turned-photo, Eastern-digit and quick five rules after the site prompt, without the panel', async () => {
  const { result, bodies } = await read(
    answer({ sheet: { height: 280, width: 207 }, pieces: [{ height: 63.5, width: 28.5, quantity: 2 }] }),
    { easternDigits: true }
  );
  assert.equal(bodies[0].messages[0].content, FIXTURE.system + ORIENTATION_INSTRUCTION + EASTERN_DIGITS_INSTRUCTION + QUICK_FIVE_INSTRUCTION);
  assert.equal(bodies[0].messages[1].content[0].text, FIXTURE.user);
  assert.equal('reasoning' in bodies[0], false);
  assert.equal(result.sheet, null, 'the panel is read for the bot only');
  assert.deepEqual(result.pieces, [{ name: '', height: 63.5, width: 28.5, quantity: 2 }]);
});

// 24/12/2026: the atelier shows each handwritten line next to its measures. The bot has no use for it.
test('lineBoxes asks where each line is, after everything else, and gives the frame with its piece', async () => {
  const pieces = [
    { height: 19.5, width: 120.5, quantity: 2, box_2d: [400, 400, 450, 600] },
    { height: 45, width: 120.5, quantity: 1 },
  ];
  const { result, bodies } = await read(answer({ pieces }), { easternDigits: true, lineBoxes: true });
  assert.equal(
    bodies[0].messages[0].content,
    FIXTURE.system + ORIENTATION_INSTRUCTION + EASTERN_DIGITS_INSTRUCTION + QUICK_FIVE_INSTRUCTION + LINE_BOX_INSTRUCTION,
  );
  assert.deepEqual(result.pieces, [
    { name: '', height: 19.5, width: 120.5, quantity: 2, photoBox: { top: 400, left: 400, bottom: 450, right: 600, turn: 0 } },
    { name: '', height: 45, width: 120.5, quantity: 1 },
  ]);
  const without = await read(answer({ pieces }), { readPanel: true });
  assert.doesNotMatch(without.bodies[0].messages[0].content, /box_2d/);
  assert.equal(without.result.pieces.some((piece) => 'photoBox' in piece), false);
});

test('a bot read with no pieces stays unreadable, whatever else the model says', async () => {
  assert.deepEqual((await read(answer({ pieces: [], kind: 'drawing' }), { readPanel: true })).result, { status: 'unreadable' });
});

async function classify(modelAnswer, { status = 200, fetchImpl, env = { OPENROUTER_API_KEY: 'or_real' }, image = false } = {}) {
  const bodies = [];
  const keys = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_MODEL'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, env);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl ?? (async (_url, init) => {
    bodies.push({ ...JSON.parse(init.body), signal: init.signal });
    return new Response(JSON.stringify({ choices: [{ message: { content: modelAnswer } }] }), { status, headers: { 'Content-Type': 'application/json' } });
  });
  try {
    if (image) return { image: await classifyImage(IMAGE, { timeoutMs: 8000 }), bodies };
    return { kind: await classifyPhoto(IMAGE, { timeoutMs: 8000 }), bodies };
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('classifyPhoto sends the image with one question, and a deadline', async () => {
  const { bodies } = await classify(answer({ kind: 'drawing' }));
  const body = bodies[0];
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].content[0].text, CLASSIFY_PROMPT);
  assert.match(CLASSIFY_PROMPT, /"drawing"/);
  assert.match(CLASSIFY_PROMPT, /"furniture"/);
  assert.match(CLASSIFY_PROMPT, /"list"/);
  assert.deepEqual(body.messages[0].content[1].image_url, { url: IMAGE }, 'the finer image is for the sheets only');
  assert.ok(body.signal instanceof AbortSignal);
});

for (const kind of ['drawing', 'furniture', 'other']) {
  test(`classifyPhoto: ${kind}`, async () => {
    assert.equal((await classify(answer({ kind }))).kind, kind);
  });
}

// 11/12/2026: a drawing with its dimensions gets a piece list to confirm
// (src/lib/whatsapp/drawing-pieces.ts). The same call reads the carcasses.
test('the classify prompt asks the carcasses of a drawing, with dividers and the unit', () => {
  assert.match(CLASSIFY_PROMPT, /"carcasses"/);
  assert.match(CLASSIFY_PROMPT, /"unit"/);
  assert.match(CLASSIFY_PROMPT, /séparations/);
  assert.match(CLASSIFY_PROMPT, /"other"/);
});

test('classifyImage: a drawing in mm gives its carcasses in cm, and enough tokens', async () => {
  const { image, bodies } = await classify(
    answer({ kind: 'drawing', unit: 'mm', carcasses: [{ height: 800, width: 600, depth: 560, dividers: 0, shelves: 1, doors: 1 }] }),
    { image: true },
  );
  assert.deepEqual(image, { kind: 'drawing', carcasses: [{ height: 80, width: 60, depth: 56, dividers: 0, shelves: 1, doors: 1 }] });
  assert.equal(bodies[0].max_tokens, 800);
});

test('classifyImage: another kind has no carcasses; a list or a failure gives null', async () => {
  const furniture = await classify(answer({ kind: 'furniture', carcasses: [{ height: 80, width: 60, depth: 56 }] }), { image: true });
  assert.deepEqual(furniture.image, { kind: 'furniture', carcasses: [] });
  assert.equal((await classify(answer({ kind: 'list' }), { image: true })).image, null);
  assert.equal((await classify('pas du JSON', { image: true })).image, null);
});

test('parseCarcasses keeps only carcasses with their three sizes; bad counts are 0; cm by default', () => {
  assert.deepEqual(
    parseCarcasses({
      carcasses: [
        { height: 72, width: 40, depth: 56, dividers: -1, shelves: 1.5, doors: '2' },
        { height: 72, width: 40 },
        { height: 0, width: 40, depth: 56 },
        { height: 72, width: -40, depth: 56 },
      ],
    }),
    [{ height: 72, width: 40, depth: 56, dividers: 0, shelves: 0, doors: 0 }],
  );
  assert.deepEqual(parseCarcasses(null), []);
  assert.deepEqual(parseCarcasses({ unit: 'cm', carcasses: 'x' }), []);
});

// daoulasimo4, 06/12/2026: a medical analysis was answered « take the photo
// again, closer ». The question names such papers, and keeps a poorly taken
// list a list.
test('the classify prompt names the papers that are not a list', () => {
  assert.match(CLASSIFY_PROMPT, /"other"[^\n]*analyse/);
  assert.match(CLASSIFY_PROMPT, /"other"[^\n]*facture/);
  assert.match(CLASSIFY_PROMPT, /"list"[^\n]*mal photographié/);
});

test('classifyPhoto: a list, an unknown kind, a failure or no key give null, never a throw', async () => {
  assert.equal((await classify(answer({ kind: 'list' }))).kind, null);
  assert.equal((await classify(answer({ kind: 'receipt' }))).kind, null);
  assert.equal((await classify('pas du JSON')).kind, null);
  assert.equal((await classify(answer({ kind: 'drawing' }), { status: 502 })).kind, null);
  assert.equal((await classify(null, { fetchImpl: async () => { throw new TypeError('fetch failed'); } })).kind, null);
  const none = await classify(answer({ kind: 'drawing' }), { env: {} });
  assert.equal(none.kind, null);
  assert.equal(none.bodies.length, 0);
});

// 09/12/2026: « Key limit exceeded (total limit) », answered 403 for every read.
test('a key out of credit : error, marked creditRefused', async () => {
  const body = JSON.stringify({ error: { message: 'Key limit exceeded (total limit). $10.00 of $10.00 used; does not reset.', code: 403 } });
  const { result } = await read(null, {}, { status: 403, rawBody: body });
  assert.deepEqual(result, { status: 'error', rateLimited: false, httpStatus: 403, creditRefused: true });
  const { result: payment } = await read(null, {}, { status: 402, rawBody: JSON.stringify({ error: { message: 'Insufficient credits' } }) });
  assert.equal(payment.creditRefused, true);
});

test('upstream rate limit, as the site has always told it (the body says so) : error, rateLimited', async () => {
  const { result } = await read(null, undefined, { status: 429, rawBody: 'code 429: too many requests' });
  assert.deepEqual(result, { status: 'error', rateLimited: true, httpStatus: 429 });
  const silent = await read(null, undefined, { status: 429, rawBody: 'Too many requests' });
  assert.deepEqual(silent.result, { status: 'error', rateLimited: false, httpStatus: 429 }, 'a bare 429 status stays a 502 on the site, as before');
  const worded = await read(null, undefined, { status: 500, rawBody: 'provider rate limit reached' });
  assert.deepEqual(worded.result, { status: 'error', rateLimited: true, httpStatus: 500 });
});

test('other upstream failure : error, not rate limited', async () => {
  const { result } = await read(null, undefined, { status: 502, rawBody: 'bad gateway' });
  assert.deepEqual(result, { status: 'error', rateLimited: false, httpStatus: 502 });
});

test('no provider key : unavailable, nothing sent', async () => {
  const { result, bodies } = await read(answer({ pieces: [] }), undefined, { env: {} });
  assert.deepEqual(result, { status: 'unavailable' });
  assert.equal(bodies.length, 0);
});

test('timeoutMs gives the request a deadline; running out of time is an error, not a throw', async () => {
  const timed = await read(answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }), { readPanel: true, timeoutMs: 30000 });
  assert.ok(timed.bodies[0].signal instanceof AbortSignal);
  const site = await read(answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }));
  assert.equal(site.bodies[0].signal, undefined, 'the site request has no deadline, as before');

  const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  const { result } = await read(null, { timeoutMs: 5 }, { fetchImpl: async () => { throw timeout; } });
  assert.deepEqual(result, { status: 'error', rateLimited: false, httpStatus: 0 });
});

// The answer's headers can come long before its body: the deadline may fall while reading it.
test('running out of time while the answer is read is an error too, for the bot only', async () => {
  const stalled = async () => ({
    ok: true,
    json: async () => {
      throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    },
  });
  const { result } = await read(null, { timeoutMs: 5 }, { fetchImpl: stalled });
  assert.deepEqual(result, { status: 'error', rateLimited: false, httpStatus: 0 });
  await assert.rejects(() => read(null, undefined, { fetchImpl: stalled }));
});

test('any other network failure still throws, as the site route expects', async () => {
  await assert.rejects(() => read(null, undefined, { fetchImpl: async () => { throw new TypeError('fetch failed'); } }));
});

// A sheet sent to the bot as a PDF: the model gets it as a file, not as an image.
test('a PDF goes to the model as a file', async () => {
  const PDF = `data:application/pdf;base64,${'J'.repeat(16)}`;
  const bodies = [];
  const keys = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_MODEL'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  process.env.OPENROUTER_API_KEY = 'or_real';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }) } }] }), { status: 200 });
  };
  try {
    await readCutList(PDF, { readPanel: true, timeoutMs: 1000 });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
  const part = bodies[0].messages[1].content[1];
  assert.equal(part.type, 'file');
  assert.equal(part.file.file_data, PDF);
  assert.match(part.file.filename, /\.pdf$/);
});

// N, 28/11/2026: a handwritten sheet photographed turned by 90° ran out of time.
test('the bot asks the model to read a sheet photographed turned', async () => {
  const { bodies } = await read(answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }), { readPanel: true });
  assert.match(bodies[0].messages[0].content, /tournée/);
  const { bodies: site } = await read(answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }));
  assert.equal(site[0].messages[0].content, FIXTURE.system, "the site's request is unchanged");
});

// --- 28/11/2026, حمدالله and D-EBRAHIM: « read error 0 » twice said nothing of
// why. The bot asks for a diagnosis: category, model, finish reason, tokens,
// time, lines read. Nothing of the sheet beyond that, and the site is untouched.

test('diagnose: a read with no pieces says so, with the model, the finish reason, the tokens and the lines', async () => {
  const rawBody = JSON.stringify({
    choices: [{ message: { content: answer({ pieces: [] }) }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 2279, completion_tokens: 670, completion_tokens_details: { reasoning_tokens: 600 } },
  });
  const { result } = await read(null, { readPanel: true, timeoutMs: 30000, diagnose: true }, { rawBody, env: { OPENROUTER_API_KEY: 'or_real', OPENROUTER_MODEL: 'google/gemini-3.8-flash' } });
  assert.equal(result.status, 'unreadable');
  const d = result.diag;
  assert.equal(d.category, 'no_pieces');
  assert.equal(d.model, 'google/gemini-3.8-flash');
  assert.equal(d.finishReason, 'stop');
  assert.deepEqual(d.tokens, { prompt: 2279, completion: 670, reasoning: 600 });
  assert.equal(d.lines, 0);
  assert.equal(typeof d.ms, 'number');
});

test('diagnose: an answer cut before the end of its JSON is bad_json, with finish_reason length', async () => {
  const rawBody = JSON.stringify({ choices: [{ message: { content: '{"pieces":[{"height":50,"wid' }, finish_reason: 'length' }] });
  const { result } = await read(null, { timeoutMs: 30000, diagnose: true }, { rawBody });
  assert.equal(result.diag.category, 'bad_json');
  assert.equal(result.diag.finishReason, 'length');
});

test('diagnose: an empty answer is empty', async () => {
  const rawBody = JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] });
  const { result } = await read(null, { timeoutMs: 30000, diagnose: true }, { rawBody });
  assert.equal(result.diag.category, 'empty');
});

test('diagnose: out of time is timeout, an upstream failure is http with its status', async () => {
  const timeout = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
  const t = await read(null, { timeoutMs: 5, diagnose: true }, { fetchImpl: async () => { throw timeout; } });
  assert.equal(t.result.status, 'error');
  assert.equal(t.result.diag.category, 'timeout');
  const h = await read(null, { timeoutMs: 5000, diagnose: true }, { status: 502, rawBody: 'bad gateway' });
  assert.equal(h.result.diag.category, 'http');
  assert.equal(h.result.diag.httpStatus, 502);
});

test('diagnose: a good read carries its time and lines too; without diagnose nothing changes', async () => {
  const ok = await read(answer({ pieces: [{ height: 1, width: 1, quantity: 1 }] }), { timeoutMs: 30000, diagnose: true });
  assert.equal(ok.result.status, 'ok');
  assert.equal(ok.result.diag.lines, 1);
  const plain = await read(answer({ pieces: [] }), { timeoutMs: 30000 });
  assert.deepEqual(plain.result, { status: 'unreadable' });
});

// Final review 11/12/2026: the carcasses make a longer answer; hidden reasoning
// must not eat the tokens (a cut answer lost even the kind), and sizes in mm
// given without their unit are not taken for cm.
test('classifyImage bounds the reasoning, and keeps the kind of an answer cut short', async () => {
  const { bodies } = await classify(answer({ kind: 'drawing' }), { image: true });
  assert.deepEqual(bodies[0].reasoning, { effort: 'low' });
  const cut = await classify('{"kind": "drawing", "unit": "cm", "carcasses": [{"height": 80, "wid', { image: true });
  assert.deepEqual(cut.image, { kind: 'drawing', carcasses: [] });
  const cutOther = await classify('{"kind":"other","carc', { image: true });
  assert.deepEqual(cutOther.image, { kind: 'other', carcasses: [] });
});

test('parseCarcasses: sizes above 300 without a unit are millimetres', () => {
  assert.deepEqual(parseCarcasses({ carcasses: [{ height: 800, width: 600, depth: 560, shelves: 1 }] }), [
    { height: 80, width: 60, depth: 56, dividers: 0, shelves: 1, doors: 0 },
  ]);
  assert.deepEqual(parseCarcasses({ unit: 'cm', carcasses: [{ height: 200, width: 240, depth: 60 }] }), [
    { height: 200, width: 240, depth: 60, dividers: 0, shelves: 0, doors: 0 },
  ]);
});
