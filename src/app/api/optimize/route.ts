import { NextResponse } from 'next/server';
import { optimizeCutting2D, optimizeCutting1D, Piece, Sheet, OptimizationOptions } from '@/lib/cutting/binpacking';
import { OptimizeSchema, MAX_EXPANDED_PIECES } from '@/lib/cutting/optimize-schema';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminConfig } from '@/lib/billing/config';
import { OPTIMIZE_CREDIT_COST } from '@/lib/billing/policy';
import { analysisPassSecret, issueAnalysisPass, verifyAnalysisPass } from '@/lib/billing/analysis-pass';
import { coverPlanList, pieceKeys, releasePlanList } from '@/lib/billing/plan-list';

/**
 * POST /api/optimize — the credit-metered optimization entry point.
 *
 * Optimization computes entirely server-side here (the browser bundle also
 * ships the algorithm for offline display, but a PAID run must go through
 * this route: the debit is atomic, ownership-checked and cannot be skipped
 * client-side). The ledger decides what a run costs from its piece list: a
 * re-run of a list still open is free, a new list typed by hand is one of the
 * TYPED_LISTS_PER_CREDIT a credit pays for, and the list of a photo was paid
 * by its scan — see src/lib/billing/plan-list.ts and CREDIT_POLICY in
 * policy.ts. The analysis pass (src/lib/billing/analysis-pass.ts) only
 * decides while the ledger cannot.
 *
 * Anonymous users have no wallet to debit, so they are asked to sign in
 * (401), exactly like the vision route.
 */

// 60s is the ceiling on Vercel's Hobby plan and the highest value that is
// valid on every plan we may run on (Pro allows more, Hobby hard-caps at 60).
// It must stay in sync with the pre-debit workload guard below: the guard's
// job is to reject anything that could not finish inside this window, because
// a platform timeout kills the function before any refund path can run.
export const maxDuration = 60;

type AdminClient = SupabaseClient;

/**
 * Total number of pieces the optimizer would actually place, i.e. the sum of
 * the per-row `quantity` after expansion. Runs on the RAW body, before the
 * credit is debited and before Zod validation, so every field is untrusted:
 * anything non-numeric or non-positive counts as the schema's default of 1,
 * and a non-array `pieces` yields 0 (the schema will reject it later, on the
 * refundable path).
 */
function estimateExpandedPieceCount(body: unknown): number {
  const pieces = (body as { pieces?: unknown } | null)?.pieces;
  if (!Array.isArray(pieces)) return 0;
  let total = 0;
  for (const piece of pieces) {
    const raw = Number((piece as { quantity?: unknown } | null)?.quantity);
    total += Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 1;
  }
  return total;
}

function createLedgerClient(): AdminClient | null {
  const adminConfig = getSupabaseAdminConfig();
  if (!adminConfig) return null;
  return createAdminClient(adminConfig.url, adminConfig.serviceRoleKey);
}

type ConsumeOutcome =
  | { status: 'charged'; balance: number | null }
  | { status: 'insufficient'; balance: number }
  | { status: 'error' };

async function consumeOptimizeCredit(supabaseAdmin: AdminClient, userId: string): Promise<ConsumeOutcome> {
  const { data, error } = await supabaseAdmin.rpc('consume_credit', {
    p_user_id: userId,
    p_amount: OPTIMIZE_CREDIT_COST,
    p_reason: 'optimize',
  });

  if (error) {
    console.error('consume_credit (optimize) failed:', error.message);
    return { status: 'error' };
  }

  const result = (data || {}) as { success?: boolean; balance?: number; error?: string };
  if (result.success === true) {
    return { status: 'charged', balance: typeof result.balance === 'number' ? result.balance : null };
  }
  if (result.error === 'INSUFFICIENT_CREDITS') {
    return { status: 'insufficient', balance: typeof result.balance === 'number' ? result.balance : 0 };
  }
  return { status: 'error' };
}

