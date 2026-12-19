/**
 * Linking a site account and a WhatsApp number (spec 2026-12-19-whatsapp-
 * connexion §3, migration 033): the signed-in account makes a one-time code
 * (/api/account/whatsapp), the number sends « ربط CODE » to the bot, which
 * shows the account (masked) and asks ✅ / ❌. Only the ✅ of that number links
 * it, or brings its bot account into the site account (whatsapp_link_number,
 * option C). The code alone links nothing.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { LINK_COPY, type Lang, type MenuButton } from '@/lib/whatsapp/copy';

export const LINK_CODE_TTL_MS = 15 * 60 * 1000;
/** No 0/O, 1/I/L: read aloud or copied by hand without a mistake. */
export const LINK_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const CODES = 'whatsapp_link_codes';
const BOT_DOMAIN = '@whatsapp.qatlia.ma';

type Deliver = (text: string, kind: 'fixed') => Promise<boolean>;
type DeliverChoice = (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
type DbError = { code?: string; message?: string } | null;

const describe = (error: unknown) => (error instanceof Error ? error.name : 'unknown error');
const missingTable = (error: DbError) => error?.code === '42P01' || error?.code === 'PGRST205';

export function newLinkCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) code += LINK_ALPHABET[Math.floor(random() * LINK_ALPHABET.length) % LINK_ALPHABET.length];
  return code;
}

/** A code of this account, valid LINK_CODE_TTL_MS; a duplicate is drawn again. Throws on a database error. */
export async function createLinkCode(db: SupabaseClient, userId: string, now: Date): Promise<string> {
  const expiresAt = new Date(now.getTime() + LINK_CODE_TTL_MS).toISOString();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = newLinkCode();
    const { error } = await db.from(CODES).insert({ code, user_id: userId, expires_at: expiresAt });
    if (!error) return code;
    if (error.code !== '23505') throw new Error(`[link] code not saved (${error.code ?? 'error'})`);
  }
  throw new Error('[link] no free code');
}

const LINK_REQUEST = /^(?:ربط|link|lier)\s+([A-Za-z0-9]{6})$/i;

/** « ربط ABC234 » (or link / lier), any case and spacing: the code; anything else null. */
export function parseLinkRequest(text: string | null): string | null {
  if (!text) return null;
  const match = LINK_REQUEST.exec(text.trim().replace(/\s+/g, ' '));
  if (!match) return null;
  const code = match[1].toUpperCase();
  return code.split('').every((c) => LINK_ALPHABET.includes(c)) ? code : null;
}

/** b•••@gmail.com; a bot account's technical address as its masked number. */
export function maskEmail(email: string): string {
  const lower = email.toLowerCase();
  if (lower.endsWith(BOT_DOMAIN)) {
    const digits = lower.slice(0, -BOT_DOMAIN.length).replace(/\D/g, '');
    return `+${digits.slice(0, 3)} ${digits.slice(3, 4)}•• ••• ${digits.slice(-3)}`;
  }
  const at = email.indexOf('@');
  return at > 0 ? `${email[0]}•••${email.slice(at)}` : '•••';
}

interface CodeRow {
  code: string;
  user_id: string;
  wa_id: string | null;
  expires_at: string;
  used_at: string | null;
}

const usable = (row: CodeRow | null, waId: string, now: Date): row is CodeRow =>
  row !== null && row.used_at === null && new Date(row.expires_at).getTime() > now.getTime() && (row.wa_id === null || row.wa_id === waId);

async function say(deliver: Deliver, text: string): Promise<void> {
  try {
    await deliver(text, 'fixed');
  } catch (error) {
    console.error('[whatsapp] link: could not send a text', describe(error));
  }
}

/** How many projects the number's own account (another one) holds; 0 when unknown. */
async function otherAccountProjects(db: SupabaseClient, waId: string, target: string): Promise<number | null> {
  const linked = await db.from('whatsapp_accounts').select('user_id').eq('wa_id', waId).maybeSingle();
  const userId = (linked.data as { user_id?: unknown } | null)?.user_id;
  if (linked.error || typeof userId !== 'string' || userId === target) return null;
  const projects = await db.from('projects').select('id').eq('user_id', userId).limit(1000);
  return projects.error ? 0 : (projects.data ?? []).length;
}

