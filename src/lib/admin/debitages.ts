/**
 * The cutting jobs run between two moments, to the minute, in Casablanca time
 * (owner request, 2026-12-22).
 *
 * A job is counted as on the « Indicateurs » page (migration 027): one client,
 * one Casablanca day, one list of pieces. Running the same list again the same
 * day adds a run to that job, not a job.
 *
 * The range helpers are pure; `getDebitages` reads with the service-role
 * client from ./db.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { summarizeProject } from './projects';

const TIME_ZONE = 'Africa/Casablanca';
const MINUTE = 60_000;
const DAY = 86_400_000;

const WALL_CLOCK = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** What a clock in Casablanca shows, as a `datetime-local` value: « 2026-12-22T10:30 ». */
export function casablancaMinute(date: Date): string {
  const parts = WALL_CLOCK.formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** Reads a wall-clock minute as if it were UTC; null when it is not a real date (31/02, 25:00). */
function asUtc(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 16) !== value) return null;
  return date.getTime();
}

/**
 * The moment a clock in Casablanca shows `value`. The offset is looked up for
 * that date: Morocco is at UTC+1, and at UTC+0 during Ramadan.
 */
export function parseCasablancaMinute(value: string): Date | null {
  const wall = asUtc(value);
  if (wall === null) return null;
  const offsetAt = (time: number) => (asUtc(casablancaMinute(new Date(time))) ?? time) - Math.floor(time / MINUTE) * MINUTE;
  const guess = wall - offsetAt(wall);
  // Looked up again at the result, for a time close to a clock change.
  return new Date(wall - offsetAt(guess));
}

export const DEBITAGE_PRESETS = ['heure', 'aujourdhui', 'hier'] as const;
export type DebitagePreset = (typeof DEBITAGE_PRESETS)[number];

export interface DebitageRange {
  /** The two fields of the form, both minutes included. */
  du: string;
  au: string;
  from: Date;
  /** Exclusive: the start of the minute after `au`, so 11:30:45 is « au 11:30 ». */
  until: Date;
  preset: DebitagePreset | null;
}

export type DebitageRangeResult =
  | { status: 'ok'; range: DebitageRange }
  /** The fields are given back as typed, to be corrected. */
  | { status: 'invalid' | 'reversed'; du: string; au: string };

type SearchParams = Record<string, string | string[] | undefined>;

const single = (value: string | string[] | undefined): string => (typeof value === 'string' ? value : '');

function presetFields(preset: DebitagePreset, now: Date): { du: string; au: string } {
  const current = casablancaMinute(now);
  const today = current.slice(0, 10);
  if (preset === 'heure') return { du: casablancaMinute(new Date(now.getTime() - 60 * MINUTE)), au: current };
  if (preset === 'aujourdhui') return { du: `${today}T00:00`, au: current };
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
  return { du: `${yesterday}T00:00`, au: `${yesterday}T23:59` };
}

/** The range asked for: `?du=…&au=…`, or a quick one (`?p=heure`); today when nothing is asked. */
export function parseDebitageRange(searchParams: SearchParams, now: Date): DebitageRangeResult {
  const typed = { du: single(searchParams.du), au: single(searchParams.au) };
  const asked = single(searchParams.p);
  const isTyped = typed.du !== '' || typed.au !== '';
  const preset = isTyped ? null : (DEBITAGE_PRESETS.find((p) => p === asked) ?? 'aujourdhui');
  const { du, au } = preset ? presetFields(preset, now) : typed;

  const from = parseCasablancaMinute(du);
  const last = parseCasablancaMinute(au);
  if (!from || !last) return { status: 'invalid', du, au };
  if (last.getTime() < from.getTime()) return { status: 'reversed', du, au };
  return { status: 'ok', range: { du, au, from, until: new Date(last.getTime() + MINUTE), preset } };
}

/** One saved run, as `RUN_COLUMNS` returns it. */
export interface DebitageRun {
  id: string;
  user_id: string;
  name: string | null;
  material: string | null;
  sheet_width: number | string | null;
  sheet_height: number | string | null;
  created_at: string;
  pieces: unknown;
  sheetsUsed: unknown;
  wastePercentage: unknown;
  source: unknown;
}

