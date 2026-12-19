/**
 * A QatliA account per WhatsApp number (spec 2026-12-19-whatsapp-comptes,
 * migration 032): the bot's plans use its credits and become its projects.
 * The account is a normal one (auth user, profile, the 20 credits of the
 * profiles.credits default), made at the number's first sheet, never at a
 * mere « سلام ».
 *
 * A number that already has an account keeps it: the one the bot made (its
 * technical email), or the one it signed up with from a plan link (/w/<code>,
 * `whatsapp_existing_user`). The link `wa_id → user_id` is the table's: when
 * two messages of one number race, the row that got in first is the account.
 *
 * The bot works in account mode only once migration 032 is applied
 * (accountsEnabled); until then it keeps the free-read rules.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

const TABLE = 'whatsapp_accounts';
/** The bot's accounts have no inbox: the address only makes them unique and findable. */
const EMAIL_DOMAIN = 'whatsapp.qatlia.ma';
const ENABLED_TTL_MS = 60_000;

export interface WhatsappAccount {
  userId: string;
  /** Made by this call: the plan says the account and its free credits were made. */
  created: boolean;
}

interface DbError {
  code?: string;
  message?: string;
}

const isMissingTable = (error: DbError) => error.code === 'PGRST205' || error.code === '42P01';
const describe = (error: DbError | null) => `${error?.code ?? 'no code'}: ${error?.message ?? 'unknown error'}`;

let enabled: { value: boolean; at: number } | null = null;

/** Forgets the kept answer of accountsEnabled (tests). */
export function resetAccountsCache(): void {
  enabled = null;
}

/**
 * Whether migration 032 is applied, kept a minute. Only a missing table says
 * no: once 032 is applied the « one read per number » index is gone, and a
 * passing error must never bring the free-read rules back. Such an error is
 * not kept, and the account path answers « unavailable » if it lasts.
 */
export async function accountsEnabled(db: SupabaseClient, now: number = Date.now()): Promise<boolean> {
  if (enabled && now - enabled.at < ENABLED_TTL_MS) return enabled.value;
  const { error } = await db.from(TABLE).select('wa_id').limit(1);
  if (error && isMissingTable(error)) {
    enabled = { value: false, at: now };
    return false;
  }
  if (error) {
    console.error('[whatsapp] accounts check failed', describe(error));
    return true;
  }
  enabled = { value: true, at: now };
  return true;
}

export function accountEmail(waId: string): string {
  return `${waId.replace(/\D/g, '')}@${EMAIL_DOMAIN}`;
}

/** The account linked to this number, or null; nothing is made. Throws on a database error. */
export async function linkedAccount(db: SupabaseClient, waId: string): Promise<string | null> {
  const { data, error } = await db.from(TABLE).select('user_id').eq('wa_id', waId).maybeSingle();
  if (error) throw new Error(`[whatsapp] account lookup failed (${describe(error)})`);
  const userId = (data as { user_id?: unknown } | null)?.user_id;
  return typeof userId === 'string' ? userId : null;
}

/**
 * The account linked to this number and whether the link was confirmed from
 * the number (« ربط CODE » + ✅, migration 033); null without a link. Before
 * 033 there is no `confirmed` column: not confirmed. Throws on another error.
 */
export async function linkedAccountRow(db: SupabaseClient, waId: string): Promise<{ userId: string; confirmed: boolean } | null> {
  const { data, error } = await db.from(TABLE).select('user_id, confirmed').eq('wa_id', waId).maybeSingle();
  if (error && (error.code === '42703' || error.code === 'PGRST204')) {
    const userId = await linkedAccount(db, waId);
    return userId ? { userId, confirmed: false } : null;
  }
  if (error) throw new Error(`[whatsapp] account lookup failed (${describe(error)})`);
  const row = data as { user_id?: unknown; confirmed?: unknown } | null;
  return typeof row?.user_id === 'string' ? { userId: row.user_id, confirmed: row.confirmed === true } : null;
}

async function existingUser(db: SupabaseClient, waId: string): Promise<string | null> {
  const { data, error } = await db.rpc('whatsapp_existing_user', { p_wa_id: waId });
  if (error) throw new Error(`[whatsapp] existing account lookup failed (${describe(error)})`);
  return typeof data === 'string' ? data : null;
}

/** The account of this number, made if it has none. Throws when it cannot be found nor made. */
export async function ensureWhatsappAccount(db: SupabaseClient, waId: string, profileName: string | null): Promise<WhatsappAccount> {
  const linked = await linkedAccount(db, waId);
  if (linked) return { userId: linked, created: false };

  let userId = await existingUser(db, waId);
  let created = false;
  if (!userId) {
    const { data, error } = await db.auth.admin.createUser({
      email: accountEmail(waId),
      email_confirm: true,
      user_metadata: {
        ...(profileName?.trim() ? { full_name: profileName.trim() } : {}),
        whatsapp_number: waId,
        // Counted apart from the site's sign-ups (src/lib/acquisition.ts).
        // Not 'whatsapp': that is the site's sign-ups from a plan link (/w/).
        signup_source: 'whatsapp_bot',
        signup_medium: 'bot_account',
        ...(waId.startsWith('212') ? { signup_country: 'MA' } : {}),
      },
    });
    if (error) {
      // Made meanwhile by another message of this number: that one is the account.
      const exists = error.code === 'email_exists' || /already/i.test(error.message ?? '');
      userId = exists ? await existingUser(db, waId) : null;
      if (!userId) throw new Error(`[whatsapp] account creation failed (${describe(error)})`);
    } else {
      userId = data.user?.id ?? null;
      if (!userId) throw new Error('[whatsapp] account creation returned no user');
      created = true;
    }
  }

  const link = await db.from(TABLE).upsert({ wa_id: waId, user_id: userId }, { onConflict: 'wa_id', ignoreDuplicates: true });
  if (link.error) throw new Error(`[whatsapp] account link failed (${describe(link.error)})`);
  const winner = await linkedAccount(db, waId);
  if (!winner) throw new Error('[whatsapp] account link not found after it was written');
  return { userId: winner, created: created && winner === userId };
}

/** The account's credits. Throws on a database error or a missing profile. */
export async function accountBalance(db: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await db.from('profiles').select('credits').eq('id', userId).maybeSingle();
  if (error) throw new Error(`[whatsapp] balance lookup failed (${describe(error)})`);
  const credits = (data as { credits?: unknown } | null)?.credits;
  if (typeof credits !== 'number') throw new Error('[whatsapp] balance lookup found no profile');
  return credits;
}
