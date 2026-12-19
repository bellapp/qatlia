/**
 * The answer to the piece list proposed from a drawing (src/lib/whatsapp/photo.ts,
 * drawing-pieces.ts; owner, 11/12/2026): « ✅ صحيح » makes the plan of those
 * pieces, as a typed read (the number's one free read, no second model call);
 * « ✏️ بدّل » asks for the list corrected, which then takes the typed-list path.
 *
 * Outcomes for the webhook: 'handled' (answered, or another read is running),
 * 'none' (no list waiting, or no read possible: the message is routed as usual).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import { PHOTO_COPY, type Lang, type MenuButton } from '@/lib/whatsapp/copy';
import { sayNoCredits } from '@/lib/whatsapp/no-credits';
import type { DeliverKind } from '@/lib/whatsapp/deliver';
import { failPhotoRead, latestDrawingProposal, latestPhotoRead, reservePhotoRead } from '@/lib/whatsapp/photo-store';
import { planAndAnswer, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import { lastBotKind } from '@/lib/whatsapp/store';
import { typedPanel } from '@/lib/whatsapp/photo';
import type { PlanCard } from '@/lib/whatsapp/send';

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

const YES = new Set([
  'نعم', 'ايه', 'إيه', 'آه', 'اه', 'ايوا', 'إيوا', 'ايوه', 'صحيح', 'واخا', 'مزيان', 'تمام', 'صافي',
  'oui', 'ok', 'okay', "d'accord", 'dacord', "c'est bon", 'cest bon', 'yes',
]);
const CHANGE = new Set(['بدّل', 'بدل', 'بدلها', 'corriger', 'modifier']);

/**
 * The answer a message gives to a drawing's list: « ok » for the ✅ button,
 * « yes » for a message that is only a yes (it counts only right under the
 * list, see handleDrawingAnswer), « edit » for ✏️ or a « change »; null otherwise.
 */
export function drawingReply(text: string | null): 'ok' | 'yes' | 'edit' | null {
  if (!text) return null;
  if (text === 'list_ok') return 'ok';
  if (text === 'list_edit') return 'edit';
  // Only the words: emoji, punctuation and spaces around them say nothing more.
  const words = text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-zà-ÿ؀-ۿ' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (YES.has(words)) return 'yes';
  if (CHANGE.has(words)) return 'edit';
  return null;
}

export async function handleDrawingAnswer(input: {
  db: SupabaseClient;
  config: Pick<WhatsAppConfig, 'photoDailyCap'>;
  waId: string;
  reply: 'ok' | 'yes' | 'edit';
  lang: Lang;
  now: Date;
  deliver: (text: string, kind: DeliverKind) => Promise<boolean>;
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
  /** Account mode (spec 2026-12-19-whatsapp-comptes): a number with plans may still confirm a new list. */
  accounts?: boolean;
  /** The button under an account's plan that asks for the login link (plan-answer.ts). */
  offerLogin?: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
}): Promise<'handled' | 'none'> {
  const { db, config, waId, reply, lang, now, deliver, deliverImage } = input;
  const accounts = input.accounts === true;

  let proposal;
  try {
    // A typed yes answers the list only right under it: after « ✏️ بدّل » or
    // an assistant reply, « واخا » says yes to something else.
    if (reply === 'yes' && (await lastBotKind(db, waId)) !== 'drawing_proposal') return 'none';
    // A number already served has no list to confirm: its plan exists. With an
    // account, a list confirmed twice gets its plan again, uncharged (plan-answer.ts).
    if (!accounts && (await latestPhotoRead(db, waId, now))) return 'none';
    proposal = await latestDrawingProposal(db, waId, now);
  } catch (error) {
    console.error('[whatsapp] drawing answer: lookup failed', describe(error));
    return 'none';
  }
  if (!proposal) return 'none';

  if (reply === 'edit') {
    await deliver(PHOTO_COPY.drawingEdit[lang], 'fixed');
    return 'handled';
  }

  let reservation;
  try {
    reservation = await reservePhotoRead(db, waId, now, config.photoDailyCap, { typed: true, ...(accounts ? { account: { profileName: null } } : {}) });
  } catch (error) {
    console.error('[whatsapp] drawing answer: reservation failed', describe(error));
    return 'none';
  }
  if (reservation.status === 'no_credits') {
    await sayNoCredits(db, waId, lang, now, deliver);
    return 'handled';
  }
  if (reservation.status === 'busy') return 'handled';
  if (reservation.status !== 'reserved') return 'none';
  const readId = reservation.id;

  const fail = async (reason: string): Promise<'handled'> => {
    console.log('[whatsapp] drawing list not planned', reason);
    try {
      await failPhotoRead(db, readId);
    } catch (error) {
      console.error('[whatsapp] could not mark the drawing list failed', describe(error));
    }
    await deliver(PHOTO_COPY.ourFault[lang], 'photo_failed');
    return 'handled';
  };

  // A panel typed or said around the drawing is the plan's panel (typedPanel, photo.ts).
  const sheet = await typedPanel(db, waId, proposal.at);
  return planAndAnswer({
    db,
    readId,
    read: { pieces: proposal.pieces, sheet },
    lang,
    now,
    deliver,
    deliverImage,
    fail,
    typed: true,
    ...(reservation.account ? { account: reservation.account, waId } : {}),
    ...(input.offerLogin ? { offerLogin: input.offerLogin } : {}),
  });
}
