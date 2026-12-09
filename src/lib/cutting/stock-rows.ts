import type { Sheet } from './binpacking';
import { roundCurrency } from '@/lib/costing';

// Quantité panneaux: besides the main panel, the workshop lists the other panel
// sizes it has in stock, each with a quantity. Pure module: the atelier keeps
// the rows, this turns them into the `sheets` of a run and back from a saved
// project. Sizes are canonical cm, `height` = Longueur, `width` = Largeur, like
// `Sheet`.

export interface StockRow { id: string; width: number; height: number; quantity: number }

export const MAX_STOCK_ROWS = 20;
const MAX_ROW_QUANTITY = 100;

/** A J handle panel's profiles run along the typed height: the row keeps both, or only the left one, or is refused. */
export type RowHandles = 'both' | 'left';

const WIDTH_TOLERANCE_CM = 0.05;

export function rowHandleProfiles(main: { width: number }, row: { width: number }): RowHandles | null {
  if (Math.abs(row.width - main.width) <= WIDTH_TOLERANCE_CM) return 'both';
  return row.width < main.width ? 'left' : null;
}

/** The main panel's price by area: row price = main price × row area / main area, to the cent. */
export function stockRowPrice(
  mainPrice: number,
  main: { width: number; height: number },
  row: { width: number; height: number },
): number {
  return roundCurrency((mainPrice * (row.width * row.height)) / (main.width * main.height));
}

/** The panel without a quantity: as many as needed. The atelier's default panel starts so. */
export function withoutQuantity(sheet: Sheet): Sheet {
  const { quantity: _quantity, ...rest } = sheet;
  void _quantity;
  return rest;
}

/**
 * A quantity as typed: an integer from 1 to 100, or `null` when the field is
 * empty (no limit on the main panel). Anything else is `'invalid'`, and the
 * field goes back to its previous value.
 */
export function parseStockQuantity(raw: string): number | null | 'invalid' {
  const text = raw.trim();
  if (text === '') return null;
  if (!/^\d+$/.test(text)) return 'invalid';
  const value = Number(text);
  return value >= 1 && value <= MAX_ROW_QUANTITY ? value : 'invalid';
}

/** A new line of the list: the main panel halved along its width, one of it, an id no line has. */
export function newStockRow(main: { width: number; height: number }, rows: readonly StockRow[]): StockRow {
  const taken = rows.map((row) => Number(/^row-(\d+)$/.exec(row.id)?.[1] ?? 0));
  const next = Math.max(0, ...taken) + 1;
  return { id: `row-${next}`, width: main.width / 2, height: main.height, quantity: 1 };
}

// What a row takes from the main panel; a key the panel does not have is not set.
const INHERITED_KEYS = [
  'material', 'color', 'label', 'kerf', 'margin', 'grainDirection', 'hasGrain', 'grainOrientation',
  'hasHandleProfile', 'handleProfileWidth',
] as const satisfies readonly (keyof Sheet)[];

function rowSheet(main: Sheet, row: StockRow, handles: RowHandles | null): Sheet {
  const sheet: Sheet = { id: row.id, width: row.width, height: row.height, kerf: main.kerf, quantity: row.quantity, stockRow: true };
  const target = sheet as unknown as Record<string, unknown>;
  const source = main as unknown as Record<string, unknown>;
  for (const key of INHERITED_KEYS) {
    if (source[key] !== undefined) target[key] = source[key];
  }
  if (main.hasHandleProfile && handles) sheet.handleProfiles = handles;
  return sheet;
}

/**
 * The `sheets` and `stockLimits` flag of a run. One panel without quantity and
 * no row is today's run: no limit, the sheet sent as before. Otherwise the main
 * panel comes first, then the rows in list order. A J row wider than the panel
 * is not sent (`droppedRowIds`); the run never fails because of it. 1D cutting
 * has no stock rows.
 */
export function stockForRun(
  main: Sheet,
  rows: readonly StockRow[],
  cutMode: '2d' | '1d',
): { sheets: Sheet[]; stockLimits: boolean; droppedRowIds: string[] } {
  if (cutMode === '1d') return { sheets: [withoutQuantity(main)], stockLimits: false, droppedRowIds: [] };

  const droppedRowIds: string[] = [];
  const kept: Array<{ row: StockRow; handles: RowHandles | null }> = [];
  for (const row of rows) {
    const handles = main.hasHandleProfile ? rowHandleProfiles(main, row) : null;
    if (main.hasHandleProfile && !handles) droppedRowIds.push(row.id);
    else kept.push({ row, handles });
  }

  const stockLimits = main.quantity != null || kept.length > 0;
  if (!stockLimits) return { sheets: [withoutQuantity(main)], stockLimits, droppedRowIds };
  return { sheets: [main, ...kept.map(({ row, handles }) => rowSheet(main, row, handles))], stockLimits, droppedRowIds };
}

/**
 * What the « Quantité panneaux » box lets through. Ticked: the panel with its
 * quantity and the rows. Unticked: the panel without quantity and no row, so the
 * run is today's, and what was typed stays in the table for the next tick.
 */
export function stockInUse(main: Sheet, rows: StockRow[], open: boolean): { main: Sheet; rows: StockRow[] } {
  return open ? { main, rows } : { main: withoutQuantity(main), rows: [] };
}

/** A restored stock ticks the box when it limits something: a panel quantity or a row. */
export function stockWasInUse(stock: { main: Sheet | null; rows: readonly StockRow[] }): boolean {
  return stock.rows.length > 0 || stock.main?.quantity != null;
}

function parseRow(value: unknown): StockRow | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, width, height, quantity } = value as Record<string, unknown>;
  if (typeof id !== 'string' || id === '') return null;
  const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
  if (!positive(width) || !positive(height)) return null;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ROW_QUANTITY) return null;
  return { id, width, height, quantity };
}

/**
 * The main panel and rows of a saved project. Old projects (no `stockLimits`)
 * are unlimited: whatever quantity they carried (the half-panel box set 1) is
 * dropped. Malformed rows are skipped; 20 at most.
 */
export function restoreStock(saved: {
  sheet?: Sheet; sheets?: Sheet[]; stockRows?: unknown; options?: { stockLimits?: boolean };
}): { main: Sheet | null; rows: StockRow[] } {
  const first = (saved.sheets ?? []).find((sheet) => !sheet.stockRow) ?? saved.sheet ?? null;
  const main = first ? (saved.options?.stockLimits === true ? { ...first } : withoutQuantity(first)) : null;
  const rows = Array.isArray(saved.stockRows)
    ? saved.stockRows.map(parseRow).filter((row): row is StockRow => row !== null).slice(0, MAX_STOCK_ROWS)
    : [];
  return { main, rows };
}
