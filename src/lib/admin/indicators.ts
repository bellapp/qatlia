import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { isMissingMigration } from './db';

/**
 * The « Indicateurs » page, read from admin_indicators() (migration 027) in
 * one call. The raw JSON is validated: an unexpected shape becomes an error
 * message on the page, never a crash or a NaN cell.
 */

const count = z.number().finite().nonnegative();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const RawIndicatorsSchema = z.object({
  daily: z.array(
    z.object({
      day,
      signups: count,
      reads: count,
      // Migration 028. Absent while only 027 is applied: the page shows « — ».
      images: count.optional(),
      wa_images: count.optional(),
      credits: count.optional(),
      jobs: count,
      cutters: count,
    })
  ),
  week: z.array(day),
  users: z.array(
    z.object({
      user_id: z.string().min(1),
      email: z.string().nullable(),
      name: z.string().nullable(),
      total: count,
      days: z.array(count),
      // Migration 029. Absent before it: the page shows « — ».
      credits: count.optional(),
      credit_days: z.array(count).optional(),
    })
  ),
  activation: z.object({
    signups: count,
    read_24h: count,
    read_ever: count,
    plan_24h: count,
    plan_ever: count,
    paid: count,
  }),
  cohorts: z.array(z.object({ month: z.string(), complete: z.boolean(), signups: count, plan_7d: count, paid_30d: count })),
  sources: z.array(
    z.object({
      source: z.string(),
      signups_d30: count,
      plan_d30: count,
      paid_d30: count,
      signups_total: count,
      paid_total: count,
    })
  ),
});

export interface DailyRow {
  day: string;
  signups: number;
  /** Paid photo analyses (one per group of up to 4 images), as « Analyses » on the overview. */
  reads: number;
  /** Cut-list images read on the site; null before migration 028. */
  images: number | null;
  /** Images read by the WhatsApp bot; null before migration 028. */
  waImages: number | null;
  /** Credits used; null before migration 028. */
  credits: number | null;
  /** Cutting jobs: one per account and cut list, re-runs counted once. */
  jobs: number;
  /** Clients who made at least one of them. */
  cutters: number;
}

export interface UserJobsRow {
  userId: string;
  email: string | null;
  name: string | null;
  total: number;
  /** One figure per day of `Indicators.week`, oldest first. */
  days: number[];
  /** Credits used over the week; null before migration 029. */
  credits: number | null;
  /** Credits used per day of `Indicators.week`; null before migration 029. */
  creditDays: number[] | null;
}

export interface Indicators {
  daily: DailyRow[];
  week: string[];
  users: UserJobsRow[];
  activation: { signups: number; read24h: number; readEver: number; plan24h: number; planEver: number; paid: number };
  cohorts: { month: string; complete: boolean; signups: number; plan7d: number; paid30d: number }[];
  sources: { source: string; signupsD30: number; planD30: number; paidD30: number; signupsTotal: number; paidTotal: number }[];
}

export function parseIndicators(raw: unknown): Indicators | null {
  const parsed = RawIndicatorsSchema.safeParse(raw);
  if (!parsed.success) return null;
  const r = parsed.data;
  // A row of the per-client table must line up with the days of its header.
  if (r.users.some((u) => u.days.length !== r.week.length)) return null;
  if (r.users.some((u) => u.credit_days !== undefined && u.credit_days.length !== r.week.length)) return null;
  return {
    daily: r.daily.map((d) => ({
      day: d.day,
      signups: d.signups,
      reads: d.reads,
      images: d.images ?? null,
      waImages: d.wa_images ?? null,
      credits: d.credits ?? null,
      jobs: d.jobs,
      cutters: d.cutters,
    })),
    week: r.week,
    users: r.users.map((u) => ({
      userId: u.user_id,
      email: u.email,
      name: u.name,
      total: u.total,
      days: u.days,
      credits: u.credits ?? null,
      creditDays: u.credit_days ?? null,
    })),
    activation: {
      signups: r.activation.signups,
      read24h: r.activation.read_24h,
      readEver: r.activation.read_ever,
      plan24h: r.activation.plan_24h,
      planEver: r.activation.plan_ever,
      paid: r.activation.paid,
    },
    cohorts: r.cohorts.map((c) => ({ month: c.month, complete: c.complete, signups: c.signups, plan7d: c.plan_7d, paid30d: c.paid_30d })),
    sources: r.sources.map((s) => ({
      source: s.source,
      signupsD30: s.signups_d30,
      planD30: s.plan_d30,
      paidD30: s.paid_d30,
      signupsTotal: s.signups_total,
      paidTotal: s.paid_total,
    })),
  };
}

/** `part` out of `whole`, or null when there is nothing to divide by. */
export function share(part: number, whole: number): number | null {
  if (!(whole > 0) || !Number.isFinite(part)) return null;
  return part / whole;
}

/** "42 %", "4,5 %", or "—" when there is no figure. */
export function formatShare(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${(value * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
}

/** Cutting jobs per client who cut that day, or null on a day nobody did. */
export function jobsPerCutter(row: Pick<DailyRow, 'jobs' | 'cutters'>): number | null {
  if (!(row.cutters > 0)) return null;
  return row.jobs / row.cutters;
}

export interface DailyTotals {
  signups: number;
  reads: number;
  jobs: number;
  /** Site and WhatsApp images; null when the days do not carry them (before 028). */
  images: number | null;
  waImages: number | null;
  credits: number | null;
}

/** A sum of an optional figure: null as soon as one day lacks it. */
function sumOptional(daily: readonly DailyRow[], pick: (row: DailyRow) => number | null): number | null {
  let total = 0;
  for (const row of daily) {
    const value = pick(row);
    if (value === null) return null;
    total += value;
  }
  return total;
}

/** The totals of the daily table. Clients are not summed: the same one cuts on several days. */
export function dailyTotals(daily: readonly DailyRow[]): DailyTotals {
  return {
    signups: daily.reduce((n, row) => n + row.signups, 0),
    reads: daily.reduce((n, row) => n + row.reads, 0),
    jobs: daily.reduce((n, row) => n + row.jobs, 0),
    images: sumOptional(daily, (row) => row.images),
    waImages: sumOptional(daily, (row) => row.waImages),
    credits: sumOptional(daily, (row) => row.credits),
  };
}

const SOURCE_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  // Accounts the bot opens itself at a first sheet (src/lib/whatsapp/account.ts).
  whatsapp_bot: 'Compte créé par le bot WhatsApp',
  google: 'Google',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
};

/** The name shown for a signup_source; an account without one came untagged. */
export function sourceLabel(source: string): string {
  if (source === '') return 'Sans provenance';
  // An own key only: the source is whatever a link carried, « constructor » included.
  return Object.prototype.hasOwnProperty.call(SOURCE_LABELS, source) ? SOURCE_LABELS[source] : source;
}

export type IndicatorsResult = { status: 'ok'; indicators: Indicators } | { status: 'migration_missing' } | { status: 'error' };

export async function getIndicators(db: SupabaseClient): Promise<IndicatorsResult> {
  const { data, error } = await db.rpc('admin_indicators');
  if (error) {
    if (isMissingMigration(error)) return { status: 'migration_missing' };
    console.error('admin_indicators failed:', error.message);
    return { status: 'error' };
  }
  const indicators = parseIndicators(data);
  if (!indicators) {
    console.error('admin_indicators returned an unexpected shape');
    return { status: 'error' };
  }
  return { status: 'ok', indicators };
}
