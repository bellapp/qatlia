const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// The handle column (اليد) of a client's measure sheet, read from the photo
// (design 2026-12-03, « Saisie »): a dash means the piece has a handle, a
// blank means it has none. `SYSTEM_PROMPT` serves every photo read in
// production, the site's and the WhatsApp bot's, so the existing rules stay
// exactly as they were and only rule 6 and an optional field are added.

const ROOT = path.resolve(__dirname, '..');
const ATELIER_SRC = fs.readFileSync(path.join(ROOT, 'src/app/(site)/atelier/page.tsx'), 'utf8');
const IMAGE = `data:image/png;base64,${'a'.repeat(64)}`;

const { readCutList, applyHandleColumnGuard, SYSTEM_PROMPT } = loadTsModule('src/lib/vision/read-cut-list.ts');

async function read(modelAnswer) {
  const keys = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_MODEL'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  process.env.OPENROUTER_API_KEY = 'or_real';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(modelAnswer) } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  try {
    return await readCutList(IMAGE);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const row = (extra = {}) => ({ name: 'Côté', height: 200, width: 60, quantity: 1, ...extra });

test('handle:false gives noHandle, true or absent gives nothing', async () => {
  const { status, pieces } = await read({
    pieces: [row({ handle: false }), row({ handle: true }), row()],
  });
  assert.equal(status, 'ok');
  assert.equal(pieces[0].noHandle, true);
  assert.equal('noHandle' in pieces[1], false);
  assert.equal('noHandle' in pieces[2], false);
});

test('only a literal false counts: "false", 0, null and "" give nothing', async () => {
  const { pieces } = await read({
    pieces: [row({ handle: 'false' }), row({ handle: 0 }), row({ handle: null }), row({ handle: '' }), row({ handle: false })],
  });
  assert.deepEqual(
    pieces.map((p) => p.noHandle),
    [undefined, undefined, undefined, undefined, true],
  );
});

test('an all-blank handle column is ignored', async () => {
  const { status, pieces } = await read({
    pieces: [row({ handle: false }), row({ name: 'Fond', handle: false }), row({ name: 'Étagère', handle: false })],
  });
  assert.equal(status, 'ok');
  assert.equal(pieces.length, 3);
  for (const piece of pieces) assert.equal('noHandle' in piece, false);
});

test('the guard removes noHandle only when every piece has it', () => {
  const noHandle = { name: 'A', height: 1, width: 1, quantity: 1, noHandle: true };
  const withHandle = { name: 'B', height: 2, width: 2, quantity: 1 };

  const all = [noHandle, { ...noHandle, name: 'C' }];
  const cleaned = applyHandleColumnGuard(all);
  assert.deepEqual(cleaned, [
    { name: 'A', height: 1, width: 1, quantity: 1 },
    { name: 'C', height: 1, width: 1, quantity: 1 },
  ]);
  assert.equal(all[0].noHandle, true, 'the list given is not changed');

  const mixed = [noHandle, withHandle];
  assert.deepEqual(applyHandleColumnGuard(mixed), [noHandle, withHandle]);
  assert.deepEqual(applyHandleColumnGuard([withHandle]), [withHandle]);
  assert.deepEqual(applyHandleColumnGuard([]), []);
});

test('a mix of dashes and blanks keeps the blanks as noHandle, other fields untouched', async () => {
  const { pieces } = await read({
    pieces: [row({ handle: false, edgesHeight: 1, edgesWidth: 0 }), row({ handle: true, quantity: 3 })],
  });
  assert.deepEqual(pieces[0], {
    name: 'Côté',
    height: 200,
    width: 60,
    quantity: 1,
    edges: { left: true, right: false, top: false, bottom: false },
    noHandle: true,
  });
  assert.deepEqual(pieces[1], { name: 'Côté', height: 200, width: 60, quantity: 3 });
});

test('a sheet without a handle column reads as before', async () => {
  const answer = {
    pieces: [
      { name: 'Pièce 3', height: '41.8', width: 38, quantity: '7', edgesHeight: 2, edgesWidth: 0 },
      { name: ' Côté G ', height: -60, width: 40, quantity: 0 },
      { name: '', height: 118, width: 48, quantity: 1, edgesHeight: 1, edgesWidth: 0 },
    ],
  };
  const { status, pieces } = await read(answer);
  assert.equal(status, 'ok');
  assert.deepEqual(pieces, [
    { name: '', height: 41.8, width: 38, quantity: 7, edges: { left: true, right: true, top: false, bottom: false } },
    { name: 'Côté G', height: 60, width: 40, quantity: 1 },
    { name: '', height: 118, width: 48, quantity: 1, edges: { left: true, right: false, top: false, bottom: false } },
  ]);
});

// The prompt as it was before the handle column, kept here on purpose: a line
// edited in SYSTEM_PROMPT must show up as a failure of this file.
const PREVIOUS_PROMPT = `Tu es un expert en lecture de fiches de débit pour menuisiers et artisans.
Tu dois analyser attentivement l'image et extraire les dimensions EXACTES de chaque ligne sous la convention : HAUTEUR (Y) × LARGEUR (X) = QUANTITÉ en CENTIMÈTRES (cm).

Règles impératives :
1. Extrais les cotes en centimètres (cm). Si l'image contient des millimètres (ex: 2300 x 1200 ou 418.00 x 380.00), convertis en centimètres (ex: 230 x 120, 41.8 x 38).
2. La quantité est le nombre à droite (ex: "418 x 380   7" -> height: 41.8, width: 38, quantity: 7), parfois entouré d'un cercle (ex: "①" -> 1) ou écrit après une flèche (ex: "45 x 37 -> 4" -> quantity: 4). Si la fiche a une colonne de quantité (العدد, Qté, Nb), la quantité est TOUJOURS le nombre de cette colonne : un trait dans une colonne de chants, ou un trait au bout de la ligne après la quantité, n'est jamais une quantité, même s'il ressemble à un "1". Une ligne qui ne donne qu'un matériau ou une épaisseur (ex: "chêne 18mm", "5mm") n'est jamais une pièce.
3. "name" : le libellé écrit sur la ligne (ex: "Côté G"), recopié tel quel. Si la ligne n'en a pas, mets "" : n'invente jamais de nom.
4. Chants (bandes de chant) : ils se notent de trois façons, et SEULEMENT de ces trois façons :
   a) dans une colonne dédiée aux chants (en-tête حواف, تسفيط, Chants ou équivalent) ;
   b) sur une fiche sans colonne de chants, par des traits écrits au BOUT de la ligne, à droite de la quantité (ex: "262 x 70  ①  ||" : quantité 1 et 2 chants le long de la hauteur) ;
   c) sur une fiche sans colonne de chants ni traits au bout des lignes, par des traits tracés SOUS une cote (la cote est soulignée) : chaque trait sous un nombre est un chant le long de CE côté-là. Un trait sous la première cote = 1 chant le long de la hauteur, deux traits sous elle (soulignée deux fois) = 2 ; de même sous la deuxième cote pour la largeur. Ex: "45 x 37" avec un trait sous 45 et rien sous 37 : edgesHeight 1, edgesWidth 0 ; avec deux traits sous 37 seulement : edgesHeight 0, edgesWidth 2 ; avec deux traits sous chaque cote : edgesHeight 2, edgesWidth 2 ; aucune cote soulignée : 0 et 0.
   Une fiche suit UNE de ces façons : si elle a une colonne de chants, seule cette colonne compte ; sinon, si des lignes ont des traits au bout, seuls ces traits comptent ; c'est seulement sans l'une ni l'autre que les traits sous les cotes sont des chants.
   Pour chaque ligne, compte les chants ainsi marqués :
   - "edgesHeight" = nombre de chants le long de la HAUTEUR (côtés de la première cote) : "|" = 1, "||" = 2, ou le nombre de traits sous la première cote (façon c) ;
   - "edgesWidth" = nombre de chants le long de la LARGEUR (côtés de la deuxième cote) : "—" = 1, "=" = 2, ou le nombre de traits sous la deuxième cote (façon c) ;
   - un rectangle "□" = 4 chants : edgesHeight 2 et edgesWidth 2 ; "⊐" ou "[" = 3 chants : edgesHeight 1 et edgesWidth 2 ;
   - ligne sans marque (case vide, rien après la quantité, aucune cote soulignée), ou marque illisible : edgesHeight 0 et edgesWidth 0. Les lignes du quadrillage ne sont jamais des chants. N'invente jamais de chant.
   - SEULES les marques des façons a), b) ou c) comptent. Un signe « = » écrit SUR la ligne des cotes, entre les dimensions et la quantité (ex: "88 x 32 = 4"), est un signe égal qui sépare la quantité : ce n'est JAMAIS un chant ; ne le confonds pas avec deux traits tracés SOUS un nombre (façon c). De même, un « x », « × », « - », « / » ou une flèche entre les cotes et la quantité n'est jamais un chant.
5. Retourne STRICTEMENT un objet JSON :
{
  "pieces": [
    { "name": "", "height": 230, "width": 120, "quantity": 2, "edgesHeight": 0, "edgesWidth": 0 },
    { "name": "", "height": 118, "width": 48, "quantity": 1, "edgesHeight": 1, "edgesWidth": 0 },
    { "name": "Côté G", "height": 41.8, "width": 38, "quantity": 7, "edgesHeight": 2, "edgesWidth": 0 },
    { "name": "", "height": 53.1, "width": 48, "quantity": 4, "edgesHeight": 0, "edgesWidth": 1 },
    { "name": "", "height": 51.3, "width": 48, "quantity": 2, "edgesHeight": 2, "edgesWidth": 2 }
  ]
}`;

const RULE_6 =
  '6. Poignée : si la fiche a une colonne de poignée (en-tête اليد, يد, Poignée ou P), ajoute à CHAQUE ligne un champ "handle" : true si la case de cette colonne porte une marque (tiret, trait, croix, coche), false si elle est vide. La marque de la colonne de poignée n\'est JAMAIS un chant et n\'est jamais une quantité : les chants se lisent seulement selon la règle 4. Si la fiche n\'a pas de colonne de poignée, n\'ajoute PAS de champ "handle".';

test('the prompt adds the handle column without touching the edge rules', () => {
  assert.ok(SYSTEM_PROMPT.includes('اليد'));
  assert.ok(SYSTEM_PROMPT.includes('poignée'));
  assert.ok(SYSTEM_PROMPT.includes('"handle"'));
  // The handle column's mark is never an edge.
  assert.match(SYSTEM_PROMPT, /poignée[^\n]*jamais un chant/i);
  assert.match(SYSTEM_PROMPT, /JAMAIS un chant et n'est jamais une quantité/);

  // Rule 6 comes after rule 5, as given.
  assert.ok(SYSTEM_PROMPT.endsWith(`\n${RULE_6}`));
  assert.ok(SYSTEM_PROMPT.indexOf(RULE_6) > SYSTEM_PROMPT.indexOf('5. Retourne STRICTEMENT'));

  // Everything that was there is still there, verbatim, in the same order.
  assert.ok(SYSTEM_PROMPT.startsWith(PREVIOUS_PROMPT), 'rules 1 to 5 are unchanged');
  for (const line of PREVIOUS_PROMPT.split('\n')) {
    assert.ok(SYSTEM_PROMPT.includes(line), `line lost: ${line.slice(0, 60)}`);
  }
  assert.equal(SYSTEM_PROMPT, `${PREVIOUS_PROMPT}\n${RULE_6}`);
});

test('atelier keeps noHandle from the read', () => {
  const start = ATELIER_SRC.indexOf('const readPieces = (offset: number): Piece[]');
  assert.ok(start > 0);
  const body = ATELIER_SRC.slice(start, ATELIER_SRC.indexOf('setPieces((prev) =>', start));
  assert.match(body, /noHandle\?: boolean/);
  assert.match(body, /\.\.\.\(p\.noHandle === true \? \{ noHandle: true \} : \{\}\)/);
  // No grain field from the read: it would lock the grain on an ordinary grained panel.
  assert.doesNotMatch(body, /grainDirection|\bgrain:/);
});
