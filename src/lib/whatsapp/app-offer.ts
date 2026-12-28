/**
 * The Android app, offered by the bot (owner, 28/12/2026): one message per
 * number, ever, under its second plan or a later one. Someone who came back
 * has projects to find again; at a first plan it would be one thing too many.
 *
 * WhatsApp does not say which phone is there: the text names Android. Quiet
 * while the advisor has the conversation; the next plan offers it then.
 * Never in the way of the plan: a failure is only logged.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { storeAppUrl } from '@/lib/store-app';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import { APP_OFFER_COPY, type Lang, type MenuButton } from '@/lib/whatsapp/copy';
import { deliver, describeError } from '@/lib/whatsapp/deliver';
import { sendLinkButton } from '@/lib/whatsapp/send';
import { ANDROID_APP_CLAIM_KIND, ANDROID_APP_OFFER_KIND, SEND_FAILED_KIND, recordOutbound } from '@/lib/whatsapp/store';

export { ANDROID_APP_OFFER_KIND };

/** From which plan of a number the app is offered. */
const PLANS_BEFORE_OFFER = 2;

async function hasEnoughPlans(db: SupabaseClient, waId: string): Promise<boolean> {
  const { data, error } = await db.from('whatsapp_photo_reads').select('id').eq('wa_id', waId).eq('status', 'ok').limit(PLANS_BEFORE_OFFER);
  if (error) throw new Error(`plans lookup failed (${error.code ?? 'no code'})`);
  return (data ?? []).length >= PLANS_BEFORE_OFFER;
}

async function withAdvisor(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  const { data, error } = await db.from('whatsapp_contacts').select('handoff_until').eq('wa_id', waId).maybeSingle();
  if (error) throw new Error(`contact lookup failed (${error.code ?? 'no code'})`);
  const until = (data as { handoff_until?: string | null } | null)?.handoff_until;
  return !!until && new Date(until).getTime() > now.getTime();
}

export async function offerAndroidApp(input: { db: SupabaseClient; config: WhatsAppConfig; waId: string; lang: Lang; now: Date }): Promise<void> {
  const { db, config, waId, lang, now } = input;
  try {
    if (!(await hasEnoughPlans(db, waId)) || (await withAdvisor(db, waId, now))) return;
    // The wamid is unique: plans finished together, or a later one, offer nothing more.
    const claimed = await recordOutbound(db, {
      waId,
      wamid: `claim:android_app:${waId}`,
      direction: 'bot',
      kind: ANDROID_APP_CLAIM_KIND,
      body: null,
    });
    if (!claimed) return;
    const body = APP_OFFER_COPY.text[lang];
    const wamid = await sendLinkButton(config, waId, body, { text: APP_OFFER_COPY.button[lang], url: storeAppUrl('whatsapp_bot') });
    await recordOutbound(db, { waId, wamid, direction: 'bot', kind: wamid ? ANDROID_APP_OFFER_KIND : SEND_FAILED_KIND, body });
  } catch (error) {
    console.error('[whatsapp] could not offer the Android app', describeError(error));
  }
}

/**
 * What follows an account's plan (plan-answer.ts offerLogin): its buttons
 * (the login link, the plan to print), then, once per number, the app.
 */
export function planOfferFor(db: SupabaseClient, config: WhatsAppConfig, waId: string, lang: Lang) {
  return async (text: string, buttons: readonly MenuButton[]): Promise<boolean> => {
    const sent = await deliver(db, config, waId, text, 'login_offer', buttons);
    await offerAndroidApp({ db, config, waId, lang, now: new Date() });
    return sent;
  };
}
