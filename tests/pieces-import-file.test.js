const test = require('node:test');
const assert = require('node:assert/strict');
const { zipSync, strToU8 } = require('fflate');
const { loadTsModule } = require('./helpers/load-ts-module');

// Importing a file of pieces chosen on the device: a CSV saved by Excel in any
// of its encodings, or the first sheet of an .xlsx. Both are read in the
// browser and go through the same column rules as a paste.

const { readPiecesFile, decodeTextFile, piecesFileKind } = loadTsModule('src/lib/pieces/import-file.ts');
const { parsePieceRows } = loadTsModule('src/lib/pieces/import-parser.ts');

const parse = (rows, unit = 'cm') => parsePieceRows({ rows, unit, defaultMaterial: 'melamine', defaultName: (i) => `Pièce ${i}` });
const summary = (result) => result.importedPieces.map(({ name, height, width, quantity }) => ({ name, height, width, quantity }));

async function importFile(name, bytes) {
  const read = await readPiecesFile(new File([bytes], name));
  assert.equal(read.ok, true, JSON.stringify(read));
  return parse(read.rows);
}

/** A real .xlsx: shared strings, numbers, an empty cell, as Excel writes them. */
function buildXlsx(sheetRowsXml, sharedStrings) {
  const files = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="Débit" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<sheetData>${sheetRowsXml}</sheetData></worksheet>`,
    'xl/sharedStrings.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      sharedStrings.map((s) => `<si><t>${s}</t></si>`).join('') +
      '</sst>',
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])));
}

const s = (ref, index) => `<c r="${ref}" t="s"><v>${index}</v></c>`;
const n = (ref, value) => `<c r="${ref}"><v>${value}</v></c>`;

test('a CSV saved by a French Excel (Windows-1252, semicolons) keeps its accents', async () => {
  const csv = 'Nom;Hauteur;Largeur;Quantité\r\nFaçade;72;59,7;2\r\nÉtagère d\'angle;40;30;1\r\n';
  const result = await importFile('debit.csv', Buffer.from(csv, 'latin1'));
  assert.deepEqual(summary(result), [
    { name: 'Façade', height: 72, width: 59.7, quantity: 2 },
    { name: 'Étagère d\'angle', height: 40, width: 30, quantity: 1 },
  ]);
  assert.equal(result.ignoredLines, 0);
});

test('a CSV UTF-8 with its BOM keeps Arabic names', async () => {
  const csv = '﻿جانب;72;56;2\nرف;60;30;3\n';
  const result = await importFile('قائمة.csv', Buffer.from(csv, 'utf8'));
  assert.deepEqual(summary(result), [
    { name: 'جانب', height: 72, width: 56, quantity: 2 },
    { name: 'رف', height: 60, width: 30, quantity: 3 },
  ]);
});

test('a UTF-16 « Texte Unicode » export from Excel is read too', async () => {
  const text = 'Porte\t198\t44\t2\r\n';
  const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  assert.equal(decodeTextFile(bytes), text);
  assert.deepEqual(summary(await importFile('liste.txt', bytes)), [{ name: 'Porte', height: 198, width: 44, quantity: 2 }]);
});

test('the first sheet of an .xlsx becomes pieces: titles skipped, numbers kept, an empty name named by default', async () => {
  const strings = ['Nom', 'Hauteur', 'Largeur', 'Quantité', 'Côté', 'Porte d\'angle'];
  const rows =
    `<row r="1">${s('A1', 0)}${s('B1', 1)}${s('C1', 2)}${s('D1', 3)}</row>` +
    `<row r="2">${s('A2', 4)}${n('B2', 72)}${n('C2', 56.5)}${n('D2', 2)}</row>` +
    `<row r="3">${s('A3', 5)}${n('B3', 198)}${n('C3', 44)}${n('D3', 1)}</row>` +
    `<row r="5">${n('B5', 60)}${n('C5', 30)}${n('D5', 4)}</row>`;
  const result = await importFile('Débit cuisine.xlsx', buildXlsx(rows, strings));
  assert.deepEqual(summary(result), [
    { name: 'Côté', height: 72, width: 56.5, quantity: 2 },
    { name: 'Porte d\'angle', height: 198, width: 44, quantity: 1 },
    { name: 'Pièce 3', height: 60, width: 30, quantity: 4 },
  ]);
  assert.equal(result.ignoredLines, 0, 'the empty row 4 is not a line of the list');
});

test('a sheet whose list starts in column B reads like one in column A', async () => {
  const rows =
    `<row r="2">${s('B2', 0)}${n('C2', 80)}${n('D2', 40)}${n('E2', 2)}</row>` +
    `<row r="3">${s('B3', 1)}${n('C3', 50)}${n('D3', 30)}${n('E3', 1)}</row>`;
  const result = await importFile('liste.xlsx', buildXlsx(rows, ['Joue', 'Tablette']));
  assert.deepEqual(summary(result).map((p) => p.name), ['Joue', 'Tablette']);
  assert.equal(result.importedPieces[0].height, 80);
});

test('a title alone above a list in column B does not hold the list in column A', async () => {
  const rows =
    `<row r="1">${s('B1', 0)}</row>` +
    `<row r="3">${s('B3', 1)}${n('C3', 80)}${n('D3', 40)}${n('E3', 2)}</row>` +
    `<row r="4">${n('C4', 50)}${n('D4', 30)}${n('E4', 1)}</row>`;
  const result = await importFile('cuisine.xlsx', buildXlsx(rows, ['Cuisine Alami', 'Joue']));
  assert.deepEqual(summary(result), [
    { name: 'Joue', height: 80, width: 40, quantity: 2 },
    { name: 'Pièce 2', height: 50, width: 30, quantity: 1 },
  ]);
  assert.equal(result.ignoredLines, 1, 'the title line is reported as ignored');
});

test('a list without names that starts in column B keeps its empty name column', () => {
  const result = parse([['', '', '60', '40', '2'], ['', '', '72', '56', '1']]);
  assert.deepEqual(result.importedPieces.map((p) => [p.name, p.height, p.width, p.quantity]), [
    ['Pièce 1', 60, 40, 2],
    ['Pièce 2', 72, 56, 1],
  ]);
});

test('files QatliA cannot read are refused with a reason, never half read', async () => {
  assert.deepEqual(await readPiecesFile(new File(['x'], 'plan.pdf')), { ok: false, error: 'unsupported' });
  assert.deepEqual(await readPiecesFile(new File(['x'], 'ancien.xls')), { ok: false, error: 'xls' });
  assert.deepEqual(await readPiecesFile(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'gros.csv')), { ok: false, error: 'tooLarge' });
  assert.deepEqual(await readPiecesFile(new File(['not a zip'], 'faux.xlsx')), { ok: false, error: 'unreadable' });
  assert.equal(piecesFileKind('LISTE.CSV'), 'text');
  assert.equal(piecesFileKind('sans-extension'), null);
});
