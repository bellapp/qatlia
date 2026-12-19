/**
 * Measurements a prospect types instead of photographing the sheet
 * (22/11/2026: « 180x160/140x120/260x60 »; a carpenter giving his doors one
 * message at a time was told six times to write them on paper). The model
 * reads them like a sheet (readTypedCutList), then the answer is the photo's
 * (src/lib/whatsapp/plan-answer.ts), and the list is the number's one free read.
 *
 * Outcomes for the webhook:
 * - 'handled': the plan card (or its text) went out;
 * - 'silent': another read of this number is running;
 * - 'fallback': nothing read, or the number cannot have a read now: the
 *   assistant answers the message as before.
 *
 * Typed soon after the number's plan, the measures are merged into it instead
 * (src/lib/whatsapp/follow-up.ts): 'handled' with the plan made again. Typed
 * by someone in a hurry, later than that, they get a plan of their own, once
 * (src/lib/whatsapp/urgent.ts).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import type { Lang, MenuButton } from '@/lib/whatsapp/copy';
import { sayNoCredits } from '@/lib/whatsapp/no-credits';
import { failPhotoRead, latestPhotoRead, plannedPhotoRead, reservePhotoRead, type PlannedRead, type ServedRead } from '@/lib/whatsapp/photo-store';
import { applyFollowUp, claimFollowUp, followUpRead } from '@/lib/whatsapp/follow-up';
import { applyUrgent, claimUrgent, urgentRead } from '@/lib/whatsapp/urgent';
import { readTypedCutList } from '@/lib/vision/read-cut-list';
import { usablePieces } from '@/lib/whatsapp/photo-summary';
import { planAndAnswer, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import { joinDashPairs } from '@/lib/whatsapp/router';
import type { PlanCard } from '@/lib/whatsapp/send';

export type TypedListOutcome = 'handled' | 'silent' | 'fallback';

/** Inside the webhook's 60 s: the wait for a following message, this read, then the plan picture. */
export const TYPED_READ_TIMEOUT_MS = 20_000;

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

export async function handleTypedList(input: {
  db: SupabaseClient;
  config: Pick<WhatsAppConfig, 'photoDailyCap'>;
  waId: string;
  /** The typed measurements: this message, after the ones sent just before it. */
  text: string;
  lang: Lang;
  now: Date;
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>;
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
  /** Less than TYPED_READ_TIMEOUT_MS when the route has less time left (a voice note already heard). */
  readTimeoutMs?: number;
  /** Account mode (spec 2026-12-19-whatsapp-comptes): every list is planned on the account's credits, none merged. */
  accounts?: boolean;
  /** The button under an account's plan that asks for the login link (plan-answer.ts). */
  offerLogin?: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
}): Promise<TypedListOutcome> {
  const { db, config, waId, text, lang, now, deliver, deliverImage } = input;
  const accounts = input.accounts === true;
  if (config.photoDailyCap <= 0) return 'fallback';

  // A number already served: the assistant points to the atelier, and the
  // model is not paid for a list the bot would not plan. Unless its plan is
  // minutes old: measures typed then are its rest, or a correction (Brahim,
  // 15/12/2026: « 90×50:1p 70×49:3p … » 26 minutes after his plan, sent to the
  // atelier twice), merged into the plan (src/lib/whatsapp/follow-up.ts).
  let open: PlannedRead | null = null;
  let urgent: ServedRead | null = null;
  try {
    if (!accounts && (await latestPhotoRead(db, waId, now))) {
      open = await followUpRead(db, waId, now);
      if (!open) urgent = await urgentRead(db, waId, now, text);
      if (!open && !urgent) return 'fallback';
    }
  } catch (error) {
    console.error('[whatsapp] typed list: latest read lookup failed', describe(error));
    return 'fallback';
  }

  // Read before reserving: a panel size or a question with numbers in it
  // must not use up the number's read, nor count as a failed one.
  let read;
  try {
    read = await readTypedCutList(joinDashPairs(text), { timeoutMs: Math.min(input.readTimeoutMs ?? TYPED_READ_TIMEOUT_MS, TYPED_READ_TIMEOUT_MS) });
  } catch (error) {
    console.error('[whatsapp] typed list read threw', describe(error));
    return 'fallback';
  }
  if (read.status !== 'ok' || usablePieces(read.pieces).length === 0) {
    console.log('[whatsapp] typed list: nothing to plan', read.status);
    return 'fallback';
  }

  // In a hurry, the client waiting: these measures on a plan of their own.
  if (urgent) {
    if ((await claimUrgent(db, waId)) === 0) return 'fallback';
    try {
      const outcome = await applyUrgent({
        db, waId, now, lang, read: urgent, pieces: read.pieces, sheet: read.sheet, typed: true, deliver, deliverImage,
      });
      if (outcome.status === 'handled') return 'handled';
      console.log('[whatsapp] urgent typed list not planned', outcome.status);
    } catch (error) {
      console.error('[whatsapp] urgent typed list failed', describe(error));
    }
    return 'fallback';
  }

  // The plan's slot is taken only now: a question with numbers in it uses none.
  if (open) {
    try {
      // `text` may hold the person's messages just before this one (the route
      // joins them). A plan another list changed while these were read may
      // hold them already (the rest typed in two messages a few seconds
      // apart): merged again, they would be counted twice. Left as it is; the
      // assistant answers.
      const current = await plannedPhotoRead(db, waId, now);
      if (!current || current.code !== open.code) {
        console.log('[whatsapp] typed list after the plan not merged', 'the plan changed meanwhile');
        return 'fallback';
      }
      if ((await claimFollowUp(db, waId, open.id)) === 0) return 'fallback';
      const outcome = await applyFollowUp({
        db,
        waId,
        now,
        lang,
        read: open,
        pieces: read.pieces,
        sheet: read.sheet,
        deliver,
        deliverImage,
        attempts: 1,
      });
      if (outcome.status === 'handled') return 'handled';
      console.log('[whatsapp] typed list after the plan not merged', outcome.status);
    } catch (error) {
      console.error('[whatsapp] typed list after the plan failed', describe(error));
    }
    return 'fallback';
  }

  let reservation;
  try {
    reservation = await reservePhotoRead(db, waId, now, config.photoDailyCap, { typed: true, ...(accounts ? { account: { profileName: null } } : {}) });
  } catch (error) {
    console.error('[whatsapp] typed list reservation failed', describe(error));
    return 'fallback';
  }
  if (reservation.status === 'no_credits') {
    await sayNoCredits(db, waId, lang, now, deliver);
    return 'handled';
  }
  if (reservation.status === 'busy') return 'silent';
  if (reservation.status !== 'reserved') return 'fallback';
  const readId = reservation.id;

  // Nothing was announced: a list that cannot be planned frees the read and the assistant answers.
  const fail = async (reason: string): Promise<TypedListOutcome> => {
    console.log('[whatsapp] typed list not planned', reason);
    try {
      await failPhotoRead(db, readId);
    } catch (error) {
      console.error('[whatsapp] could not mark the typed list failed', describe(error));
    }
    return 'fallback';
  };

  const account = reservation.account;
  return planAndAnswer({
    db,
    readId,
    read,
    lang,
    now,
    deliver,
    deliverImage,
    fail,
    typed: true,
    ...(account ? { account, waId } : {}),
    ...(input.offerLogin ? { offerLogin: input.offerLogin } : {}),
  });
}
