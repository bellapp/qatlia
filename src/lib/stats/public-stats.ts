import type { SupabaseClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { getAdminDb, isMissingMigration } from '@/lib/admin/db';
import { getSupabaseAdminConfig } from '@/lib/billing/config';
import { DEFAULT_STOCK_SHEET } from '@/lib/cutting/binpacking';
import { AVERAGE_PANEL_PRICE_MAD, reusableOffcutValueMad } from '@/lib/whatsapp/photo-summary';
import type { PublicStats } from './display';

/**
 * The landing page's key figures, read from public_stats() (migration 026)
 * with the service role, cached one day.
 *
 * Since migration 030 public_stats() returns a snapshot the database computes
 * once a day (pg_cron): the read is one row, and no longer runs into the
 * API's 8 s statement timeout as the on-call computation did.
 *
 * Server-only: it reaches the service-role client. The UI imports the type and
 * the display helpers from ./display.
 */

export type { PublicStats } from './display';

/** Revalidate the cached figures with revalidateTag(PUBLIC_STATS_TAG). */
export const PUBLIC_STATS_TAG = 'public-stats';
/** Once a day: the landing figures are a daily snapshot, not live counters. */
export const PUBLIC_STATS_REVALIDATE_SECONDS = 86400;

const count = z.number().finite().min(0);

const RawPublicStatsSchema = z.object({
  users: count,
  plans: count,
  plan_saves: count,
  sheets_read: count,
  offcuts: z.object({ count, reusable_m2: count }),
  computed_at: z.string(),
});

export function parsePublicStats(raw: unknown): PublicStats | null {
  const parsed = RawPublicStatsSchema.safeParse(raw);
  if (!parsed.success) return null;
  const s = parsed.data;
  return {
    users: s.users,
    plans: s.plans,
    planSaves: s.plan_saves,
    sheetsRead: s.sheets_read,
    reusableOffcuts: s.offcuts.count,
    reusableOffcutM2: s.offcuts.reusable_m2,
    reusableOffcutValueMad: Math.floor(reusableOffcutValueMad(s.offcuts.reusable_m2)),
    offcutValueBasis: {
      panelPriceMad: AVERAGE_PANEL_PRICE_MAD,
      panelHeightCm: DEFAULT_STOCK_SHEET.height,
      panelWidthCm: DEFAULT_STOCK_SHEET.width,
    },
    computedAt: s.computed_at,
  };
}

/** Why the figures could not be read; thrown so a failure is never cached. */
export class PublicStatsError extends Error {
  constructor(readonly kind: 'migration_missing' | 'rpc' | 'shape', message: string) {
    super(message);
    this.name = 'PublicStatsError';
  }
}

/** One read of public_stats(). Throws a PublicStatsError on any failure. */
export async function fetchPublicStats(db: SupabaseClient): Promise<PublicStats> {
  const { data, error } = await db.rpc('public_stats');
  if (error) {
    throw new PublicStatsError(isMissingMigration(error) ? 'migration_missing' : 'rpc', error.message ?? 'public_stats failed');
  }
  const stats = parsePublicStats(data);
  if (!stats) throw new PublicStatsError('shape', 'public_stats returned an unexpected shape');
  return stats;
}

const readCached = unstable_cache(
  async (): Promise<PublicStats> => {
    const db = getAdminDb();
    if (!db) throw new PublicStatsError('rpc', 'Supabase admin client unavailable');
    return fetchPublicStats(db);
  },
  ['public-stats', 'v1'],
  { revalidate: PUBLIC_STATS_REVALIDATE_SECONDS, tags: [PUBLIC_STATS_TAG] },
);

/** Each kind of failure is logged once per server process, not on every render. */
const logged = new Set<string>();

function logOnce(err: unknown): void {
  const kind = err instanceof PublicStatsError ? err.kind : 'unexpected';
  if (logged.has(kind)) return;
  logged.add(kind);
  const message = err instanceof Error ? err.message : String(err);
  if (kind === 'migration_missing') {
    console.warn('public_stats() is missing (migration 026 not applied): landing figures hidden');
  } else {
    console.error(`public_stats failed (${kind}): ${message}`);
  }
}

/**
 * The figures, or null — never a throw — when Supabase is not configured (CI,
 * e2e, a local build without .env), when migration 026 is not applied yet, or
 * on any error. A failure is not cached: the next render tries again.
 */
export async function getPublicStats(): Promise<PublicStats | null> {
  try {
    if (!getSupabaseAdminConfig()) return null;
    return await readCached();
  } catch (err) {
    logOnce(err);
    return null;
  }
}
