/**
 * Reading a file of pieces chosen on the device: a CSV (or any text export) or
 * the first sheet of an Excel .xlsx. The file never leaves the browser. Both
 * give lines of cells, read by the same rules as a pasted list
 * (`parsePieceRows`).
 *
 * The Excel reader (read-excel-file, MIT) is loaded only when an .xlsx is
 * chosen, so the atelier does not carry it otherwise.
 */

import { splitImportText } from './import-parser';

/**
 * What the file picker offers. The MIME types sit next to the extensions:
 * some Android pickers filter on them only. Old .xls files are refused with
 * their own message.
 */
export const PIECES_FILE_ACCEPT = [
  '.csv',
  '.tsv',
  '.txt',
  '.xlsx',
  '.xls',
  'text/csv',
  'text/comma-separated-values',
  'text/tab-separated-values',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
].join(',');

/** A cut list is a few kilobytes; anything far bigger is not one. */
export const PIECES_FILE_MAX_BYTES = 5 * 1024 * 1024;

export type PiecesFileKind = 'text' | 'xlsx' | 'xls';

export type PiecesFileError = 'unsupported' | 'xls' | 'tooLarge' | 'unreadable';

export type ReadPiecesFileResult = { ok: true; rows: string[][] } | { ok: false; error: PiecesFileError };

/** A spreadsheet cell as read-excel-file gives it. */
type SheetCell = string | number | boolean | Date | null | undefined;

type ReadFirstSheet = (data: ArrayBuffer) => Promise<SheetCell[][]>;

export function piecesFileKind(fileName: string): PiecesFileKind | null {
  const extension = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (extension === 'csv' || extension === 'tsv' || extension === 'txt') return 'text';
  if (extension === 'xlsx') return 'xlsx';
  if (extension === 'xls') return 'xls';
  return null;
}

/**
 * The text of a CSV, whatever Excel saved it as: UTF-8 (with or without its
 * BOM), UTF-16 (« Texte Unicode »), or the Windows-1252 that « CSV (séparateur
 * : point-virgule) » uses on a French Windows. That last one cannot hold
 * Arabic: an Arabic list has to be saved as « CSV UTF-8 ».
 */
export function decodeTextFile(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    return new TextDecoder('windows-1252').decode(body);
  }
}

function cellText(cell: SheetCell): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return '';
  return String(cell).replace(/\s+/g, ' ').trim();
}

/** Spreadsheet rows as text cells; fully empty rows dropped, as blank lines are. */
export function sheetRowsToCells(rows: SheetCell[][]): string[][] {
  return rows.map((row) => row.map(cellText)).filter((cells) => cells.some((cell) => cell !== ''));
}

const readFirstSheetWithLibrary: ReadFirstSheet = async (data) => {
  const { readSheet } = await import('read-excel-file/universal');
  return (await readSheet(data)) as SheetCell[][];
};

/** Reads a chosen file into lines of cells, or says why it cannot. */
export async function readPiecesFile(
  file: Blob & { name: string },
  readFirstSheet: ReadFirstSheet = readFirstSheetWithLibrary
): Promise<ReadPiecesFileResult> {
  const kind = piecesFileKind(file.name);
  if (kind === null) return { ok: false, error: 'unsupported' };
  if (kind === 'xls') return { ok: false, error: 'xls' };
  if (file.size > PIECES_FILE_MAX_BYTES) return { ok: false, error: 'tooLarge' };

  try {
    const data = await file.arrayBuffer();
    if (kind === 'text') return { ok: true, rows: splitImportText(decodeTextFile(new Uint8Array(data))) };
    return { ok: true, rows: sheetRowsToCells(await readFirstSheet(data)) };
  } catch {
    return { ok: false, error: 'unreadable' };
  }
}
