/**
 * The credit policy, stated once.
 *
 * Customer copy, the atelier UI and the API routes all read this table, so the
 * product can no longer claim "exports are free" while debiting a credit on PDF
 * export. One credit buys one complete analysis of a photographed cut list:
 * the photo scan plus every re-optimization of that list for
 * ANALYSIS_WINDOW_HOURS. For lists typed by hand, one credit buys
 * TYPED_LISTS_PER_CREDIT of them, each with its re-optimizations for the same
 * window (see src/lib/billing/plan-list.ts). Exports are always free.
 *
 * Pure module: no env, no I/O.
 */

export type BillableAction = 'vision' | 'optimize' | 'pdf' | 'dxf' | 'json' | 'png' | 'quotation';

export const BILLABLE_ACTIONS: readonly BillableAction[] = [
  'vision',
  'optimize',
  'pdf',
  'dxf',
  'json',
  'png',
  'quotation',
];

/** One credit per complete analysis — user pricing 2026-10-30 (was 2 for the
 *  scan plus 1 per optimization). A successful scan costs 1 credit; an
 *  optimization costs 1 credit only when no analysis is already open (see
 *  src/lib/billing/analysis-pass.ts). Measured AI cost: ~$0.0067 per scan. */
export const VISION_CREDIT_COST = 1;
export const OPTIMIZE_CREDIT_COST = 1;

/** How long a paid analysis keeps re-optimizations free. */
export const ANALYSIS_WINDOW_HOURS = 24;

/**
 * Lists typed by hand one credit pays for (owner decision 2026-12-10). Before,
 * a credit opened ANALYSIS_WINDOW_HOURS of runs on any list, so a workshop
 * that types its lists paid one credit a day whatever it computed. The lists
 * left on a credit do not expire. Migration 031 (`plan_lists`) states the same
 * number; a test keeps them in step.
 */
export const TYPED_LISTS_PER_CREDIT = 5;

/**
 * Cut-list photos one analysis reads (user decision 2026-11-17): a long list
 * written over several sheets is one project, so its first paid photo read
 * covers up to this many, the paid one included, for ANALYSIS_WINDOW_HOURS.
 * Migration 018 (`scan_groups`) states the same number; a test keeps them in
 * step.
 */
export const MAX_SCANS_PER_ANALYSIS = 4;

/**
 * Credits granted to a new account on sign-up.
 *
 * Stated once here because three surfaces quote it (landing page, auth modal,
 * login page) and the database grants it. The SQL side is kept in step by
 * `supabase/migrations/010_pricing_v3.sql`; changing this number alone
 * would make the copy promise what the ledger does not give.
 */
export const SIGNUP_FREE_CREDITS = 20;

/**
 * The referral bonus (docs/adr/0001-recompense-parrainage.md, 2026-11-27):
 * each purchase of a filleul gives the parrain this share of the pack's
 * credits, and the filleul's first purchase gives the filleul the same share
 * on top. The ledger grants it in SQL (`add_credits`, migration
 * 022_referrals.sql), which states the same number; a test keeps them in step.
 */
export const REFERRAL_BONUS_PERCENT = 10;

/** The bonus a purchase of `packCredits` gives, rounded down as the SQL does. */
export function referralBonus(packCredits: number): number {
  if (!Number.isFinite(packCredits) || packCredits <= 0) return 0;
  return Math.floor((Math.floor(packCredits) * REFERRAL_BONUS_PERCENT) / 100);
}

/** Credits charged per action. Anything not listed here is not a known action. */
export const CREDIT_POLICY: Record<BillableAction, number> = {
  vision: VISION_CREDIT_COST,
  optimize: OPTIMIZE_CREDIT_COST,
  pdf: 0,
  dxf: 0,
  json: 0,
  png: 0,
  quotation: 0,
};

export const CHARGED_ACTIONS: readonly BillableAction[] = BILLABLE_ACTIONS.filter(
  (action) => CREDIT_POLICY[action] > 0
);

export const FREE_ACTIONS: readonly BillableAction[] = BILLABLE_ACTIONS.filter(
  (action) => CREDIT_POLICY[action] === 0
);

function assertKnownAction(action: string): BillableAction {
  if (!(action in CREDIT_POLICY)) {
    throw new Error(`UNKNOWN_ACTION: ${action}`);
  }
  return action as BillableAction;
}

export function creditCostFor(action: string): number {
  return CREDIT_POLICY[assertKnownAction(action)];
}

export function isFreeAction(action: string): boolean {
  return CREDIT_POLICY[assertKnownAction(action)] === 0;
}

/** How close to running out a balance is. */
export type CreditLevel = 'unknown' | 'ok' | 'low' | 'empty';

const LOW_CREDITS_FIXED = 5;
const LOW_CREDITS_SHARE_FROM = 100;
/** Dividing by ten is the 10 % share, without its floating-point surprises. */
const LOW_CREDITS_SHARE_DIVISOR = 10;

/**
 * The balance from which the artisan is told credits run low (user decision
 * 2026-11-24): 5 for a starting balance under 100, 10 % of it from 100.
 * `start` is the balance right after the last credits added, null if unknown.
 */
export function lowCreditsThreshold(start: number | null): number {
  if (start === null || start < LOW_CREDITS_SHARE_FROM) return LOW_CREDITS_FIXED;
  return Math.ceil(start / LOW_CREDITS_SHARE_DIVISOR);
}

/** `start` undefined: still being read, so only a balance low for everyone is low. */
export function creditLevel(balance: number | null, start: number | null | undefined): CreditLevel {
  if (balance === null) return 'unknown';
  if (balance <= 0) return 'empty';
  if (balance <= LOW_CREDITS_FIXED) return 'low';
  if (start === undefined) return 'unknown';
  return balance <= lowCreditsThreshold(start) ? 'low' : 'ok';
}
