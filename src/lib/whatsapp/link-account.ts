/**
 * Linking a site account and a WhatsApp number (spec 2026-12-19-whatsapp-
 * connexion §3, migration 033): the signed-in account makes a one-time code
 * (/api/account/whatsapp), the number sends « ربط CODE » to the bot, which
 * shows the account (masked) and asks ✅ / ❌. Only the ✅ of that number links
 * it, or brings its bot account into the site account (whatsapp_link_number,
 * option C). The code alone links nothing.
 */

import { randomInt } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LINK_COPY, type Lang, type MenuButton } from '@/lib/whatsapp/copy';
import { moveScans, moveScansBack, withMovedScans } from '@/lib/whatsapp/kept-photo';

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

/** `pick(max)` draws 0..max-1: a cryptographic draw by default (a code is a secret). */
export function newLinkCode(pick: (max: number) => number = randomInt): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) code += LINK_ALPHABET[pick(LINK_ALPHABET.length) % LINK_ALPHABET.length];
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
    // One question at a time: a ✅ always answers the code just asked about.
    await db.from(CODES).update({ wa_id: null, number_ok_at: null }).eq('wa_id', waId).is('used_at', null).neq('code', code);
    const kept = await db.from(CODES).update({ wa_id: waId }).eq('code', code).is('used_at', null).or(`wa_id.is.null,wa_id.eq.${waId}`);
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

/**
 * ✅ / ❌ under the question. ✅ is the number's half only (number_ok_at): the
 * signed-in account that made the code confirms on the site (confirmLinkOnSite),
 * so a leaked code never lets a stranger's number in. ❌ burns the code.
 */
export async function answerLinkConfirmation(input: {
  db: SupabaseClient;
  waId: string;
  yes: boolean;
  lang: Lang;
  now: Date;
  deliver: Deliver;
}): Promise<'number_ok' | 'invalid' | 'cancelled' | 'failed'> {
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
      await db.from(CODES).update({ used_at: now.toISOString() }).eq('code', row.code);
      await say(input.deliver, LINK_COPY.cancelled[lang]);
      return 'cancelled';
    }
    const marked = await db.from(CODES).update({ number_ok_at: now.toISOString() }).eq('code', row.code).is('used_at', null);
    if (marked.error) throw new Error(marked.error.code ?? 'update failed');
    await say(input.deliver, LINK_COPY.onSite[lang]);
    return 'number_ok';
  } catch (error) {
    console.error('[whatsapp] link answer failed', describe(error));
    await say(input.deliver, LINK_COPY.failed[lang]);
    return 'failed';
  }
}

export type SiteLinkOutcome = 'linked' | 'merged' | 'already' | 'refused' | 'has_scans' | 'invalid' | 'declined';

type LinkResult = { ok?: boolean; result?: string; error?: string };

async function linkNumber(db: SupabaseClient, waId: string, code: string): Promise<LinkResult> {
  const { data, error } = await db.rpc('whatsapp_link_number', { p_wa_id: waId, p_code: code });
  if (error) throw new Error(error.code ?? 'rpc failed');
  return (data ?? {}) as LinkResult;
}

/**
 * The number's bot account holds photos of its sheets (kept-photo.ts), which
 * the site account could not open: HAS_SCANS, answered once everything else
 * about the link was checked, with the code still good (migration 033). They
 * are moved to the site account's folder first, then the link is asked again
 * and the projects brought in follow their photos. When they cannot move, or
 * the link is still refused, they go back and `refused` stands: the advisor
 * does it by hand, as before.
 */
async function linkWithPhotos(db: SupabaseClient, waId: string, code: string, target: string, refused: LinkResult): Promise<LinkResult> {
  const linked = await db.from('whatsapp_accounts').select('user_id').eq('wa_id', waId).maybeSingle();
  const bot = (linked.data as { user_id?: unknown } | null)?.user_id;
  if (linked.error || typeof bot !== 'string' || bot === target) return refused;
  const projects = await db.from('projects').select('id, options_json').eq('user_id', bot);
  if (projects.error) return refused;

  const names = await moveScans(db, bot, target);
  if (!names) return refused;
  let result: LinkResult;
  try {
    result = await linkNumber(db, waId, code);
  } catch (error) {
    // No answer is not a no: the link may have been made before the connection broke.
    const now = await db.from('whatsapp_accounts').select('user_id').eq('wa_id', waId).maybeSingle();
    if ((now.data as { user_id?: unknown } | null)?.user_id !== target) {
      await moveScansBack(db, bot, target, names);
      throw error;
    }
    result = { ok: true, result: 'merged' };
  }
  if (!result.ok) {
    await moveScansBack(db, bot, target, names);
    return result;
  }
  for (const project of (projects.data as Array<{ id: string; options_json: unknown }> | null) ?? []) {
    const options = withMovedScans(project.options_json, bot, target);
    if (!options) continue;
    // eslint-disable-next-line no-await-in-loop
    const { error } = await db.from('projects').update({ options_json: options }).eq('id', project.id).eq('user_id', target);
    // Linked all the same: the project shows its small picture only.
    if (error) console.error('[whatsapp] project photo not followed', error.code ?? 'error');
  }
  return result;
}

/**
 * « Confirmer » / « Refuser » on the site, by the signed-in account that made
 * the code, once its number tapped ✅: links or merges (whatsapp_link_number).
 * Another account's code, or one the number did not confirm: 'invalid'.
 * Throws on a database error.
 */
export async function confirmLinkOnSite(input: {
  db: SupabaseClient;
  userId: string;
  code: string;
  accept: boolean;
  now: Date;
}): Promise<SiteLinkOutcome> {
  const { db, userId, code, now } = input;
  const found = await db.from(CODES).select('code, user_id, wa_id, number_ok_at, expires_at, used_at').eq('code', code).maybeSingle();
  if (found.error) throw new Error(found.error.code ?? 'lookup failed');
  const row = (found.data as (CodeRow & { number_ok_at: string | null }) | null) ?? null;
  if (!row || row.user_id !== userId || !row.wa_id || !row.number_ok_at || !usable(row, row.wa_id, now)) return 'invalid';
  if (!input.accept) {
    await db.from(CODES).update({ used_at: now.toISOString() }).eq('code', code);
    return 'declined';
  }
  let result = await linkNumber(db, row.wa_id, code);
  if (result.error === 'HAS_SCANS') result = await linkWithPhotos(db, row.wa_id, code, userId, result);
  if (result.ok && (result.result === 'linked' || result.result === 'merged' || result.result === 'already')) return result.result;
  if (result.error === 'OTHER_ACCOUNT') return 'refused';
  if (result.error === 'HAS_SCANS') return 'has_scans';
  return 'invalid';
}

/** Codes of this account whose number tapped ✅ and wait for « Confirmer » on the site. */
export async function pendingLinks(db: SupabaseClient, userId: string, now: Date): Promise<Array<{ code: string; waId: string }>> {
  const { data, error } = await db
    .from(CODES)
    .select('code, wa_id, number_ok_at, expires_at, used_at')
    .eq('user_id', userId)
    .is('used_at', null)
    .not('number_ok_at', 'is', null)
    .gt('expires_at', now.toISOString());
  if (error) throw new Error(error.code ?? 'lookup failed');
  return ((data as Array<{ code: string; wa_id: string | null; number_ok_at: string | null; expires_at: string; used_at: string | null }> | null) ?? [])
    .filter((r) => r.wa_id && r.number_ok_at && !r.used_at && new Date(r.expires_at).getTime() > now.getTime())
    .map((r) => ({ code: r.code, waId: r.wa_id as string }));
}
