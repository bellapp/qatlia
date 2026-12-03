import { createHash, timingSafeEqual } from 'node:crypto';
import type { Env } from '@/lib/billing/config';

/**
 * Rawaj, the agency that runs QatliA's visibility, shows on its client
 * dashboard how many accounts were created and how many accounts paid for the
 * first time in each of its monthly periods. It reads them from
 * /api/rawaj/results with a secret of its own, never with a database key.
 *
 * Only counts leave QatliA (migration 024, rawaj_results).
 */

/** Shorter than this, the secret is treated as unset and the route answers 404. */
export const MIN_SECRET_LENGTH = 32;

/** A Rawaj period is about a month; anything much longer is a mistake. */
export const MAX_SPAN_DAYS = 62;

/** The configured secret, or null when the route is closed. */
export function rawajSecret(env: Env = process.env): string | null {
  const value = env.RAWAJ_RESULTS_SECRET?.trim();
  return value && value.length >= MIN_SECRET_LENGTH ? value : null;
}

/** True when the Authorization header carries exactly `Bearer <secret>`. */
export function isRawajRequest(header: string | null, secret: string): boolean {
  if (!header || !header.startsWith('Bearer ')) return false;
  // Compare digests: equal lengths, and no early exit on the first wrong byte.
  const received = createHash('sha256').update(header.slice('Bearer '.length).trim()).digest();
  const expected = createHash('sha256').update(secret).digest();
  return timingSafeEqual(received, expected);
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day written YYYY-MM-DD, as a UTC timestamp at midnight; null otherwise. */
function day(value: string | null): number | null {
  const m = value ? DAY.exec(value) : null;
  if (!m) return null;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(at).toISOString().slice(0, 10) === value ? at : null;
}

export type Range = { from: string; to: string };

/** The `from` / `to` days of the query (both included), or null when they are not a valid period. */
export function parseRange(params: URLSearchParams): Range | null {
  const from = params.get('from');
  const to = params.get('to');
  const start = day(from);
  const end = day(to);
  if (start === null || end === null || end < start) return null;
  if ((end - start) / 86_400_000 + 1 > MAX_SPAN_DAYS) return null;
  return { from: from as string, to: to as string };
}

/** A whole count from the database answer, or null when it is not one. */
export function count(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;
}
