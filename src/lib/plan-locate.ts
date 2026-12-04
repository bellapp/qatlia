import type { OptimizationResult, Piece, PlacedPiece } from '@/lib/cutting/binpacking';

/**
 * « Voir sur le plan »: from a line of the pieces list to its copies on the
 * cutting plan, and back.
 *
 * A placed piece of a 2D plan carries `pieceId` = `${listPiece.id}_${copy}`
 * (`expandPieces`, src/lib/cutting/binpacking.ts; the J-panel placements use
 * the same id). A copy id is therefore exactly one `_<digits>` longer than
 * the id of its line, which keeps two lines apart even when one id is the
 * prefix of the other: duplicating « a » names the copy « a_2 »
 * (`ensureUniquePieceId`) while the third copy of « a » is placed as « a_2 »
 * too, and its own first copy as « a_2_0 ».
 *
 * A plan of bars (1D) carries no `pieceId`, nor does a plan saved before the
 * field existed: nothing can be located on them.
 */

type LocatablePlan = Pick<OptimizationResult, 'cutMode'> & { placedPieces?: PlacedPiece[] };

const COPY_SUFFIX = /_(\d+)$/;

/** The placed pieces a plan offers to locate: none on a plan of bars. */
function placedPiecesOf(result: LocatablePlan | null | undefined): PlacedPiece[] {
  if (!result || result.cutMode === '1d' || !Array.isArray(result.placedPieces)) return [];
  return result.placedPieces;
}

/** True when `pieceId` is one copy (`<listPieceId>_<digits>`) of the line `listPieceId`. */
function isCopyOf(pieceId: string | undefined, listPieceId: string): boolean {
  if (typeof pieceId !== 'string' || !pieceId.startsWith(`${listPieceId}_`)) return false;
  return /^\d+$/.test(pieceId.slice(listPieceId.length + 1));
}

/** The id of the line a copy id comes from, read from the id alone. */
function lineIdOf(pieceId: string | undefined): string | null {
  if (typeof pieceId !== 'string') return null;
  const match = pieceId.match(COPY_SUFFIX);
  return match ? pieceId.slice(0, -match[0].length) : null;
}

/** Every placed copy of the list line `listPieceId`, on every panel. */
export function placedOf(result: LocatablePlan | null | undefined, listPieceId: string): PlacedPiece[] {
  return placedPiecesOf(result).filter((p) => isCopyOf(p.pieceId, listPieceId));
}

/** The ids of the list lines with at least one copy on the plan (2D only). */
export function locatablePieceIds(
  result: LocatablePlan | null | undefined,
  pieces: ReadonlyArray<Pick<Piece, 'id'>>,
): Set<string> {
  const listIds = new Set(pieces.map((piece) => piece.id).filter((id): id is string => typeof id === 'string' && id !== ''));
  const found = new Set<string>();
  for (const p of placedPiecesOf(result)) {
    const lineId = lineIdOf(p.pieceId);
    if (lineId !== null && listIds.has(lineId)) found.add(lineId);
  }
  return found;
}

/** The list line a placed piece comes from, or null (deleted since the run, old plan, 1D). */
export function listPieceIdOfPlaced(
  placed: Pick<PlacedPiece, 'pieceId'>,
  pieces: ReadonlyArray<Pick<Piece, 'id'>>,
): string | null {
  const lineId = lineIdOf(placed.pieceId);
  if (lineId === null) return null;
  return pieces.some((piece) => piece.id === lineId) ? lineId : null;
}

/** The panels (sheet indices) holding at least one copy of the line, each once, in order. */
export function sheetsHolding(result: LocatablePlan | null | undefined, listPieceId: string): number[] {
  const sheets = placedOf(result, listPieceId).map((p) => p.sheetIndex);
  return sheets.filter((sheet, i) => sheets.indexOf(sheet) === i).sort((a, b) => a - b);
}

/** The panel to show: the current one when it holds the piece, else the first that does. */
export function sheetToShow(sheets: readonly number[], current: number): number {
  if (sheets.length === 0 || sheets.includes(current)) return current;
  return sheets[0];
}

/**
 * The next (`1`) or previous (`-1`) panel holding the piece, round and round.
 * From a panel that does not hold it, the nearest holder in that direction.
 */
export function stepSheet(sheets: readonly number[], current: number, step: 1 | -1): number {
  if (sheets.length === 0) return current;
  if (step === 1) return sheets.find((sheet) => sheet > current) ?? sheets[0];
  for (let i = sheets.length - 1; i >= 0; i -= 1) {
    if (sheets[i] < current) return sheets[i];
  }
  return sheets[sheets.length - 1];
}

/**
 * The located line after a tap on a piece of the plan (`tappedId`: its list
 * line, from `listPieceIdOfPlaced`): that line, or nothing when it was
 * already the located one. A piece without a locatable line (deleted since
 * the run, or a stale plan where nothing is locatable) changes nothing.
 */
export function nextLocated(current: string | null, tappedId: string | null, locatable: ReadonlySet<string>): string | null {
  if (tappedId === null || !locatable.has(tappedId)) return current;
  return current === tappedId ? null : tappedId;
}

/**
 * The highlight of a located piece lives in ONE group of the plan SVG, marked
 * with this attribute: the veil that fades the other pieces and the amber
 * frames of the located copies. Nothing else in the plan depends on it.
 */
export const LOCATE_LAYER_ATTR = 'data-locate-layer';

/**
 * Takes the highlight out of a clone of the plan before it is exported (PNG):
 * a file never carries the veil, the frames or their pulse.
 */
export function stripLocateLayer(svg: Pick<ParentNode, 'querySelectorAll'>): void {
  svg.querySelectorAll(`[${LOCATE_LAYER_ATTR}]`).forEach((node) => node.remove());
}
