/**
 * « Sens des pièces » above the plan (spec 2026-12-28): when the choice shows,
 * what a click on it does, and the plans already computed for the list on
 * screen. A click never spends a credit: it runs only for the list the plan on
 * screen was made from, and the run is refused by the server rather than paid
 * (`onlyIfCovered`). Pure module.
 */

import {
  panelGrainOf,
  pieceMayTurn,
  repriceCostingInput,
  type MaterialType,
  type OptimizationOptions,
  type OptimizationResult,
  type Piece,
  type Sheet,
} from '@/lib/cutting/binpacking';
import type { PieceDirection } from '@/lib/cutting/piece-direction';
import { computeCostBreakdown } from '@/lib/costing';

export type DirectionChoice = 'optimised' | PieceDirection;
export const DIRECTION_CHOICES: readonly DirectionChoice[] = ['optimised', 'vertical', 'horizontal'];

/**
 * 'hidden': bars, and a handle panel (its handles say how a piece lies);
 * 'locked': no piece may turn (grain), so the directions would change nothing.
 */
export function directionState({ cutMode, pieces, sheets, options }: {
  cutMode: '2d' | '1d';
  pieces: readonly Piece[];
  sheets: readonly Sheet[];
  options: Partial<OptimizationOptions>;
}): 'hidden' | 'locked' | 'open' {
  if (cutMode === '1d' || sheets.some((sheet) => sheet.hasHandleProfile)) return 'hidden';
  const defaultMaterial: MaterialType = options.defaultMaterial || 'mdf';
  const mayTurn = (piece: Piece) => {
    const material = piece.material || defaultMaterial;
    const own = options.considerMaterial ? sheets.filter((sheet) => (sheet.material || defaultMaterial) === material) : [...sheets];
    return pieceMayTurn(piece, panelGrainOf(own), !!options.grainDirection);
  };
  return pieces.length === 0 || pieces.some(mayTurn) ? 'open' : 'locked';
}

/** The settings with this choice; the optimised plan has no key at all, as before the choice existed. */
export function optionsWithDirection<T extends Partial<OptimizationOptions>>(options: T, choice: DirectionChoice): T {
  const { pieceDirection: _previous, ...rest } = options;
  void _previous;
  return (choice === 'optimised' ? rest : { ...rest, pieceDirection: choice }) as T;
}

/**
 * What a click does. 'none': the plan on screen is already that one; 'recall':
 * it was computed for this list; 'run': the list is the plan's, only the
 * direction differs; 'wait': the pieces or the settings changed since the plan,
 * so the artisan recalculates (the notice above the plan says so).
 */
export function directionStep({ planKey, keyOf, choice, remembered }: {
  planKey: string | null;
  keyOf: (choice: DirectionChoice) => string;
  choice: DirectionChoice;
  remembered: boolean;
}): 'none' | 'recall' | 'run' | 'wait' {
  if (planKey === null) return 'wait';
  if (planKey === keyOf(choice)) return 'none';
  if (!DIRECTION_CHOICES.some((other) => keyOf(other) === planKey)) return 'wait';
  return remembered ? 'recall' : 'run';
}

/** The same plan at these prices, without a new optimization (see `repriceCostingInput`). */
export function repricedPlan(
  plan: OptimizationResult,
  prices: Omit<Parameters<typeof repriceCostingInput>[1], 'placedPieces'>,
): OptimizationResult {
  if (!plan.costingInput) return plan;
  const costingInput = repriceCostingInput(plan.costingInput, { ...prices, placedPieces: plan.placedPieces });
  return { ...plan, costingInput, costBreakdown: computeCostBreakdown(costingInput) };
}

/**
 * The panels of the optimised plan, when comparing counts is fair: both plans
 * leave out as many pieces, and neither cuts in a smaller panel of the stock
 * (two offcuts are not two panels). Null otherwise.
 */
export function panelsToCompare(
  plan: Pick<OptimizationResult, 'unplacedPieces' | 'sheets'> | null,
  optimised: Pick<OptimizationResult, 'unplacedPieces' | 'sheets' | 'sheetsUsed'> | null,
): number | null {
  if (!plan || !optimised || plan.unplacedPieces.length !== optimised.unplacedPieces.length) return null;
  return [...plan.sheets, ...optimised.sheets].some((sheet) => sheet.stockRow) ? null : optimised.sheetsUsed;
}

/** Whether a remembered plan was shown with the very same panels and prices. */
export function sameShown(kept: readonly unknown[], now: readonly unknown[]): boolean {
  return kept.length === now.length && kept.every((value, index) => Object.is(value, now[index]));
}

/**
 * The plans computed for one piece list, by plan key. The list is compared by
 * identity: a plan names its pieces by id, colour and rank, which the key
 * leaves out. `shown` is what the plan was priced and named with; the caller
 * puts a plan back only when it is still so.
 */
export function createPlanMemory<Plan>() {
  let list: readonly Piece[] | null = null;
  let plans = new Map<string, { plan: Plan; shown: readonly unknown[] }>();
  return {
    remember(pieces: readonly Piece[], key: string, plan: Plan, shown: readonly unknown[]) {
      if (pieces !== list) {
        list = pieces;
        plans = new Map();
      }
      plans.set(key, { plan, shown });
    },
    recall(pieces: readonly Piece[], key: string): { plan: Plan; shown: readonly unknown[] } | null {
      return pieces === list ? plans.get(key) ?? null : null;
    },
  };
}
