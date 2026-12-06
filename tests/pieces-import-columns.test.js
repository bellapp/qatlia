const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// A list with a title line is read by its titles: any order, French, English
// or Arabic, with material, edge banding per side, rotation and colour. Both
// CSV exports of QatliA open again with « Importer un fichier » without losing
// anything (lot 2 of the file import).

const { parsePieceRows, splitImportText } = loadTsModule('src/lib/pieces/import-parser.ts');
const { readPiecesFile } = loadTsModule('src/lib/pieces/import-file.ts');
const { piecesListCsv, atelierPiecesCsv } = loadTsModule('src/lib/pieces/export-csv.ts');
const { translate } = loadTsModule('src/i18n/index.ts');

const parseText = (text, unit = 'cm') =>
  parsePieceRows({ rows: splitImportText(text), unit, defaultMaterial: 'mdf', defaultName: (i) => `Pièce ${i}` });

const NO_EDGES = { top: false, bottom: false, left: false, right: false };

test('titles in any order, with material and edges marked x, 1, oui or نعم', () => {
  const result = parseText(
    [
      'Chant haut;Quantité;Matériau;Largeur;Nom;Hauteur;Chant gauche',
      'x;2;Mélaminé;56;Côté;72;',
      ';1;plywood;44;Porte;198;oui',
      '1;3;;30;Tablette;60;نعم',
    ].join('\n')
  );
  assert.equal(result.ignoredLines, 0);
  assert.deepEqual(
    result.importedPieces.map(({ name, height, width, quantity, material, edges }) => ({ name, height, width, quantity, material, edges })),
    [
      { name: 'Côté', height: 72, width: 56, quantity: 2, material: 'melamine', edges: { ...NO_EDGES, top: true } },
      { name: 'Porte', height: 198, width: 44, quantity: 1, material: 'contreplaques', edges: { ...NO_EDGES, left: true } },
      // An empty material cell keeps the project's material.
      { name: 'Tablette', height: 60, width: 30, quantity: 3, material: 'mdf', edges: { ...NO_EDGES, top: true, left: true } },
    ]
  );
});

test('English and Arabic titles are read whatever the language of the app', () => {
  const english = parseText('Part,Length,Width,Qty,Top edge,Bottom edge\nSide,72,56,2,x,x');
  assert.deepEqual(english.importedPieces[0].edges, { ...NO_EDGES, top: true, bottom: true });
  assert.equal(english.importedPieces[0].name, 'Side');

  const arabic = parseText('القطعة;الطول;العرض;الكمية;المادة;حافة أعلى;حافة يمين\nجانب;72;56;2;ميلامين;x;1');
  assert.deepEqual(
    arabic.importedPieces.map(({ name, height, width, quantity, material, edges }) => ({ name, height, width, quantity, material, edges })),
    [{ name: 'جانب', height: 72, width: 56, quantity: 2, material: 'melamine', edges: { ...NO_EDGES, top: true, right: true } }]
  );
});

test('a unit written in the titles wins over the one chosen', () => {
  const result = parseText('Nom;Hauteur (mm);Largeur (mm);Quantité\nCôté;720;560;2', 'cm');
  assert.deepEqual([result.importedPieces[0].height, result.importedPieces[0].width], [72, 56]);
});

test('with titles, a missing quantity column means one piece; a title above them is ignored', () => {
  const result = parseText('Cuisine Alami\nNom;Hauteur;Largeur\nCôté;72;56\nPorte;198;44');
  assert.deepEqual(result.importedPieces.map((p) => [p.name, p.quantity]), [['Côté', 1], ['Porte', 1]]);
  assert.equal(result.ignoredLines, 1);
});

test('a line without titles is still read by position, as before', () => {
  const result = parseText('Côté;72;56;2\nPorte;198;44;1');
  assert.deepEqual(result.importedPieces.map((p) => [p.name, p.height, p.width, p.quantity]), [['Côté', 72, 56, 2], ['Porte', 198, 44, 1]]);
  assert.equal(result.importedPieces[0].edges, undefined, 'no edge columns, no edges invented');
});

const PIECES = [
  { name: 'Côté, gauche', height: 72, width: 56.5, quantity: 2, material: 'melamine', color: '#AABBCC', edges: { top: true, bottom: false, left: true, right: false } },
  { name: 'Porte "haute"; vitrée', height: 198, width: 44, quantity: 1, material: 'stratifié', color: '#112233', edges: { top: true, bottom: true, left: true, right: true }, rotatable: false },
  { name: 'رف', height: 60, width: 30, quantity: 4, material: 'mdf', color: '#445566', edges: { top: false, bottom: false, left: false, right: false } },
  { name: "Étagère d'angle", height: 40, width: 30, quantity: 3, material: 'contreplaques', color: '#778899' },
];

const kept = ({ name, height, width, quantity, material, edges }) => ({
  name,
  height,
  width,
  quantity,
  material,
  edges: { ...NO_EDGES, ...(edges ? { top: !!edges.top, bottom: !!edges.bottom, left: !!edges.left, right: !!edges.right } : {}) },
});

async function reimport(name, text, unit) {
  const read = await readPiecesFile(new File([text], name));
  assert.equal(read.ok, true);
  // Chosen unit and material deliberately different: the file must carry its own.
  return parsePieceRows({ rows: read.rows, unit, defaultMaterial: 'verre' });
}

for (const locale of ['fr', 'en', 'ar']) {
  for (const unit of ['cm', 'mm']) {
    test(`the pieces list export (${locale}, ${unit}) opens again with nothing lost`, async () => {
      const header = translate(locale, 'pieces.exportCsvHeader', { unit });
      const csv = '﻿' + piecesListCsv(PIECES, unit, header);
      const result = await reimport(`qatlia_debit_1.csv`, csv, unit === 'cm' ? 'mm' : 'cm');
      assert.equal(result.ignoredLines, 0);
      assert.deepEqual(result.importedPieces.map(kept), PIECES.map(kept));
      assert.deepEqual(result.importedPieces.map((p) => p.color), PIECES.map((p) => p.color));
    });
  }
}

test('the atelier export opens again with nothing lost, rotation included', async () => {
  const csv = '﻿' + atelierPiecesCsv(PIECES);
  const result = await reimport('qatlia_pieces_1.csv', csv, 'mm');
  assert.equal(result.ignoredLines, 0);
  assert.deepEqual(result.importedPieces.map(kept), PIECES.map(kept));
  assert.deepEqual(result.importedPieces.map((p) => p.rotatable), [true, false, true, true]);
});
