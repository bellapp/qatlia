/**
 * The login link the bot sends (spec 2026-12-19-whatsapp-connexion §1): the
 * WhatsApp number proves who the person is, so the account linked to it gets
 * a one-time Supabase magic-link token (`auth.admin.generateLink`, no email
 * sent), carried by a WhatsApp button to /auth/whatsapp, where a tap logs in.
 *
 * The token is never logged nor stored: the message is kept with its text
 * only. LOGIN_LINKS_PER_HOUR per number; a number without an account gets
 * one first (20 رصيد, account.ts).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import { LOGIN_BUTTON_ID, LOGIN_COPY, type Lang } from '@/lib/whatsapp/copy';
import { accountEmail, ensureWhatsappAccount, linkedAccountRow } from '@/lib/whatsapp/account';
import { deliver } from '@/lib/whatsapp/deliver';
import { sendLinkButton } from '@/lib/whatsapp/send';
import { SEND_FAILED_KIND, countBotMessages, recordOutbound } from '@/lib/whatsapp/store';

export const LOGIN_LINK_KIND = 'login_link';
export const LOGIN_LINKS_PER_HOUR = 3;
/** A second ask this soon gets « just above », no new token. */
export const LOGIN_DOUBLE_TAP_MS = 30 * 1000;

const SITE = 'https://qatlia.ma';
const HOUR_MS = 60 * 60 * 1000;

/**
 * What a message says once lowercased, without punctuation nor emoji (emoji
 * are surrogate pairs, or symbols of the U+2000-U+2BFF blocks).
 */
const normalized = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[\uD800-\uDFFF -⯿️!?.,;:'"()*~_\-،؟]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The short asks; longer ones go through the assistant (its `login` answer). */
const LOGIN_WORDS: ReadonlySet<string> = new Set([LOGIN_BUTTON_ID, 'دخول', 'الدخول', 'حسابي', 'connexion', 'se connecter']);

/** A tap on a « 🔑 » button (its id comes back as the text), or one of the short words alone. */
export function isLoginRequest(text: string | null): boolean {
  if (!text) return false;
  return LOGIN_WORDS.has(normalized(text));
}

export function loginUrl(tokenHash: string, lang: Lang): string {
  return `${SITE}/auth/whatsapp?t=${encodeURIComponent(tokenHash)}&l=${lang}`;
}

const describe = (error: unknown) => (error instanceof Error ? error.name : 'unknown error');

/**
 * The token of a one-time link to the account of this number; throws when it
 * cannot be made. Only for the account the bot made for this very number (its
 * technical email): an account found through a plan link (/w/<code>, 032
 * whatsapp_existing_user) may be a stranger's who opened a forwarded link.
 * That one signs in on the site until the confirmed linking of PR B.
 */
async function loginToken(db: SupabaseClient, waId: string, profileName: string | null): Promise<string | 'site_account'> {
  const { userId } = await ensureWhatsappAccount(db, waId, profileName);
  const found = await db.auth.admin.getUserById(userId);
  const email = found.data?.user?.email;
  if (found.error || !email) throw new Error('account without an email');
  // A site account the number joined with « ربط CODE » + ✅ (migration 033) opens too.
  if (email.toLowerCase() !== accountEmail(waId) && (await linkedAccountRow(db, waId))?.confirmed !== true) return 'site_account';
  const link = await db.auth.admin.generateLink({ type: 'magiclink', email });
  const token = link.data?.properties?.hashed_token;
  if (link.error || !token) throw new Error('no login token');
  return token;
}

export async function sendLoginLink(input: {
  db: SupabaseClient;
  config: WhatsAppConfig;
  waId: string;
  profileName: string | null;
  lang: Lang;
  now: Date;
}): Promise<'sent' | 'limited' | 'site_account' | 'failed'> {
  const { db, config, waId, lang, now } = input;
  const say = async (text: string): Promise<void> => {
    try {
      await deliver(db, config, waId, text, 'fixed');
    } catch (error) {
      console.error('[whatsapp] login link: could not send a text', describe(error));
    }
  };

  // Each new link voids the one before (one token per user): a double tap keeps
  // the link just sent; past the hourly cap, never « look above ».
  try {
    if ((await countBotMessages(db, waId, LOGIN_LINK_KIND, new Date(now.getTime() - LOGIN_DOUBLE_TAP_MS))) > 0) {
      await say(LOGIN_COPY.justSent[lang]);
      return 'limited';
    }
    if ((await countBotMessages(db, waId, LOGIN_LINK_KIND, new Date(now.getTime() - HOUR_MS))) >= LOGIN_LINKS_PER_HOUR) {
      await say(LOGIN_COPY.tooMany[lang]);
      return 'limited';
    }
  } catch (error) {
    // Unknown: a link rather than nothing.
    console.error('[whatsapp] login link: count failed', describe(error));
  }

  let token: string;
  try {
    const made = await loginToken(db, waId, input.profileName);
    if (made === 'site_account') {
      await say(LOGIN_COPY.siteAccount[lang]);
      return 'site_account';
    }
    token = made;
  } catch (error) {
    console.error('[whatsapp] login link could not be made', describe(error));
    await say(LOGIN_COPY.failed[lang]);
    return 'failed';
  }

  const body = LOGIN_COPY.link[lang];
  try {
    const wamid = await sendLinkButton(config, waId, body, { text: LOGIN_COPY.linkButton[lang], url: loginUrl(token, lang) });
    // The text only: the address holds the token.
    await recordOutbound(db, { waId, wamid, direction: 'bot', kind: wamid ? LOGIN_LINK_KIND : SEND_FAILED_KIND, body });
    return wamid ? 'sent' : 'failed';
  } catch (error) {
    console.error('[whatsapp] login link could not be sent', describe(error));
    return 'failed';
  }
}
