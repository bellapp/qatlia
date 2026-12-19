/**
 * The tap on « Ouvrir mon compte » (src/app/(site)/auth/whatsapp/page.tsx):
 * the one-time token of the login link the bot sent (login-link.ts) becomes a
 * session, then the projects. Only a POST: opening an address never logs in,
 * so a link preview cannot use the token. Never redirects anywhere else, and
 * never logs the token.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { pageLang } from '@/lib/whatsapp/login-page';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const { origin } = new URL(request.url);
  const form = await request.formData().catch(() => null);
  const token = typeof form?.get('t') === 'string' ? String(form.get('t')).trim() : '';
  const lang = pageLang(typeof form?.get('l') === 'string' ? String(form.get('l')) : undefined);

  if (token) {
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({ type: 'email', token_hash: token });
    if (!error) return NextResponse.redirect(`${origin}/history`, 303);
    console.error('[auth] whatsapp login link refused', error.name ?? 'error');
  }
  return NextResponse.redirect(`${origin}/auth/whatsapp?expired=1&l=${lang}`, 303);
}

export function GET(): Response {
  return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
}