/**
 * « ربط CODE » from this number: the code kept for it, then ✅ / ❌ with the
 * account it would join. 'unavailable' before migration 033 (nothing said).
 */
export async function askLinkConfirmation(input: {
  db: SupabaseClient;
  waId: string;
  code: string;
  lang: Lang;
  now: Date;
  deliver: Deliver;
  deliverChoice: DeliverChoice;
}): Promise<'asked' | 'invalid' | 'unavailable'> {
  const { db, waId, code, lang, now } = input;
  try {
    const found = await db.from(CODES).select('code, user_id, wa_id, expires_at, used_at').eq('code', code).maybeSingle();
    if (missingTable(found.error)) return 'unavailable';
    if (found.error) throw new Error(found.error.code ?? 'lookup failed');
    const row = (found.data as CodeRow | null) ?? null;
    if (!usable(row, waId, now)) {
      await say(input.deliver, LINK_COPY.invalid[lang]);
      return 'invalid';
    }
    const kept = await db.from(CODES).update({ wa_id: waId }).eq('code', code);
    if (kept.error) throw new Error(kept.error.code ?? 'update failed');

    const target = await db.auth.admin.getUserById(row.user_id);
    const email = target.data?.user?.email;
    if (target.error || !email) throw new Error('account without an email');
    const masked = maskEmail(email);
    const projects = await otherAccountProjects(db, waId, row.user_id);
    const text = projects ? LINK_COPY.confirmMerge(lang, masked, projects) : LINK_COPY.confirm(lang, masked);
    await input.deliverChoice(text, [
      { id: 'link_yes', title: LINK_COPY.yes[lang] },
      { id: 'link_no', title: LINK_COPY.no[lang] },
    ]);
    return 'asked';
  } catch (error) {
    console.error('[whatsapp] link confirmation failed', describe(error));
    await say(input.deliver, LINK_COPY.failed[lang]);
    return 'invalid';
  }
}

/** ✅ / ❌ under the question: links (or merges) through whatsapp_link_number, or frees the code. */
export async function answerLinkConfirmation(input: {
  db: SupabaseClient;
  waId: string;
  yes: boolean;
  lang: Lang;
  now: Date;
  deliver: Deliver;
}): Promise<'linked' | 'merged' | 'already' | 'refused' | 'invalid' | 'cancelled' | 'failed'> {
  const { db, waId, lang, now } = input;
  try {
    const found = await db
      .from(CODES)
      .select('code, user_id, wa_id, expires_at, used_at')
      .eq('wa_id', waId)
      .is('used_at', null)
      .gt('expires_at', now.toISOString())
      .order('created_at', { ascending: false })
      .limit(1);
    const row = ((found.data as CodeRow[] | null) ?? [])[0] ?? null;
    if (found.error || !usable(row, waId, now)) {
      await say(input.deliver, LINK_COPY.invalid[lang]);
      return 'invalid';
    }
    if (!input.yes) {
      await db.from(CODES).update({ wa_id: null }).eq('code', row.code);
      await say(input.deliver, LINK_COPY.cancelled[lang]);
      return 'cancelled';
    }
    const { data, error } = await db.rpc('whatsapp_link_number', { p_wa_id: waId, p_code: row.code });
    const result = (data ?? {}) as { ok?: boolean; result?: string; error?: string };
    if (error) throw new Error(error.code ?? 'rpc failed');
    if (result.ok && (result.result === 'linked' || result.result === 'merged' || result.result === 'already')) {
      await say(input.deliver, LINK_COPY[result.result][lang]);
      return result.result;
    }
    if (result.error === 'OTHER_ACCOUNT') {
      await say(input.deliver, LINK_COPY.otherAccount[lang]);
      return 'refused';
    }
    if (result.error === 'CODE_INVALID') {
      await say(input.deliver, LINK_COPY.invalid[lang]);
      return 'invalid';
    }
    throw new Error(result.error ?? 'unknown result');
  } catch (error) {
    console.error('[whatsapp] link answer failed', describe(error));
    await say(input.deliver, LINK_COPY.failed[lang]);
    return 'failed';
  }
}