export interface Debitage {
  /** The latest run of the job in the range: the project the row opens. */
  projectId: string;
  userId: string;
  name: string;
  lastRunAt: string;
  runs: number;
  pieceCount: number;
  sheetsUsed: number | null;
  wastePercentage: number | null;
  /** Planned by the WhatsApp bot rather than on the site. */
  whatsapp: boolean;
}

/** Groups runs, newest first, into jobs. */
export function groupDebitages(runs: readonly DebitageRun[]): Debitage[] {
  const jobs = new Map<string, Debitage>();
  for (const run of runs) {
    const day = casablancaMinute(new Date(run.created_at)).slice(0, 10);
    // The database normalises jsonb, so the same list always reads as the same text.
    const list = Array.isArray(run.pieces) ? JSON.stringify(run.pieces) : run.id;
    const key = `${run.user_id}|${day}|${list}`;
    const known = jobs.get(key);
    if (known) {
      known.runs += 1;
      continue;
    }
    const project = summarizeProject({
      ...run,
      options_json: { pieces: run.pieces, result: { sheetsUsed: run.sheetsUsed, wastePercentage: run.wastePercentage } },
    });
    jobs.set(key, {
      projectId: run.id,
      userId: run.user_id,
      name: project.name,
      lastRunAt: run.created_at,
      runs: 1,
      pieceCount: project.pieceCount,
      sheetsUsed: project.sheetsUsed,
      wastePercentage: project.wastePercentage,
      whatsapp: run.source === 'whatsapp',
    });
  }
  return Array.from(jobs.values());
}

/** Never `options_json` whole: it holds the photos' thumbnails and the full plan. */
const RUN_COLUMNS =
  'id, user_id, name, material, sheet_width, sheet_height, created_at, options_json->pieces, options_json->result->sheetsUsed, options_json->result->wastePercentage, options_json->source';

const RUN_PAGE = 500;
export const RUN_LIMIT = 3000;
const PROFILE_CHUNK = 100;

export interface DebitageClient {
  name: string | null;
  email: string | null;
}

export type DebitagesResult =
  | {
      status: 'ok';
      debitages: Debitage[];
      /** By user id; a client without a profile is absent. */
      clients: Record<string, DebitageClient>;
      runs: number;
      /** True when the range holds more than RUN_LIMIT runs: only the latest are counted. */
      truncated: boolean;
    }
  | { status: 'error' };

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);

export async function getDebitages(db: SupabaseClient, range: Pick<DebitageRange, 'from' | 'until'>): Promise<DebitagesResult> {
  // By id: a plan saved while the pages are read shifts them by one.
  const runs = new Map<string, DebitageRun>();
  let truncated = false;
  for (let start = 0; ; start += RUN_PAGE) {
    // One row past the limit tells a full range from a cut one.
    const end = Math.min(start + RUN_PAGE, RUN_LIMIT + 1) - 1;
    const { data, error } = await db
      .from('projects')
      .select(RUN_COLUMNS)
      .gte('created_at', range.from.toISOString())
      .lt('created_at', range.until.toISOString())
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(start, end);
    if (error) {
      console.error('admin debitages read failed:', error.message);
      return { status: 'error' };
    }
    const page = (Array.isArray(data) ? data : []) as unknown as DebitageRun[];
    for (const run of page) {
      if (runs.size < RUN_LIMIT) runs.set(run.id, run);
      else if (!runs.has(run.id)) truncated = true;
    }
    if (truncated || page.length < RUN_PAGE || end >= RUN_LIMIT) break;
  }

  const debitages = groupDebitages(Array.from(runs.values()));
  const userIds = Array.from(new Set(debitages.map((d) => d.userId)));
  const chunks: string[][] = [];
  for (let i = 0; i < userIds.length; i += PROFILE_CHUNK) chunks.push(userIds.slice(i, i + PROFILE_CHUNK));
  const profiles = await Promise.all(chunks.map((ids) => db.from('profiles').select('id, email, full_name').in('id', ids)));

  const clients: Record<string, DebitageClient> = {};
  for (const { data, error } of profiles) {
    // Without the names the list still stands: the page shows the ids.
    if (error) console.error('admin debitages names failed:', error.message);
    for (const row of (Array.isArray(data) ? data : []) as Record<string, unknown>[]) {
      clients[String(row.id)] = { name: text(row.full_name), email: text(row.email) };
    }
  }
  return { status: 'ok', debitages, clients, runs: runs.size, truncated };
}
