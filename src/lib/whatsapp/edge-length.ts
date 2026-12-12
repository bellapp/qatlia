/**
 * The edge banding of a read cut list. Pure, and free of server imports: the
 * plan summary (src/lib/whatsapp/photo-summary.ts) uses it, and the link page
 * loads that module in the browser.
 */

import type { ReadPiece } from '@/lib/vision/read-cut-list';

/**
 * The edge banding a read's pieces take, in metres, quantities counted (a top
 * or bottom edge runs along the width, a left or right one along the height,
 * as in src/lib/quotation-items.ts). cc (11/12/2026) asked how many metres of
 * edge his 81 pieces take; the bot only pointed to the plan.
 */
export function edgeLengthM(pieces: ReadonlyArray<ReadPiece>): number {
  let cm = 0;
  for (const piece of pieces) {
    const edges = piece.edges;
    if (!edges) continue;
    const one =
      (edges.top ? piece.width : 0) + (edges.bottom ? piece.width : 0) + (edges.left ? piece.height : 0) + (edges.right ? piece.height : 0);
    cm += one * piece.quantity;
  }
  return Math.round(cm) / 100;
}
