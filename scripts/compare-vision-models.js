/**
 * Which model reads the artisans' cut lists best? Real photos, the app's own
 * reader and instructions (src/lib/vision/read-cut-list.ts), lists checked by hand.
 *
 *   node --env-file=.env.local scripts/compare-vision-models.js photos <folder> [--count 25]
 *     Copies the latest saved photos (two per customer at most) into <folder>,
 *     as fiche-01.jpg, fiche-02.jpg… Reads Supabase only, never writes to it.
 *     Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 *
 *   node --env-file=<folder>/cle.env scripts/compare-vision-models.js run <folder>
 *        [--models a,b] [--repeat 1] [--budget 5] [--effort low] [--at-once 5]
 *     Reads every photo listed in <folder>/verite.json with each model and
 *     prints the score. Needs OPENROUTER_TEST_KEY, a key of its own: the
 *     customers' key and its limit are never used. Starts no new photo once
 *     --budget dollars are spent (the photos under way still finish).
 *     OpenRouter sets credit aside for every read under way: with little credit
 *     left it refuses some (402), so lower --at-once.
 *
 * verite.json: { "fiche-01.jpg": [[height, width, quantity, edgesHeight, edgesWidth], …] }
 *
 * The photos are the customers': <folder> must be outside the repository.
 */

const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const { toLine, scoreSheet } = require('./lib/vision-score');

const ROOT = path.resolve(__dirname, '..');

const MODELS = [
  'google/gemini-3.8-flash', // in production on 22/12/2026
  'google/gemini-4-hydrogen',
  'google/gemini-helium',
  'google/gemini-4-neon',
  'anthropic/claude-haiku-5.5',
  'anthropic/claude-sonnet-5.6',
  'openai/gpt-6-luna',
  'openai/gpt-6.2-sol',
];

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const PATH_SHAPE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i;
const MAX_PER_CUSTOMER = 2;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function option(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : process.argv[at + 1];
}

function positiveNumber(name, fallback) {
  const value = Number(option(name, fallback));
  if (!(value > 0)) fail(`--${name} doit être un nombre positif.`);
  return value;
}

function photosFolder() {
  const given = process.argv[3];
  if (!given || given.startsWith('--')) fail('Indiquez le dossier des photos.');
  const folder = path.resolve(given);
  const inside = path.relative(ROOT, folder);
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
    fail('Choisissez un dossier hors du projet : les photos des clients ne doivent pas aller sur GitHub.');
  }
  return folder;
}

async function copyPhotos(folder) {
  const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!url || !key) fail('NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manque.');
  const count = positiveNumber('count', 25);
  const { createClient } = require('@supabase/supabase-js');
  const db = createClient(url, key, { auth: { persistSession: false } });

  fs.mkdirSync(folder, { recursive: true });
  if (fs.readdirSync(folder).some((name) => /^fiche-\d+\./.test(name))) {
    fail('Ce dossier contient déjà des fiches : choisissez un dossier vide, pour ne pas mélanger les corrections.');
  }

  const perCustomer = new Map();
  const seen = new Set();
  let saved = 0;
  const PAGE = 200;
  for (let from = 0; saved < count; from += PAGE) {
    const { data, error } = await db
      .from('projects')
      .select('user_id, created_at, scans:options_json->scans, scanPath:options_json->scanPath')
      .order('created_at', { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) fail(`Lecture des projets impossible : ${error.message}`);
    for (const row of data) {
      const paths = [...(Array.isArray(row.scans) ? row.scans.map((scan) => scan && scan.path) : []), row.scanPath];
      for (const photo of paths) {
        if (saved >= count || typeof photo !== 'string' || !PATH_SHAPE.test(photo) || seen.has(photo)) continue;
        const taken = perCustomer.get(row.user_id) || 0;
        if (taken >= MAX_PER_CUSTOMER) continue;
        seen.add(photo);
        const file = await db.storage.from('scans').download(photo);
        if (file.error) continue; // a photo since deleted
        saved++;
        perCustomer.set(row.user_id, taken + 1);
        const name = `fiche-${String(saved).padStart(2, '0')}${path.extname(photo).toLowerCase()}`;
        fs.writeFileSync(path.join(folder, name), Buffer.from(await file.data.arrayBuffer()));
      }
    }
    if (data.length < PAGE) break;
  }
  console.log(`${saved} photos de ${perCustomer.size} clients copiées dans ${folder}`);
}

/** The app's reader, without the alert that tells the owner his key ran out. */
function loadReader() {
  const { loadTsModule } = require('../tests/helpers/load-ts-module');
  const { stubModule } = require('../tests/helpers/stub-module');
  stubModule('@/lib/alerts/owner-alert', { isCreditRefusal: () => false, reportCreditRefusal: async () => {} });
  return loadTsModule('src/lib/vision/read-cut-list.ts').readCutList;
}

