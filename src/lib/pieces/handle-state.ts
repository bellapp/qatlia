/**
 * The handle button of a piece row on a J panel (panneau à poignée intégrée).
 *
 * Three states, one press goes to the next and the third goes back to the first:
 * - `handle`: the piece takes a handle, as every piece did before (`noHandle` absent);
 * - `fixed`: no handle, its first measure stays along the panel's height;
 * - `free`: no handle, the piece may be turned.
 *
 * Pure module, no browser access.
 */
import type { Piece } from '@/lib/cutting/binpacking';

export type PieceHandleState = 'handle' | 'fixed' | 'free';

/**
 * What the row shows, which is what the calculation does (`expandPieces` in
 * binpacking.ts). A piece without a handle is free when its grain is 'none',
 * or when nothing fixes it: no grain set, no fixed direction, and a panel
 * without grain (a piece read from a photo arrives like that, `noHandle` alone).
 * Every other piece without a handle is fixed, whatever its grain: a
 * 'horizontal' one (set earlier on a plain panel) is cut fixed along the
 * height too, like the J panel's own grain.
 */
export function pieceHandleState(piece: Piece, panelHasGrain: boolean): PieceHandleState {
  if (!piece.noHandle) return 'handle';
  if (piece.grain === 'none') return 'free';
  if (!piece.grain && piece.grainDirection !== true && !panelHasGrain) return 'free';
  return 'fixed';
}

/**
 * The piece after one press: handle → fixed → free → handle, from the state
 * the row shows. Coming back to the handle takes the three fields off (no
 * memory of the grain before the first press). Every other field is kept, and
 * the piece given is not changed.
 */
export function nextHandleState(piece: Piece, panelHasGrain: boolean): Piece {
  const state = pieceHandleState(piece, panelHasGrain);
  if (state === 'handle') return { ...piece, noHandle: true, grain: 'vertical', grainDirection: true };
  if (state === 'fixed') return { ...piece, noHandle: true, grain: 'none', grainDirection: false };
  const { noHandle: _noHandle, grain: _grain, grainDirection: _grainDirection, ...rest } = piece;
  void _noHandle;
  void _grain;
  void _grainDirection;
  return rest;
}
