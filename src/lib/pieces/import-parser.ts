import { toCanonicalCm, type DisplayUnit } from '@/lib/units';

export type MaterialType = 'mdf' | 'aluminium' | 'verre' | 'contreplaques' | 'melamine' | 'chene' | 'stratifié' | 'medium';

export interface ImportedPiece {
  id: string;
  name: string;
  height: number;
  width: number;
  quantity: number;
  material: MaterialType;
  rotatable: true;
}

interface ParseOptions {
  defaultMaterial: MaterialType;
  /**
   * The unit the pasted dimensions are written in, as explicitly selected by
   * the artisan for this project. There is no guessing from magnitude — a
   * legitimate 600 cm bar and a 600 mm offcut are only told apart by this
   * flag, never by a `value > 500` heuristic.
   */
  unit: DisplayUnit;
  /** Name for a line pasted without one, in the artisan's locale (1-based index). */
  defaultName?: (index: number) => string;
}

export interface ParsePiecesImportParams extends ParseOptions {
  input: string;
}

export interface ParsePieceRowsParams extends ParseOptions {
  /** One array of cells per line, as a pasted text or a spreadsheet gives them. */
  rows: string[][];
}

export interface ParsePiecesImportResult {
  importedPieces: ImportedPiece[];
  ignoredLines: number;
  summary: string;
}

const HEADER_TOKENS = new Set([
  'nom',
  'reference',
  'référence',
  'hauteur',
  'largeur',
  'quantite',
  'quantité',
  'qty',
]);

/**
 * A quote only opens a quoted cell at the start of that cell, as in CSV. Inside
 * a word it is an apostrophe: « Porte d'entrée » is a name, not the start of a
 * quoted cell that would swallow the rest of the line.
 */
function opensQuote(line: string, index: number, cellStart: number): boolean {
  const char = line[index];
  return (char === '"' || char === '\'') && line.slice(cellStart, index).trim() === '';
}

function detectDelimiter(line: string): ';' | '\t' | ',' {
  let quote: string | null = null;
  let cellStart = 0;
  let hasSemicolon = false;
  let hasTab = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (quote !== null) {
      if (char === quote && line[index + 1] === quote) index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (opensQuote(line, index, cellStart)) {
      quote = char;
      continue;
    }
    if (char === '\t') hasTab = true;
    if (char === ';') hasSemicolon = true;
    if (char === '\t' || char === ';' || char === ',') cellStart = index + 1;
  }

  if (hasTab) return '\t';
  if (hasSemicolon) return ';';
  return ',';
}

function splitRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quote: string | null = null;
  let cellStart = 0;
  const delimiter = detectDelimiter(line);

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (quote !== null) {
      if (char === quote && line[index + 1] === quote) {
        current += char;
        index += 1;
      } else if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }

    if (opensQuote(line, index, cellStart)) {
      quote = char;
      continue;
    }

    if (char === delimiter) {
      cells.push(current.trim());
      current = '';
      cellStart = index + 1;
      continue;
    }

    current += char;
  }

  cells.push(current.trim());
  return cells;
}

/**
 * The lines of a pasted text or a text file, split into cells; blank lines
 * dropped. A line is not trimmed as a whole: an Excel copy whose name cell is
 * empty starts with a tab, and that tab keeps the figures in their columns.
 */
export function splitImportText(input: string): string[][] {
  return input
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map(splitRow);
}

function normalizeLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

function isHeaderRow(cells: string[]): boolean {
  const labels = cells.filter((cell) => cell !== '');
  if (labels.length < 4) return false;
  return labels.slice(0, 4).every((cell) => HEADER_TOKENS.has(normalizeLabel(cell)));
}

