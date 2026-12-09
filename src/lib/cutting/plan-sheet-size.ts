// The size (cm) a plan sheet is drawn at, on the screen, in the PNG and in the
// DXF. A plan can mix panels of different sizes (the main panel and the stock
// rows, a half panel), so each sheet carries its own width and height; only a
// plan that says nothing about a sheet's size falls back to the panel card's.
//
// Pure module: no runtime import.

export interface PlanSheetSize { width: number; height: number }

function isUsable(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function sizeOf(value: { width?: unknown; height?: unknown } | null | undefined): PlanSheetSize | null {
  return value && isUsable(value.width) && isUsable(value.height) ? { width: value.width, height: value.height } : null;
}

/**
 * The size plan sheet `sheetIndex` is drawn at: its own (`result.sheets[i]`),
 * else the half panel's when it is the half sheet, else the panel card's
 * (`activeSheet`). A 1D bar result says `height: 1` on every sheet, which would
 * squash the drawing to a line: it keeps the card's size, as it always did.
 */
export function planSheetSizeOf(
  result: {
    cutMode?: string;
    sheets?: ReadonlyArray<{ width?: number; height?: number }>;
    halfPanel?: { sheetIndex: number; width?: number; height?: number } | null;
  },
  sheetIndex: number,
  activeSheet: PlanSheetSize,
): PlanSheetSize {
  if (result.cutMode === '1d') return { width: activeSheet.width, height: activeSheet.height };
  const own = sizeOf(result.sheets?.[sheetIndex]);
  if (own) return own;
  const half = result.halfPanel?.sheetIndex === sheetIndex ? sizeOf(result.halfPanel) : null;
  if (half) return half;
  return { width: activeSheet.width, height: activeSheet.height };
}

const SAME_SIZE_TOLERANCE_CM = 0.05;

/**
 * The size of each of the `count` plan sheets, when the plan mixes sizes (a
 * main panel and offcuts, a half panel): the tabs over the plan then say which
 * panel each one is. One size for all, or bars (1D): null, the tabs stay as
 * they were.
 */
export function mixedPlanSheetSizes(
  result: Parameters<typeof planSheetSizeOf>[0],
  count: number,
  activeSheet: PlanSheetSize,
): PlanSheetSize[] | null {
  if (result.cutMode === '1d' || count < 2) return null;
  const sizes = Array.from({ length: count }, (_, index) => planSheetSizeOf(result, index, activeSheet));
  const [first] = sizes;
  const same = sizes.every((size) =>
    Math.abs(size.width - first.width) <= SAME_SIZE_TOLERANCE_CM && Math.abs(size.height - first.height) <= SAME_SIZE_TOLERANCE_CM);
  return same ? null : sizes;
}