export async function POST(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json(
        { error: 'AUTH_REQUIRED', message: 'Connectez-vous pour lancer une optimisation.' },
        { status: 401 }
      );
    }

    const supabaseAdmin = createLedgerClient();
    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: 'CREDIT_LEDGER_UNAVAILABLE', message: 'Le décompte des crédits est indisponible. Réessayez dans un instant.' },
        { status: 503 }
      );
    }

    const body = await req.json();

    // Pre-debit workload guard. Everything below the debit is refundable only
    // as long as our own code keeps running; a Vercel timeout is not — the
    // platform kills the function mid-computation and the refund RPC never
    // fires, leaving the artisan charged for nothing. So any payload that
    // could plausibly outlive `maxDuration` is rejected HERE, before a single
    // credit is spent. The cap is on the EXPANDED piece count (sum of
    // quantities), which is what drives binpacking cost — not on the number
    // of rows, which MAX_PIECES already bounds further down.
    const expandedPieceCount = estimateExpandedPieceCount(body);
    if (expandedPieceCount > MAX_EXPANDED_PIECES) {
      return NextResponse.json(
        {
          error: 'WORKLOAD_TOO_LARGE',
          message: `Plan trop volumineux : ${expandedPieceCount} pièces à placer pour un maximum de ${MAX_EXPANDED_PIECES}. Découpez le projet en plusieurs lots.`,
          maxPieces: MAX_EXPANDED_PIECES,
          requestedPieces: expandedPieceCount,
        },
        { status: 400 }
      );
    }

    // The input is checked before anything is taken: an invalid request costs
    // nothing, so nothing has to be given back for it.
    // cutMode rides outside the strict geometry schema (1D bars reuse the
    // sheet width; the mode is a presentation-level switch, not geometry).
    const cutMode = body?.cutMode === '1d' ? '1d' as const : '2d' as const;
    const parsed = OptimizeSchema.safeParse(body);
    if (!parsed.success) {
      console.error('Validation Optimize error:', JSON.stringify(parsed.error.format()));
      return NextResponse.json(
        { error: 'INVALID_INPUT', details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { sheet, sheets, pieces, options } = parsed.data;
    const stockSheets = sheets ?? (sheet ? [sheet] : []);
    if (stockSheets.length === 0) {
      return NextResponse.json(
        { error: 'INVALID_INPUT', details: 'Either `sheet` or a non-empty `sheets` array must be provided' },
        { status: 400 }
      );
    }

    // A run the atelier starts on the artisan's behalf (the plan after a
    // photo) is free or does not happen. Refused before any debit; the
    // atelier then stays quiet.
    const onlyIfCovered = body?.onlyIfCovered === true;
    const notCovered = () =>
      NextResponse.json(
        { error: 'NOT_COVERED', message: 'Ce calcul n’est pas couvert par une analyse en cours.' },
        { status: 409 }
      );
    const insufficient = (creditsRemaining: number) =>
      NextResponse.json(
        {
          error: 'INSUFFICIENT_CREDITS',
          message: 'Votre solde de crédits est épuisé. Rechargez votre compte pour relancer une optimisation.',
          creditsRemaining,
        },
        { status: 402 }
      );

    // What this run costs is decided, and taken, BEFORE computing: the row
    // lock in the ledger serializes concurrent runs, so two tabs can never
    // spend the same last credit. The computation below is deterministic and
    // cannot fail on valid input (it either throws 500 — in which case what
    // was taken is given back — or produces a plan).
    const passSecret = analysisPassSecret();
    let creditsCharged = 0;
    let balance: number | null = null;
    // The list this run opened in the ledger, and the typed lists its credit
    // still pays for; both stay unset on a re-run and on the pass fallback.
    let openedList: string | null = null;
    let typedListsLeft: number | null = null;
    let issuePass = false;

    // One credit per photographed list, or per TYPED_LISTS_PER_CREDIT lists
    // typed by hand; the re-runs of a list are free (src/lib/billing/plan-list.ts).
    const coverage = await coverPlanList(supabaseAdmin, user.id, pieceKeys(pieces), onlyIfCovered);
    if (coverage?.status === 'not_covered') return notCovered();
    if (coverage?.status === 'insufficient') return insufficient(coverage.balance);
    if (coverage?.status === 'counted' || coverage?.status === 'charged') {
      openedList = coverage.listId;
      typedListsLeft = coverage.listsLeft;
      if (coverage.status === 'charged') {
        creditsCharged = OPTIMIZE_CREDIT_COST;
        balance = coverage.balance;
        issuePass = true;
      }
    }

    // The ledger could not say (migration 031 not applied yet): the analysis
    // pass decides, as before plan lists. Only the server can tell a pass is
    // genuine and this user's (another account's pass may linger on a shared
    // computer).
    if (!coverage && !verifyAnalysisPass(passSecret, body?.analysisPass, user.id)) {
      if (onlyIfCovered) return notCovered();
      const outcome = await consumeOptimizeCredit(supabaseAdmin, user.id);
      if (outcome.status === 'insufficient') return insufficient(outcome.balance);
      if (outcome.status === 'error') {
        return NextResponse.json(
          { error: 'CREDIT_LEDGER_UNAVAILABLE', message: 'Le décompte des crédits est indisponible. Réessayez dans un instant.' },
          { status: 503 }
        );
      }
      creditsCharged = OPTIMIZE_CREDIT_COST;
      balance = outcome.balance;
      issuePass = true;
    }

    let result;
    try {
      result = cutMode === '1d'
        ? optimizeCutting1D(pieces as Piece[], stockSheets[0].width, (options as Partial<OptimizationOptions>).kerfWidth ?? 0.3)
        : optimizeCutting2D(pieces as Piece[], stockSheets as Sheet[], options as Partial<OptimizationOptions>);
    } catch (err) {
      // Computation failed (invalid geometry combination): the list no longer
      // counts, and only a credit that was actually taken is given back.
      if (openedList) await releasePlanList(supabaseAdmin, user.id, openedList);
      if (creditsCharged > 0) {
        await supabaseAdmin.rpc('add_credits', {
          p_user_id: user.id,
          p_credits: creditsCharged,
          p_stripe_payment_id: `optimize_refund_${Date.now()}_${Math.random().toString(36).slice(2)}`,
          p_pack_id: 'refund',
        });
      }
      throw err;
    }

    return NextResponse.json({
      success: true,
      result,
      creditsCharged,
      ...(balance !== null ? { creditsRemaining: balance } : {}),
      ...(typedListsLeft !== null ? { typedListsLeft } : {}),
      // A paid run hands out a pass, which only counts while the ledger cannot
      // tell the lists apart; a free run keeps the pass it came with.
      ...(issuePass ? { analysisPass: issueAnalysisPass(passSecret, user.id) ?? undefined } : {}),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Erreur inconnue';
    return NextResponse.json(
      { error: 'OPTIMIZATION_FAILED', message },
      { status: 500 }
    );
  }
}
