const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// parsePiecesImport() no longer guesses the input unit from magnitude
// (`value > 500 ? value / 10 : value`). The caller must pass an explicit
// `unit: 'cm' | 'mm'`, and every parsed dimension is converted through
// src/lib/units.ts exactly once. Delimiter/decimal parsing and deterministic
// ids are unaffected by the unit boundary.

test('parsePiecesImport with explicit unit "cm" supports optional header, mixed delimiters, decimal comma and quoting, without any mm heuristic', () => {
  const { parsePiecesImport } = loadTsModule('src/lib/pieces/import-parser.ts');

  const result = parsePiecesImport({
    input: [
      'Nom;Hauteur;Largeur;Quantité',
      '"Joue TV";230;45,5;2',
      'Tablette\t380\t300\t1',
      'Façade,720,597,3',
      'Invalide;abc;20;1',
      ';;;;',
      '"Traverse";1200;320;1',
    ].join('\n'),
    unit: 'cm',
    defaultMaterial: 'mdf',
  });

  assert.equal(result.importedPieces.length, 4);
  assert.deepEqual(
    result.importedPieces.map((piece) => ({
      id: piece.id,
      name: piece.name,
      height: piece.height,
      width: piece.width,
      quantity: piece.quantity,
      material: piece.material,
      rotatable: piece.rotatable,
    })),
    [
      { id: 'import_1', name: 'Joue TV', height: 230, width: 45.5, quantity: 2, material: 'mdf', rotatable: true },
      { id: 'import_2', name: 'Tablette', height: 380, width: 300, quantity: 1, material: 'mdf', rotatable: true },
      // No >500 heuristic: with an explicit cm unit, 720 and 597 stay cm.
      { id: 'import_3', name: 'Façade', height: 720, width: 597, quantity: 3, material: 'mdf', rotatable: true },
      { id: 'import_4', name: 'Traverse', height: 1200, width: 320, quantity: 1, material: 'mdf', rotatable: true },
    ]
  );
  assert.match(result.summary, /4 pièces importées/i);
  assert.match(result.summary, /2 lignes ignorées/i);
});

test('parsePiecesImport with explicit unit "mm" always converts every row to cm, regardless of magnitude', () => {
  const { parsePiecesImport } = loadTsModule('src/lib/pieces/import-parser.ts');

  const result = parsePiecesImport({
    input: [
      '"Joue TV";2300;455;2',
      'Petite pièce;80;50;1',
    ].join('\n'),
    unit: 'mm',
    defaultMaterial: 'mdf',
  });

  assert.equal(result.importedPieces.length, 2);
  // 2300 mm -> 230 cm, 455 mm -> 45.5 cm, even though a small mm value like
  // 80 (-> 8 cm) would previously have been left alone by the >500 heuristic.
  assert.equal(result.importedPieces[0].height, 230);
  assert.equal(result.importedPieces[0].width, 45.5);
  assert.equal(result.importedPieces[1].height, 8);
  assert.equal(result.importedPieces[1].width, 5);
});

test('parsePiecesImport preserves legitimate large centimetre dimensions unchanged when unit is explicitly "cm"', () => {
  const { parsePiecesImport } = loadTsModule('src/lib/pieces/import-parser.ts');

  const result = parsePiecesImport({
    input: 'Panneau latéral;230;120;2',
    unit: 'cm',
    defaultMaterial: 'mdf',
  });

  assert.equal(result.importedPieces.length, 1);
  assert.equal(result.importedPieces[0].height, 230);
  assert.equal(result.importedPieces[0].width, 120);

  // A genuinely long 1D bar (600 cm) must never be silently reinterpreted as
  // 60 cm just because it is a "big" number.
  const longBar = parsePiecesImport({
    input: 'Barre longue;600;10;1',
    unit: 'cm',
    defaultMaterial: 'mdf',
  });
  assert.equal(longBar.importedPieces[0].height, 600);
});

test('a line without a name keeps its figures in their columns and gets the default name', () => {
  const { parsePiecesImport } = loadTsModule('src/lib/pieces/import-parser.ts');

  const result = parsePiecesImport({
    // An Excel copy whose name cell is empty starts with a tab; a CSV with a comma.
    input: ['Porte\t198\t44\t2', '\t60\t30\t4', ';72;56;1', ',40,20,3'].join('\n'),
    unit: 'cm',
    defaultMaterial: 'mdf',
    defaultName: (index) => `Pièce ${index}`,
  });

  assert.deepEqual(
    result.importedPieces.map(({ name, height, width, quantity }) => ({ name, height, width, quantity })),
    [
      { name: 'Porte', height: 198, width: 44, quantity: 2 },
      { name: 'Pièce 2', height: 60, width: 30, quantity: 4 },
      { name: 'Pièce 3', height: 72, width: 56, quantity: 1 },
      { name: 'Pièce 4', height: 40, width: 20, quantity: 3 },
    ]
  );
  assert.equal(result.ignoredLines, 0);
});

test('a list where no piece has a name keeps its empty name column', () => {
  const { parsePiecesImport } = loadTsModule('src/lib/pieces/import-parser.ts');

  const result = parsePiecesImport({ input: '\t60\t30\t4\n\t72\t56\t1', unit: 'cm', defaultMaterial: 'mdf' });

  assert.deepEqual(result.importedPieces.map((p) => [p.height, p.width, p.quantity]), [[60, 30, 4], [72, 56, 1]]);
});

test('a reference without a quantity is ignored, never read as a smaller piece', () => {
  const { parsePiecesImport } = loadTsModule('src/lib/pieces/import-parser.ts');

  const result = parsePiecesImport({ input: '12;60;40', unit: 'cm', defaultMaterial: 'mdf' });

  assert.equal(result.importedPieces.length, 0);
  assert.equal(result.ignoredLines, 1);
});

test('an apostrophe inside a name is a letter, not the start of a quoted cell', () => {
  const { parsePiecesImport } = loadTsModule('src/lib/pieces/import-parser.ts');

  const result = parsePiecesImport({
    input: ["Porte d'entrée\t200\t90\t1", "Étagère d'angle;40;30;2", '"Tiroir; bas";15;40;3'].join('\n'),
    unit: 'cm',
    defaultMaterial: 'mdf',
  });

  assert.deepEqual(result.importedPieces.map((p) => p.name), ["Porte d'entrée", "Étagère d'angle", 'Tiroir; bas']);
  assert.equal(result.importedPieces[2].quantity, 3);
});

test('parsePiecesImport ignores blank input and preserves stable ids for the same valid row order', () => {
  const { parsePiecesImport } = loadTsModule('src/lib/pieces/import-parser.ts');

  const first = parsePiecesImport({
    input: '\nPorte;198;44;2\n\n',
    unit: 'cm',
    defaultMaterial: 'mdf',
  });
  const second = parsePiecesImport({
    input: 'Porte;198;44;2',
    unit: 'cm',
    defaultMaterial: 'mdf',
  });

  assert.equal(first.importedPieces.length, 1);
  assert.equal(first.importedPieces[0].id, 'import_1');
  assert.equal(second.importedPieces[0].id, 'import_1');
  assert.match(first.summary, /1 pièce importée/i);
  assert.match(first.summary, /0 ligne ignorée/i);
});
