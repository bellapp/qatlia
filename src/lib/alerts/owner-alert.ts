/**
 * Tells the owner on WhatsApp when the site's AI stops working for lack of
 * credit, or is about to.
 *
 * 09/12/2026: the OpenRouter key reached its $10 limit. Voice notes failed
 * from 22:31 the day before, the assistant at 13:45, photo reads at 14:20, and
 * the owner learned it from a customer's screenshot (« il fallait me
 * prévenir »). Two alerts now:
 * - `openrouter_refused`: OpenRouter refused a request for credit (402, or a
 *   403 that speaks of a limit), wherever it came from;
 * - `openrouter_low`: the key's limit is nearly spent. The webhook asks for the
 *   balance at most once an hour (checkOpenRouterBalance).
 *
 * Each alert goes at most once every 6 hours: the owner_alerts table holds the
 * time of the last one, so another server instance holds back too. Without the
 * table, this instance's memory does.
 *
 * The message goes from the bot's number to OWNER_WHATSAPP_NUMBER, as the
 * template OWNER_ALERT_TEMPLATE (default qatlia_alerte, French, one variable):
 * outside the 24 hours after the owner's last message, WhatsApp delivers only
 * an approved template. While it is not approved, a plain text is tried.
 *
 * Never throws: it runs on the failure paths of the reads.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminConfig, isPlaceholder } from '@/lib/billing/config';
import { getWhatsAppConfig } from '@/lib/whatsapp/config';
import { sendTemplate, sendText } from '@/lib/whatsapp/send';

export type OwnerAlertKind = 'openrouter_refused' | 'openrouter_low';

export const ALERT_EVERY_MS = 6 * 3_600_000;
export const BALANCE_CHECK_EVERY_MS = 3_600_000;
/** Under this many dollars left on the key, or under this share of its limit, the owner is told. */
export const LOW_BALANCE_USD = 2;
export const LOW_BALANCE_SHARE = 0.2;
export const DEFAULT_ALERT_TEMPLATE = 'qatlia_alerte';
const ALERT_LANGUAGE = 'fr';
const KEY_URL = 'https://openrouter.ai/api/v1/key';
const KEY_TIMEOUT_MS = 5000;
const BALANCE_CHECK = 'openrouter_balance_check';

type Env = Record<string, string | undefined>;

export interface AlertDeps {
  env?: Env;
  fetchImpl?: typeof fetch;
  /** The service-role client; absent, one is made from the environment. Null: no table. */
  db?: SupabaseClient | null;
  /** Milliseconds now. */
  now?: number;
}

/** When each kind last went from this instance: the guard when the table cannot be reached. */
const lastHere = new Map<string, number>();

/** Tests: forget what this instance sent. */
export function resetOwnerAlertMemory(): void {
  lastHere.clear();
}

/**
 * OpenRouter refused for lack of credit: 402 (payment required), or 403 when
 * the body speaks of a limit or of credit (« Key limit exceeded »). A 403 for
 * moderation is not one.
 */
export function isCreditRefusal(status: number, body: string): boolean {
  if (status === 402) return true;
  return status === 403 && /limit|credit|budget/i.test(body);
}

/** The owner's number in E.164, or null when absent or not a phone number. */
function ownerNumber(env: Env): string | null {
  const value = env.OWNER_WHATSAPP_NUMBER;
  if (isPlaceholder(value)) return null;
  const digits = (value as string).replace(/[\s().-]/g, '').replace(/^\+/, '');
  return /^[0-9]{8,15}$/.test(digits) ? `+${digits}` : null;
}