async function run(folder) {
  const key = process.env.OPENROUTER_TEST_KEY;
  if (!key) fail('OPENROUTER_TEST_KEY manque (fichier cle.env).');
  const truthFile = path.join(folder, 'verite.json');
  if (!fs.existsSync(truthFile)) fail(`${truthFile} manque : ce sont les fiches corrigées à la main.`);
  const truth = JSON.parse(fs.readFileSync(truthFile, 'utf8'));
  const models = option('models', MODELS.join(',')).split(',');
  const repeat = positiveNumber('repeat', 1);
  const budget = positiveNumber('budget', 5);
  const photosAtOnce = Math.ceil(positiveNumber('at-once', 5));
  const reasoningEffort = option('effort', 'low');

  process.env.OPENROUTER_API_KEY = key;
  const readCutList = loadReader();

  // OpenRouter gives the price of each call in its answer; the reader does not keep it.
  const call = new AsyncLocalStorage();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.stringify({ ...JSON.parse(init.body), usage: { include: true } });
    const res = await realFetch(url, { ...init, body });
    const usage = (await res.clone().json().catch(() => null))?.usage;
    if (typeof usage?.cost === 'number') call.getStore().cost += usage.cost;
    return res;
  };

  const reads = [];
  let spent = 0;
  const readWith = (model, { name, turn, image, expected }) => {
    const meter = { cost: 0 };
    return call.run(meter, async () => {
      const startedAt = Date.now();
      // The reader takes the model from the environment before its first await.
      process.env.OPENROUTER_MODEL = model;
      const answer = await readCutList(image, { readPanel: true, diagnose: true, reasoningEffort, timeoutMs: 90_000 })
        .catch((error) => ({ status: 'error', diag: { category: error.message } }));
      const got = answer.status === 'ok' ? answer.pieces.map(toLine) : null;
      return {
        name, turn, model, got, cost: meter.cost, seconds: (Date.now() - startedAt) / 1000,
        // The image's share tells whether a finer image was really read as one.
        tokens: answer.diag?.tokens,
        failure: got ? null : answer.diag?.category || answer.status,
        httpStatus: got ? undefined : answer.httpStatus,
        score: scoreSheet(expected, got),
      };
    });
  };

  // Every model reads the same photos, whenever the budget stops the run.
  const jobs = Object.entries(truth).flatMap(([name, expected]) => {
    const mime = MIME[path.extname(name).toLowerCase()];
    const image = `data:${mime};base64,${fs.readFileSync(path.join(folder, name)).toString('base64')}`;
    return Array.from({ length: repeat }, (_, i) => ({ name, turn: i + 1, image, expected }));
  });
  const nextJob = jobs.values();
  const worker = async () => {
    for (const job of nextJob) {
      if (spent >= budget) return;
      const done = await Promise.all(models.map((model) => readWith(model, job)));
      reads.push(...done);
      spent += done.reduce((total, read) => total + read.cost, 0);
      console.log(`${job.name} (${job.turn}/${repeat}) : ${spent.toFixed(3)} $ dépensés`);
    }
  };
  await Promise.all(Array.from({ length: photosAtOnce }, worker));
  if (reads.length < jobs.length * models.length) {
    console.log(`Budget de ${budget} $ atteint : ${reads.length / models.length} lectures sur ${jobs.length} par modèle.`);
  }

  const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
  const table = models.map((model) => {
    const own = reads.filter((read) => read.model === model);
    const lines = sum(own, (read) => read.score.lines) || 1;
    return {
      modele: model,
      'lignes justes %': Number(((100 * sum(own, (read) => read.score.right)) / lines).toFixed(1)),
      'fiches parfaites': `${own.filter((read) => read.score.perfect).length}/${own.length}`,
      'mesures fausses': sum(own, (read) => read.score.wrongSize),
      'quantites fausses': sum(own, (read) => read.score.wrongQuantity),
      'chants faux': sum(own, (read) => read.score.wrongEdges),
      oubliees: sum(own, (read) => read.score.missing),
      inventees: sum(own, (read) => read.score.extra),
      'lectures ratees': own.filter((read) => read.failure).length,
      'jetons lus/photo': Math.round(sum(own, (read) => read.tokens?.prompt ?? 0) / (own.filter((read) => read.tokens?.prompt).length || 1)),
      'secondes/photo': Number((sum(own, (read) => read.seconds) / (own.length || 1)).toFixed(1)),
      // The average hides a read that thinks past the bot's 40 s, or nearly to max_tokens (8000).
      'plus lente (s)': Number(Math.max(0, ...own.map((read) => read.seconds)).toFixed(1)),
      'jetons ecrits max': Math.max(0, ...own.map((read) => read.tokens?.completion ?? 0)),
      '$/1000 photos': Number(((1000 * sum(own, (read) => read.cost)) / (own.length || 1)).toFixed(2)),
    };
  }).sort((a, b) => b['lignes justes %'] - a['lignes justes %']);
  console.table(table);

  const out = path.join(folder, `resultats-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(out, JSON.stringify({ reasoningEffort, spent, table, reads }, null, 2));
  console.log(`Détail de chaque lecture : ${out}`);
}

async function main() {
  const command = process.argv[2];
  if (command === 'photos') return copyPhotos(photosFolder());
  if (command === 'run') return run(photosFolder());
  return fail('Commande : photos <dossier> ou run <dossier>.');
}

main().catch((error) => fail(error.stack || String(error)));
