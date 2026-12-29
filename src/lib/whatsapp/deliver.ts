/**
 * Sending the bot's answers, shared by the webhook and the read again
 * (src/app/api/whatsapp/photo-retry/route.ts): a text, and the plan card.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import type { MenuButton } from '@/lib/whatsapp/copy';
import type { PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import { pictureCheckMs, planCodeFromImageUrl } from '@/lib/whatsapp/plan-image';
import { storePlanPicture } from '@/lib/whatsapp/plan-picture-store';
import { sendButtons, sendList, sendPlanCard, sendText, type PlanCard } from '@/lib/whatsapp/send';
import { PANEL_NOTED_KIND, SEND_FAILED_KIND, recordOutbound } from '@/lib/whatsapp/store';

/** A message carrying the advisor's number (redirect mode). */
export const ADVISOR_LINK_KIND = 'redirect';

/** The one reminder after a bare « ok » that followed the greeting (COPY.ackNudge): counted so it never goes twice. */
export const ACK_NUDGE_KIND = 'ack_nudge';

export type DeliverKind =
  | 'fixed'
  | 'assistant'
  | 'image_hint'
  | 'album_missing'
  | 'unsupported_reply'
  | typeof ADVISOR_LINK_KIND
  | typeof ACK_NUDGE_KIND
  | typeof PANEL_NOTED_KIND
  | PhotoMessageKind
  | 'drawing_proposal'
  // The button under an account's plan that asks for the login link (plan-answer.ts offerLogin).
  | 'login_offer'
  // « Link this number to that account? » with ✅ / ❌ (link-account.ts).
  | 'link_confirm'
  // « 195 or 19,5? » before the plan, « write the right size », and the same to a voice note (comma-question.ts).
  | 'comma_question'
  | 'comma_edit'
  | 'comma_edit_voice'
  // The plan to print, sent as a document (plan-pdf.ts).
  | 'plan_pdf';

export function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
}

/**
 * Sends one text (with reply buttons when given) and logs it. Returns false when the send failed;
 * the failure is then logged as a `send_failed` row, so a prospect left without an answer shows up
 * in the database (the platform logs are kept only for minutes). `listLabel`: the choices go in a
 * list opened by a button with this label when there are more than WhatsApp's three buttons.
 */
export async function deliver(
  db: SupabaseClient,
  config: WhatsAppConfig,
  waId: string,
  body: string,
  kind: DeliverKind,
  buttons?: readonly MenuButton[],
  listLabel?: string,
): Promise<boolean> {
  const wamid = !buttons
    ? await sendText(config, waId, body)
    : listLabel && buttons.length > 3
      ? await sendList(config, waId, body, listLabel, buttons)
      : await sendButtons(config, waId, body, buttons);
  if (wamid === null) {
    try {
      await recordOutbound(db, { waId, wamid: null, direction: 'bot', kind: SEND_FAILED_KIND, body });
    } catch (error) {
      // Recording is a diagnostic: it must not stop the caller from trying its plain-text fallback.
      console.error('[whatsapp] could not record a failed send', describeError(error));
    }
    return false;
  }
  await recordOutbound(db, { waId, wamid, direction: 'bot', kind, body });
  return true;
}

/**
 * The plan picture by link (src/app/(site)/w/[code]/plan.png). YCloud accepts the
 * message first and downloads the link afterwards, so a picture the site cannot
 * draw would leave the prospect with nothing: it is fetched here first. False
 * (not drawn, refused, or too late in the request's 60 s: pictureCheckMs) lets
 * the photo flow send its text answer instead.
 */
export async function deliverPicture(
  db: SupabaseClient,
  config: WhatsAppConfig,
  waId: string,
  link: string,
  kind: PhotoMessageKind,
  startedAt: Date,
  card: PlanCard,
): Promise<boolean> {
  const checkMs = pictureCheckMs(Date.now() - startedAt.getTime());
  if (checkMs === null) {
    console.log('[whatsapp] plan picture skipped: too late, the text answer goes');
    return false;
  }
  let bytes: Uint8Array;
  try {
    const check = await fetch(link, { signal: AbortSignal.timeout(checkMs) });
    const type = check.headers.get('content-type') ?? '';
    bytes = new Uint8Array(await check.arrayBuffer());
    if (!check.ok || !/^image\/(png|jpeg)/.test(type)) {
      console.error(`[whatsapp] plan picture not drawn (${check.status})`);
      return false;
    }
  } catch (error) {
    console.error('[whatsapp] plan picture check failed', describeError(error));
    return false;
  }

  // The bytes just drawn, kept as a file: WhatsApp fetches it at once, where a
  // big list drawn on the fly made it give up (22/11/2026). Not stored: the
  // card keeps the site's link.
  const code = planCodeFromImageUrl(link);
  const stored = code ? await storePlanPicture(db, code, bytes) : null;
  const sent = stored ? { ...card, image: stored } : card;

  // The picture with its button to the link (owner, 21/11/2026: « l'image cliquable »).
  const cardWamid = await sendPlanCard(config, waId, sent);
  if (cardWamid !== null) {
    await recordOutbound(db, { waId, wamid: cardWamid, direction: 'bot', kind, body: card.body });
    return true;
  }
  // Refused ("(#131053) Media upload error" when WhatsApp could not fetch the
  // picture in time, 21/11/2026): the text answer goes. Not the bare picture:
  // YCloud takes it at once, WhatsApp fails it later, and the text never went.
  console.error('[whatsapp] plan card refused, the text answer goes');
  await recordOutbound(db, { waId, wamid: null, direction: 'bot', kind: SEND_FAILED_KIND, body: card.body });
  return false;
}
