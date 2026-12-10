/**
 * Plan lists: what a credit covers once it is spent (owner decision
 * 2026-12-10, migration 031).
 *
 * A photographed cut list costs one credit, as before: the scan and the
 * re-runs of that list for ANALYSIS_WINDOW_HOURS. Lists typed by hand cost one
 * credit for TYPED_LISTS_PER_CREDIT of them, each with its re-runs for the
 * same window. Before, a credit opened that window on any list (the analysis
 * pass), so a workshop typing its lists paid one credit a day whatever it
 * computed.
 *
 * The ledger knows a list by its piece sizes (`pieceKeys`) and decides in one
 * call (`cover_plan_list`) whether a run is a re-run of an open list, one of
 * the typed lists a credit left, or a new debit.
 *
 * Every ledger error here reads as "not available" (null): /api/optimize then
 * falls back to the analysis pass, exactly as before plan lists existed. That
 * keeps the routes working before migration 031 reaches the database.
 *
 * The admin client is passed in, so the module has no env and no I/O of its own.
 */

import { isUuid } from './grant';

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

/** A measure as the atelier keeps it: tenths of a centimetre, 10 when unusable (see its `safeFinitePositive`). */
function measure(value: unknown): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  const usable = Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
  return Math.round(usable * 10) / 10;
}

/**
 * The sizes of a list, each once: what makes two runs the same list. The
 * quantity, the name and which side is the length are left out, so correcting
 * them never makes a new list.
 */
export function pieceKeys(pieces: unknown): string[] {
  if (!Array.isArray(pieces)) return [];
  const keys = new Set<string>();
  for (const piece of pieces) {
    if (!piece || typeof piece !== 'object') continue;
    const { width, height } = piece as { width?: unknown; height?: unknown };
    const a = measure(width);
    const b = measure(height);
    keys.add(`${Math.min(a, b)}x${Math.max(a, b)}`);
  }
  return Array.from(keys).sort();
}

export type PlanListCoverage =
  /** A re-run of a list still open: free. */
  | { status: 'same_list' }
  /** A new list, one of those the last credit left: free. */
  | { status: 'counted'; listId: string | null; listsLeft: number }
  /** A new list that took a credit; the credit leaves `listsLeft` more. */
  | { status: 'charged'; listId: string | null; listsLeft: number; balance: number | null }
  /** Asked only if covered, and it is not: nothing was taken. */
  | { status: 'not_covered' }
  | { status: 'insufficient'; balance: number };

async function call(admin: RpcClient, fn: string, args: Record<string, unknown>): Promise<{ data: unknown } | null> {
  try {
    const { data, error } = await admin.rpc(fn, args);
    if (error) {
      console.warn(`${fn} failed:`, error.message);
      return null;
    }
    return { data };
  } catch (err) {
    console.warn(`${fn} failed:`, err instanceof Error ? err.message : err);
    return null;
  }
}

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

/**
 * What this run costs, already taken when it costs something. Null when the
 * ledger could not say: the caller then decides with the analysis pass.
 */
export async function coverPlanList(
  admin: RpcClient,
  userId: string,
  keys: string[],
  onlyIfCovered: boolean
): Promise<PlanListCoverage | null> {
  if (keys.length === 0) return null;
  const answer = await call(admin, 'cover_plan_list', {
    p_user_id: userId,
    p_keys: keys,
    p_only_if_covered: onlyIfCovered,
  });
  const data = answer?.data;
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;

  if (row.success === true) {
    if (row.same_list === true) return { status: 'same_list' };
    const listsLeft = count(row.lists_left);
    if (listsLeft === null) return null;
    const listId = isUuid(row.list_id) ? (row.list_id as string) : null;
    if (row.charged === 1) return { status: 'charged', listId, listsLeft, balance: count(row.balance) };
    if (row.charged === 0) return { status: 'counted', listId, listsLeft };
    return null;
  }
  if (row.error === 'NOT_COVERED') return { status: 'not_covered' };
  if (row.error === 'INSUFFICIENT_CREDITS') return { status: 'insufficient', balance: count(row.balance) ?? 0 };
  return null;
}

/** Records the list a photo read paid for, so its plan and re-runs are free. Never throws. */
export async function notePhotoList(
  admin: RpcClient,
  userId: string,
  scanGroup: string | null,
  keys: string[]
): Promise<void> {
  if (keys.length === 0) return;
  await call(admin, 'note_photo_list', { p_user_id: userId, p_scan_group: scanGroup, p_keys: keys });
}

/**
 * Takes back a list whose plan could not be computed: it no longer counts
 * among the typed lists of its credit. The credit itself, when one was taken,
 * is given back by the caller. Never throws.
 */
export async function releasePlanList(admin: RpcClient, userId: string, listId: string): Promise<void> {
  await call(admin, 'release_plan_list', { p_user_id: userId, p_list_id: listId });
}
