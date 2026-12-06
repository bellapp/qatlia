/**
 * The two CSV exports of a list of pieces. Each one opens again with
 * « Importer un fichier » without losing anything the import reads: name,
 * sizes, quantity, material, edge banding per side (and rotation, colour).
 * Their title lines use names `readHeader` knows (src/lib/pieces/import-columns.ts).
 *
 * Pure module: no React, no DOM.
 */

import type { Piece } from '@/lib/cutting/binpacking';
import { formatDisplayValue, type DisplayUnit } from '@/lib/units';

const EDGE_ORDER = ['top', 'bottom', 'left', 'right'] as const;

/**
 * RFC 4180: a cell holding a comma, a quote or a line break is quoted. A
 * semicolon or a tab too: the import guesses each line's separator, and
 * « Tiroir; bas » unquoted would make it pick « ; ».
 */
function csvCell(value: string): string {
  return /[",;\t\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function csvLine(cells: string[]): string {
  return cells.map(csvCell).join(',');
}

const edgeFlags = (piece: Piece) => EDGE_ORDER.map((side) => (piece.edges?.[side] ? '1' : '0'));

/**
 * The pieces list export (« Exporter en CSV » above the table): figures in the
 * project's unit, written in the title line; titles in the artisan's language
 * (`header`, from `pieces.exportCsvHeader`); data cells canonical — figures,
 * the stored name, the colour, the material code, 1/0 per banded side — so the
 * file means the same in every language.
 */
export function piecesListCsv(pieces: Piece[], unit: DisplayUnit, header: string): string {
  const lines = pieces.map((piece, index) =>
    csvLine([
      String(index + 1),
      formatDisplayValue(piece.height, unit),
      formatDisplayValue(piece.width, unit),
      String(piece.quantity || 1),
      piece.name || '',
      piece.color || '',
      piece.material || '',
      ...edgeFlags(piece),
    ])
  );
  return [header, ...lines].join('\n') + '\n';
}

/** Column titles of the atelier export: English codes, the same in every language. */
export const ATELIER_CSV_HEADER = [
  '#',
  'name',
  'quantity',
  'height_cm',
  'width_cm',
  'material',
  'rotatable',
  'edge_top',
  'edge_bottom',
  'edge_left',
  'edge_right',
] as const;

/**
 * The atelier export (« CSV » next to the plan): one line per piece, sizes in
 * canonical cm. The page adds a UTF-8 BOM so Excel opens accents and Arabic
 * names correctly.
 */
export function atelierPiecesCsv(pieces: Piece[]): string {
  const lines = pieces.map((piece, index) =>
    csvLine([
      String(index + 1),
      piece.name ?? '',
      String(piece.quantity),
      String(piece.height),
      String(piece.width),
      piece.material ?? '',
      piece.rotatable === false ? '0' : '1',
      ...edgeFlags(piece),
    ])
  );
  return [csvLine([...ATELIER_CSV_HEADER]), ...lines].join('\r\n');
}