function defaultDb(env: Env): SupabaseClient | null {
  const admin = getSupabaseAdminConfig(env);
  return admin ? createClient(admin.url, admin.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

/**
 * True when `kind` did not go in the last `everyMs`, and marks it as gone now.
 * Without the table, this instance's memory decides.
 */
async function claim(db: SupabaseClient | null, kind: string, everyMs: number, now: number): Promise<boolean> {
  const before = lastHere.get(kind);
  if (before !== undefined && now - before < everyMs) return false;
  const nowIso = new Date(now).toISOString();
  if (db) {
    try {
      const cutoff = new Date(now - everyMs).toISOString();
      const updated = await db.from('owner_alerts').update({ last_at: nowIso }).eq('kind', kind).lt('last_at', cutoff).select('kind');
      if (updated.error) throw updated.error;
      if (!updated.data?.length) {
        const inserted = await db.from('owner_alerts').insert({ kind, last_at: nowIso }).select('kind');
        // Another instance sent it lately (when, the table knows: it decides next time too).
        if (inserted.error?.code === '23505') return false;
        if (inserted.error) throw inserted.error;
      }
    } catch (error) {
      const message = error && typeof error === 'object' && 'message' in error ? String((error as { message: unknown }).message) : 'unknown';
      console.error('[alert] owner_alerts unavailable, this instance decides', message.slice(0, 120));
    }
  }
  lastHere.set(kind, now);
  return true;
}

/**
 * Sends `text` to the owner, unless the same kind went in the last 6 hours.
 * True when it went out. A template variable takes no new line and no tab.
 */
export async function alertOwner(kind: OwnerAlertKind, text: string, deps: AlertDeps = {}): Promise<boolean> {
  try {
    const env = deps.env ?? process.env;
    const to = ownerNumber(env);
    const config = getWhatsAppConfig(env);
    if (!to || !config) return false;
    const now = deps.now ?? Date.now();
    const db = deps.db === undefined ? defaultDb(env) : deps.db;
    if (!(await claim(db, kind, ALERT_EVERY_MS, now))) return false;

    const fetchImpl = deps.fetchImpl ?? fetch;
    const param = text.replace(/\s+/g, ' ').trim();
    const name = isPlaceholder(env.OWNER_ALERT_TEMPLATE) ? DEFAULT_ALERT_TEMPLATE : (env.OWNER_ALERT_TEMPLATE as string).trim();
    if (await sendTemplate(config, to, { name, language: ALERT_LANGUAGE, params: [param] }, fetchImpl)) return true;
    // Not approved yet: a text reaches the owner within 24 hours of their last message to the bot.
    if (await sendText(config, to, `⚠️ Alerte QatliA : ${param}`, fetchImpl)) return true;
    console.error('[alert] the owner alert could not be sent', kind);
    return false;
  } catch (error) {
    console.error('[alert] owner alert failed', error instanceof Error ? error.name : 'unknown');
    return false;
  }
}

/** OpenRouter refused a request for credit: `what` is the feature that stopped (« lecture des photos »). */
export async function reportCreditRefusal(what: string, deps: AlertDeps = {}): Promise<void> {
  await alertOwner(
    'openrouter_refused',
    `OpenRouter refuse les demandes du site (${what}) : la clé est épuisée ou le compte n'a plus de crédit. ` +
      `Les photos, les vocaux et l'assistant WhatsApp ne marchent plus. ` +
      `Relevez la limite de la clé ou rechargez le compte sur openrouter.ai`,
    deps,
  );
}

/**
 * At most once an hour: asks OpenRouter what is left on the key, and tells the
 * owner when it is under LOW_BALANCE_USD or LOW_BALANCE_SHARE of the limit. A
 * key without a limit is not checked (the account's credit needs a management
 * key; a refusal is still reported). Never throws.
 */
export async function checkOpenRouterBalance(deps: AlertDeps = {}): Promise<void> {
  try {
    const env = deps.env ?? process.env;
    const key = env.OPENROUTER_API_KEY;
    if (isPlaceholder(key) || !ownerNumber(env)) return;
    const now = deps.now ?? Date.now();
    const db = deps.db === undefined ? defaultDb(env) : deps.db;
    if (!(await claim(db, BALANCE_CHECK, BALANCE_CHECK_EVERY_MS, now))) return;

    const fetchImpl = deps.fetchImpl ?? fetch;
    const res = await fetchImpl(KEY_URL, {
      headers: { Authorization: `Bearer ${(key as string).trim()}` },
      signal: AbortSignal.timeout(KEY_TIMEOUT_MS),
    });
    if (!res.ok) {
      if (isCreditRefusal(res.status, await res.text().catch(() => ''))) await reportCreditRefusal('solde de la clé', { ...deps, db });
      return;
    }
    const json = (await res.json()) as { data?: { limit?: unknown; limit_remaining?: unknown } };
    const limit = json?.data?.limit;
    const remaining = json?.data?.limit_remaining;
    if (typeof limit !== 'number' || typeof remaining !== 'number' || limit <= 0) return;
    if (remaining >= LOW_BALANCE_USD && remaining >= limit * LOW_BALANCE_SHARE) return;
    await alertOwner(
      'openrouter_low',
      `il reste ${Math.max(0, remaining).toFixed(2)} $ sur ${limit.toFixed(2)} $ sur la clé OpenRouter du site. ` +
        `Relevez la limite sur openrouter.ai avant que la lecture des photos, les vocaux et l'assistant WhatsApp s'arrêtent`,
      { ...deps, db, now },
    );
  } catch (error) {
    console.error('[alert] OpenRouter balance check failed', error instanceof Error ? error.name : 'unknown');
  }
}