function parseNumber(value: string | undefined): number | null {
  if (value === undefined) return null;
  const normalized = value.trim().replace(/\s+/g, '').replace(',', '.');
  if (normalized === '') return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function normalizeDimensions(height: number, width: number, unit: DisplayUnit): [number, number] {
  const round = (value: number) => Math.round(toCanonicalCm(value, unit) * 10) / 10;
  return [round(height), round(width)];
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count > 1 ? plural : singular}`;
}

const isBlank = (cells: string[]) => cells.every((cell) => cell.trim() === '');

/**
 * Columns left empty on every line come off the left: a sheet whose list
 * starts in column B reads like one that starts in column A. Never so many
 * that a line would lose one of its four columns: in a list where no piece
 * has a name, the empty name column stays. A line with a single filled cell
 * does not count: a title alone in B1 (« Cuisine Alami ») does not hold the
 * list in its empty column A.
 */
function dropLeadingEmptyColumns(rows: string[][]): string[][] {
  const offsets = rows.flatMap((cells) => {
    if (cells.filter((cell) => cell.trim() !== '').length < 2) return [];
    const first = cells.findIndex((cell) => cell.trim() !== '');
    let last = cells.length - 1;
    while (last > first && cells[last].trim() === '') last -= 1;
    return last >= 3 ? [Math.min(first, last - 3)] : [];
  });
  const offset = offsets.length > 0 ? Math.min(...offsets) : 0;
  return offset > 0 ? rows.map((cells) => cells.slice(offset)) : rows;
}

/**
 * The name, height, width and quantity of a line, read by position: an empty
 * name cell stays an empty name, it never shifts the figures one column left
 * (« 12;60;40 » is a reference without a quantity, not a 12 × 60 piece).
 */
function readLine(cells: string[]): { name: string; height: number; width: number; quantity: number } | null {
  const [rawName = '', rawHeight, rawWidth, rawQuantity] = cells;
  const height = parseNumber(rawHeight);
  const width = parseNumber(rawWidth);
  const quantity = parseNumber(rawQuantity);
  if (height === null || width === null || quantity === null) return null;
  return { name: rawName, height, width, quantity };
}

/**
 * Turns lines of cells — a pasted list, a CSV file or the first sheet of an
 * Excel file — into pieces. Columns: name, height, width, quantity. A first
 * line made of those titles is skipped; any other line that cannot be read is
 * counted as ignored.
 */
export function parsePieceRows({
  rows,
  defaultMaterial,
  unit,
  defaultName = (index) => `Pièce ${index}`,
}: ParsePieceRowsParams): ParsePiecesImportResult {
  const importedPieces: ImportedPiece[] = [];
  let ignoredLines = 0;
  const lines = dropLeadingEmptyColumns(rows);

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const cells = lines[lineIndex];

    if (isBlank(cells)) {
      ignoredLines += 1;
      continue;
    }

    if (lineIndex === 0 && isHeaderRow(cells)) {
      continue;
    }

    const line = readLine(cells);
    if (line === null) {
      ignoredLines += 1;
      continue;
    }

    const [normalizedHeight, normalizedWidth] = normalizeDimensions(line.height, line.width, unit);

    importedPieces.push({
      id: `import_${importedPieces.length + 1}`,
      name: line.name.replace(/^["']|["']$/g, '').trim() || defaultName(importedPieces.length + 1),
      height: normalizedHeight,
      width: normalizedWidth,
      quantity: Math.max(1, Math.round(line.quantity)),
      material: defaultMaterial,
      rotatable: true,
    });
  }

  return {
    importedPieces,
    ignoredLines,
    summary: `${pluralize(importedPieces.length, 'pièce importée', 'pièces importées')} · ${pluralize(ignoredLines, 'ligne ignorée', 'lignes ignorées')}`,
  };
}

/** A pasted list of pieces (Excel copy with tabs, or `;` / `,` separated text). */
export function parsePiecesImport({ input, ...options }: ParsePiecesImportParams): ParsePiecesImportResult {
  return parsePieceRows({ rows: splitImportText(input), ...options });
}
