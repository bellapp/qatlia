/**
 * « Sens des pièces »: the ways the long side of the pieces can run on the
 * panel, as drawn on screen (spec 2026-12-28). Apart from the engine, so a
 * page that only reads a saved project does not load it.
 */
export const PIECE_DIRECTIONS = ['vertical', 'horizontal'] as const;
export type PieceDirection = (typeof PIECE_DIRECTIONS)[number];

export function isPieceDirection(value: unknown): value is PieceDirection {
  return (PIECE_DIRECTIONS as readonly unknown[]).includes(value);
}
