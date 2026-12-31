import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAdminDb, isMissingMigration } from '@/lib/admin/db';
import { deviceCookie, readDeviceCookie } from '@/lib/device';

export const dynamic = 'force-dynamic';

/**
 * POST: note that the signed-in account is open in this browser (src/lib/device.ts,
 * migration 034). The account is the session's, the device the cookie's; the
 * cookie is set only once the pair is recorded, so nothing is left in the
 * browser before the migration is applied.
 */
export async function POST(req: Request) {
  let userId: string | null = null;
  try {
    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    userId = data.user?.id ?? null;
  } catch {
    userId = null;
  }
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 });

  const db = getAdminDb();
  if (!db) return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 503 });

  const deviceId = readDeviceCookie(req.headers.get('cookie')) ?? randomUUID();
  try {
    const { error } = await db.rpc('record_account_device', { p_user_id: userId, p_device_id: deviceId });
    if (error) {
      if (!isMissingMigration(error)) console.error('[device] record failed:', error.message);
      return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 503 });
    }
  } catch (error) {
    console.error('[device] record failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 503 });
  }

  const res = NextResponse.json({ success: true });
  res.headers.append('Set-Cookie', deviceCookie(deviceId, new URL(req.url).protocol === 'https:'));
  return res;
}
