/**
 * The WhatsApp numbers of the signed-in account (spec 2026-12-19-whatsapp-
 * connexion §3, migration 033):
 *   GET     its numbers, masked; `enabled: false` before 033 (the block hides)
 *   POST    a one-time code and the bot's chat with « ربط CODE » written
 *   DELETE  { waId } one of its numbers, never the last way to log in
 *   PATCH   { code, accept } confirms a number that tapped ✅ (then it links)
 * The service role reads and writes, always scoped to this user.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAdminDb, isMissingMigration } from '@/lib/admin/db';
import { botNumber, canRemoveNumber, isBotEmail, maskNumber } from '@/lib/account-logins';
import { confirmLinkOnSite, createLinkCode, pendingLinks } from '@/lib/whatsapp/link-account';
import { BOT_WHATSAPP } from '@/lib/whatsapp/site-contact';

export const dynamic = 'force-dynamic';

type SessionUser = { id: string; email?: string | null; identities?: Array<{ provider?: string }> | null };

async function sessionUser(): Promise<SessionUser | null> {
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  return (data?.user as SessionUser | null) ?? null;
}

const unauthorized = () => NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 });
const unavailable = () => NextResponse.json({ error: 'UNAVAILABLE' }, { status: 503 });

async function numbersOf(userId: string): Promise<string[] | 'missing' | null> {
  const db = getAdminDb();
  if (!db) return null;
  const codes = await db.from('whatsapp_link_codes').select('code').eq('user_id', userId).limit(1);
  if (isMissingMigration(codes.error)) return 'missing';
  const rows = await db.from('whatsapp_accounts').select('wa_id').eq('user_id', userId);
  if (isMissingMigration(rows.error)) return 'missing';
  if (rows.error) return null;
  return ((rows.data as Array<{ wa_id?: unknown }> | null) ?? []).map((r) => r.wa_id).filter((w): w is string => typeof w === 'string');
}

export async function GET(): Promise<Response> {
  const user = await sessionUser();
  if (!user) return unauthorized();
  const numbers = await numbersOf(user.id);
  if (numbers === 'missing') return NextResponse.json({ enabled: false, numbers: [], pending: [] });
  if (numbers === null) return unavailable();
  const db = getAdminDb();
  let pending: Array<{ code: string; masked: string }> = [];
  try {
    pending = db ? (await pendingLinks(db, user.id, new Date())).map((p) => ({ code: p.code, masked: maskNumber(p.waId) })) : [];
  } catch {
    // The numbers still show; the confirmation waits for the next look.
  }
  return NextResponse.json({ enabled: true, numbers: numbers.map((waId) => ({ waId, masked: maskNumber(waId) })), pending });
}

/**
 * { code, accept }: the signed-in account confirms (or refuses) a number that
 * tapped ✅ under « ربط CODE ». Only then is it linked, or its bot account
 * brought in (spec §3; final review 19/12: a leaked code alone links nothing).
 */
export async function PATCH(request: Request): Promise<Response> {
  const user = await sessionUser();
  if (!user) return unauthorized();
  const body = (await request.json().catch(() => null)) as { code?: unknown; accept?: unknown } | null;
  const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!code) return NextResponse.json({ result: 'invalid' });
  const db = getAdminDb();
  if (!db) return unavailable();
  try {
    const result = await confirmLinkOnSite({ db, userId: user.id, code, accept: body?.accept === true, now: new Date() });
    return NextResponse.json({ result });
  } catch (error) {
    console.error('[account] link not confirmed', error instanceof Error ? error.message : 'error');
    return unavailable();
  }
}

export async function POST(): Promise<Response> {
  const user = await sessionUser();
  if (!user) return unauthorized();
  const db = getAdminDb();
  if (!db) return unavailable();
  try {
    const code = await createLinkCode(db, user.id, new Date());
    return NextResponse.json({ code, href: `https://wa.me/${BOT_WHATSAPP}?text=${encodeURIComponent(`ربط ${code}`)}` });
  } catch (error) {
    console.error('[account] link code not made', error instanceof Error ? error.message : 'error');
    return unavailable();
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const user = await sessionUser();
  if (!user) return unauthorized();
  const body = (await request.json().catch(() => null)) as { waId?: unknown } | null;
  const waId = typeof body?.waId === 'string' ? body.waId.replace(/\D/g, '') : '';
  const numbers = await numbersOf(user.id);
  if (numbers === null || numbers === 'missing') return unavailable();
  if (!waId || !numbers.includes(waId)) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });

  const allowed = canRemoveNumber({
    numbers: numbers.length,
    hasGoogle: (user.identities ?? []).some((identity) => identity.provider === 'google'),
    hasRealEmail: Boolean(user.email) && !isBotEmail(user.email),
    ownNumber: botNumber(user.email) === waId,
  });
  if (!allowed) return NextResponse.json({ error: 'LAST_LOGIN' }, { status: 409 });

  const db = getAdminDb();
  if (!db) return unavailable();
  const { error } = await db.from('whatsapp_accounts').delete().eq('user_id', user.id).eq('wa_id', waId);
  if (error) return unavailable();
  return NextResponse.json({ ok: true });
}
