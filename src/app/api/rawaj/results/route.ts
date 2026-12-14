import { NextResponse } from 'next/server';
import { getAdminDb, isMissingMigration } from '@/lib/admin/db';
import { count, isRawajRequest, parseRange, rawajSecret } from '@/lib/rawaj/results';

export const dynamic = 'force-dynamic';
// On a GET-only handler, `force-dynamic` alone leaves Next 14's Data Cache on
// for the Supabase calls: a range asked once kept answering its first count
// (14/12/2026, read 12/12 at 15:00 = 0 while the day ended at 4).
export const fetchCache = 'force-no-store';

/**
 * GET /api/rawaj/results?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Authorization: Bearer <RAWAJ_RESULTS_SECRET>
 *
 * -> { from, to, signups, new_clients }: accounts created, and accounts that
 * paid for the first time, between the two days (Casablanca, both included).
 * Counts only (see src/lib/rawaj/results.ts and migration 024).
 *
 * Without the secret configured the route does not exist (404), so a
 * deployment that has not set it exposes nothing.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };

const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: NO_STORE });

export async function GET(request: Request) {
  const secret = rawajSecret();
  if (!secret) return fail('NOT_FOUND', 404);
  if (!isRawajRequest(request.headers.get('authorization'), secret)) return fail('UNAUTHORIZED', 401);

  const range = parseRange(new URL(request.url).searchParams);
  if (!range) return fail('INVALID_RANGE', 400);

  const db = getAdminDb();
  if (!db) return fail('NOT_CONFIGURED', 503);

  const { data, error } = await db.rpc('rawaj_results', { p_from: range.from, p_to: range.to });
  if (error) {
    if (isMissingMigration(error)) return fail('MIGRATION_MISSING', 503);
    console.error('rawaj_results failed:', error.message);
    return fail('ERROR', 500);
  }

  const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const signups = count(row.signups);
  const newClients = count(row.new_clients);
  if (signups === null || newClients === null) return fail('ERROR', 500);

  return NextResponse.json({ ...range, signups, new_clients: newClients }, { headers: NO_STORE });
}
