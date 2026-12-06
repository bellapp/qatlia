import { toCanonicalCm, type DisplayUnit } from '@/lib/units';
import type { MaterialType } from '@/lib/cutting/binpacking';
import {
  forbidsRotation,
  isMarked,
  readColor,
  readHeader,
  readMaterial,
  type ColumnMap,
  type EdgeSide,
} from './import-columns';

export type { MaterialType };

export interface ImportedPiece {
  id: string;
  name: string;
  height: number;
  width: number;
  quantity: number;
  material: MaterialType;
  rotatable: boolean;
  /** Banded sides, when the list has edge columns. */
  edges?: Record<EdgeSide, boolean>;
  /** The piece colour, when the list has a colour column (« #RRGGBB »). */
  color?: string;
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
interface ReadLine {
  name: string;
  height: number;
  width: number;
  quantity: number;
  material?: MaterialType;
  rotatable?: boolean;
  edges?: Record<EdgeSide, boolean>;
  color?: string;
}

function readLine(cells: string[]): ReadLine | null {
  const [rawName = '', rawHeight, rawWidth, rawQuantity] = cells;
  const height = parseNumber(rawHeight);
  const width = parseNumber(rawWidth);
  const quantity = parseNumber(rawQuantity);
  if (height === null || width === null || quantity === null) return null;
  return { name: rawName, height, width, quantity };
}

/**
 * A line read through its title line. A missing or empty quantity is 1; a
 * quantity that is not a number makes the line unreadable, like a bad height.
 */
function readMappedLine(cells: string[], columns: ColumnMap): ReadLine | null {
  const cell = (index: number | undefined) => (index === undefined ? undefined : cells[index]);
  const height = parseNumber(cell(columns.height));
  const width = parseNumber(cell(columns.width));
  const rawQuantity = cell(columns.quantity)?.trim() ?? '';
  const quantity = rawQuantity === '' ? 1 : parseNumber(rawQuantity);
  if (height === null || width === null || quantity === null) return null;

  const sides = Object.keys(columns.edges) as EdgeSide[];
  const line: ReadLine = { name: cell(columns.name) ?? '', height, width, quantity };
  const material = readMaterial(cell(columns.material));
  if (material) line.material = material;
  if (columns.rotatable !== undefined) line.rotatable = !forbidsRotation(cell(columns.rotatable));
  if (sides.length > 0) {
    line.edges = { top: false, bottom: false, left: false, right: false };
    for (const side of sides) line.edges[side] = isMarked(cell(columns.edges[side]));
  }
  const color = readColor(cell(columns.color));
  if (color) line.color = color;
  return line;
}

/** How many lines a title line may sit under (a sheet title, a client name…). */
const HEADER_SEARCH_LINES = 5;

/** The title line among the first lines, if there is one. */
function findHeader(lines: string[][]): { index: number; columns: ColumnMap } | null {
  for (let index = 0; index < Math.min(lines.length, HEADER_SEARCH_LINES); index += 1) {
    const columns = readHeader(lines[index]);
    if (columns) return { index, columns };
  }
  return null;
}

/**
 * Turns lines of cells — a pasted list, a CSV file or the first sheet of an
 * Excel file — into pieces.
 *
 * With a title line (« Nom ; Hauteur ; Largeur ; Quantité », in French,
 * English or Arabic), columns are read by their titles, in any order, and may
 * add the material, the edge banding per side, rotation and colour; a unit in
 * the height or width title (« Hauteur (mm) ») wins over the one chosen.
 * Without one, the columns are name, height, width, quantity, by position.
 * Any line that cannot be read is counted as ignored.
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
  const header = findHeader(lines);
  const lineUnit = header?.columns.unit ?? unit;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const cells = lines[lineIndex];

    if (header && lineIndex === header.index) continue;

    if (isBlank(cells) || (header && lineIndex < header.index)) {
      ignoredLines += 1;
      continue;
    }

    const line = header ? readMappedLine(cells, header.columns) : readLine(cells);
    if (line === null) {
      ignoredLines += 1;
      continue;
    }

    const [normalizedHeight, normalizedWidth] = normalizeDimensions(line.height, line.width, lineUnit);

    importedPieces.push({
      id: `import_${importedPieces.length + 1}`,
      name: line.name.replace(/^["']|["']$/g, '').trim() || defaultName(importedPieces.length + 1),
      height: normalizedHeight,
      width: normalizedWidth,
      quantity: Math.max(1, Math.round(line.quantity)),
      material: line.material ?? defaultMaterial,
      rotatable: line.rotatable ?? true,
      ...(line.edges ? { edges: line.edges } : {}),
      ...(line.color ? { color: line.color } : {}),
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
