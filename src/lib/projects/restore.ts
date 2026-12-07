/**
 * Checks a plan saved in a project before the atelier puts it back on screen.
 *
 * A project keeps its full `OptimizationResult` in `options_json.result`, but
 * an old save may hold only a summary (sheet count, waste rate), and a stored
 * value can be damaged. Drawing either would crash the plan, so only a result
 * with everything the plan needs is accepted; anything else is `null` and the
 * caller falls back to running the optimizer again.
 *
 * Pure module: no Supabase, no env, no network.
 */

import type { OptimizationOptions, OptimizationResult } from '@/lib/cutting/binpacking';
import { isHalfCut } from '@/lib/cutting/half-panel';
import { isOutdatedHandlePlan } from '@/lib/cutting/handle-panel';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPlacedPieceOnASheet(value: unknown, sheetsUsed: number): boolean {
  if (!isRecord(value)) return false;
  const { x, y, width, height, sheetIndex } = value;
  return (
    isFiniteNumber(x) &&
    isFiniteNumber(y) &&
    isFiniteNumber(width) &&
    isFiniteNumber(height) &&
    Number.isInteger(sheetIndex) &&
    (sheetIndex as number) >= 0 &&
    (sheetIndex as number) < sheetsUsed
  );
}

/**
 * The saved result, ready to draw, or `null` when it is not a usable plan.
 * Missing `offcuts` and `unplacedPieces` read as none; every other field is
 * returned as saved, `costBreakdown` and `costingInput` included.
 */
export function pickRestorableResult(value: unknown): OptimizationResult | null {
  if (!isRecord(value)) return null;

  const { sheetsUsed, sheets, placedPieces, wastePercentage } = value;
  if (!Number.isInteger(sheetsUsed) || (sheetsUsed as number) < 1) return null;
  if (!Array.isArray(sheets) || sheets.length < (sheetsUsed as number)) return null;
  if (!sheets.every(isRecord)) return null;
  if (!Array.isArray(placedPieces)) return null;
  if (!placedPieces.every((piece) => isPlacedPieceOnASheet(piece, sheetsUsed as number))) return null;
  if (!isFiniteNumber(wastePercentage)) return null;

  // A plan saved before the half panel, or without one, has no `halfPanel` key
  // and gets none: the returned plan is the one it always was.
  const restored: Record<string, unknown> = {
    ...value,
    offcuts: Array.isArray(value.offcuts) ? value.offcuts : [],
    unplacedPieces: Array.isArray(value.unplacedPieces) ? value.unplacedPieces : [],
  };
  if ('halfPanel' in value) {
    // Replaced in place, so the saved key order is kept.
    const halfPanel = readHalfPanel(value.halfPanel, sheetsUsed as number);
    if (halfPanel) restored.halfPanel = halfPanel;
    else delete restored.halfPanel;
  }
  return restored as unknown as OptimizationResult;
}

/**
 * The half panel a saved plan ends with, or `undefined` when there is none or
 * what is saved cannot be drawn (a sheet outside the plan, a size that is not a
 * positive number, an unknown cut). A damaged half is dropped, never an error:
 * the plan still opens, as a plan of whole panels.
 */
function readHalfPanel(value: unknown, sheetsUsed: number): OptimizationResult['halfPanel'] {
  if (!isRecord(value)) return undefined;
  const { sheetIndex, width, height, cut } = value;
  if (!Number.isInteger(sheetIndex) || (sheetIndex as number) < 0 || (sheetIndex as number) >= sheetsUsed) return undefined;
  if (!isFiniteNumber(width) || width <= 0 || !isFiniteNumber(height) || height <= 0) return undefined;
  if (!isHalfCut(cut)) return undefined;
  return { sheetIndex: sheetIndex as number, width, height, cut };
}

/**
 * The cut settings the atelier puts back with a saved project, a kept draft or
 * a job kept across a sign-in: the saved ones laid over the current ones.
 * The half panel box is not carried over from the current screen: a project
 * saved before the option, or with an unusable direction, reopens with the box
 * unticked (the key is absent, never `undefined` or `null`, which the API refuses).
 */
export function restoredOptions(
  current: OptimizationOptions,
  saved: Partial<OptimizationOptions> | Record<string, unknown>,
): OptimizationOptions {
  const { halfLastPanel: _currentHalf, ...kept } = current;
  void _currentHalf;
  const merged = { ...kept, ...saved } as OptimizationOptions;
  if (isHalfCut(merged.halfLastPanel)) return merged;
  const { halfLastPanel: _savedHalf, ...withoutHalf } = merged;
  void _savedHalf;
  return withoutHalf;
}

/**
 * The plan key a restored plan carries: a key no real set of inputs can produce
 * (so the atelier shows the plan as outdated, with its recalculate buttons) when
 * the plan was computed before a handle piece lay with its second measure along
 * the profile; any other plan keeps its saved key, or none (the atelier then keys
 * it to the inputs put back with it).
 */
export const OUTDATED_PLAN_KEY = 'outdated-handle-plan';

export function restoredPlanKey(savedKey: unknown, result: OptimizationResult): string | null {
  if (isOutdatedHandlePlan(result)) return OUTDATED_PLAN_KEY;
  return typeof savedKey === 'string' ? savedKey : null;
}

/**
 * The save date the history leaves next to a reopened project
 * (`qatlia_restored_project_meta`), or `null` when it is missing, unreadable
 * or not a date. The notice above the plan only shows with a real date.
 */
export function readRestoredProjectDate(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const meta: unknown = JSON.parse(raw);
    if (!isRecord(meta) || typeof meta.createdAt !== 'string') return null;
    return Number.isNaN(new Date(meta.createdAt).getTime()) ? null : meta.createdAt;
  } catch {
    return null;
  }
}
