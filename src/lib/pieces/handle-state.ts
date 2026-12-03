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
 * binpacking.ts), in this order:
 * 1. a piece that has not left its handle is `handle`;
 * 2. `fixed` when the calculation never turns it: the global « Respect du fil »
 *    switch is on (`grainLocked`), its direction is fixed (`grainDirection`),
 *    or it is marked `rotatable: false` (quick-add, import);
 * 3. `free` when its grain is 'none', or when nothing fixes it: no grain set
 *    and a panel without grain (a piece read from a photo arrives like that,
 *    `noHandle` alone);
 * 4. `fixed` for every other piece without a handle, whatever its grain: a
 *    'horizontal' one (set earlier on a plain panel) is cut fixed along the
 *    height too, like the J panel's own grain.
 */
export function pieceHandleState(piece: Piece, panelHasGrain: boolean, grainLocked = false): PieceHandleState {
  if (!piece.noHandle) return 'handle';
  if (grainLocked || piece.grainDirection === true || piece.rotatable === false) return 'fixed';
  if (piece.grain === 'none') return 'free';
  if (!piece.grain && !panelHasGrain) return 'free';
  return 'fixed';
}

/**
 * The piece after one press: handle → fixed → free → handle, from the state
 * the row shows. Going from fixed to free takes the `rotatable: false` off,
 * so the free it shows is real. Under the global grain lock free cannot exist, so
 * fixed goes straight back to the handle: the cycle always reaches `handle`
 * within three presses. Coming back to the handle takes the three fields off
 * (no memory of the grain before the first press). Every other field is kept,
 * and the piece given is not changed.
 */
export function nextHandleState(piece: Piece, panelHasGrain: boolean, grainLocked = false): Piece {
  const state = pieceHandleState(piece, panelHasGrain, grainLocked);
  if (state === 'handle') return { ...piece, noHandle: true, grain: 'vertical', grainDirection: true };
  if (state === 'fixed' && !grainLocked) {
    const { rotatable: _rotatable, ...rest } = piece;
    void _rotatable;
    return { ...rest, noHandle: true, grain: 'none', grainDirection: false };
  }
  const { noHandle: _noHandle, grain: _grain, grainDirection: _grainDirection, ...rest } = piece;
  void _noHandle;
  void _grain;
  void _grainDirection;
  return rest;
}
