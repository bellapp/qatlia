/**
 * From a read cut list to the prospect's answer, whatever the list came from
 * (a photo, src/lib/whatsapp/photo.ts, or typed measurements,
 * src/lib/whatsapp/typed-list.ts): check the lines, plan them on the panel,
 * store the read behind a short code, then send the plan card (the text
 * answer when the card cannot go out).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { ACCOUNT_COPY, LOGIN_COPY, PHOTO_COPY, loginOfferButton, pdfButton, type Lang, type MenuButton } from '@/lib/whatsapp/copy';
import {
  completePhotoRead,
  failPhotoRead,
  newPhotoCode,
  plannedPhotoRead,
  type PhotoSummary,
  type PlannedRead,
} from '@/lib/whatsapp/photo-store';
import { accountBalance, type WhatsappAccount } from '@/lib/whatsapp/account';
import { createWhatsappProject } from '@/lib/whatsapp/project';
import { lastBotWamid } from '@/lib/whatsapp/store';
import { sayNoCredits } from '@/lib/whatsapp/no-credits';
import { coverPlanList, pieceKeys } from '@/lib/billing/plan-list';
import { lostCommaFields } from '@/lib/vision/doubts';
import type { ReadPiece, ReadSheet } from '@/lib/vision/read-cut-list';
import {
  BOT_PLAN_MAX_PIECES,
  bigListText,
  listSummary,
  photoLink,
  photoResultCaption,
  photoResultCard,
  photoResultText,
  plausiblePanel,
  summarizeCutList,
  usablePieces,
} from '@/lib/whatsapp/photo-summary';
import { planImageUrl } from '@/lib/whatsapp/plan-image';
import type { PlanCard } from '@/lib/whatsapp/send';

/** `no_credits`: the account's balance is empty (ACCOUNT_COPY.noCredits). */
export type PhotoMessageKind = 'photo_reading' | 'photo_result' | 'photo_already' | 'photo_failed' | 'no_credits';

/**
 * Above this many pieces (quantities expanded) the bot does not take the list:
 * the reader is not trusted that far, and the atelier reads it. Raised from 300
 * to 900 by the owner (21/11/2026); the plan itself stops at BOT_PLAN_MAX_PIECES.
 */
export const MAX_BOT_PIECES = 900;

/**
 * The same sheet as a plan begun this recently: that plan is just above, and
 * nothing is sent again (bxjxhjff, 20/12/2026: his list typed, then said in a
 * voice note; two identical plans 18 s apart). Later, the plan is sent again.
 */
export const SAME_SHEET_QUIET_MS = 3 * 60 * 1000;

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

/** A list's identity for « the same sheet sent again »: its lines, in any order; the names left out. */
function sheetKey(pieces: ReadPiece[]): string {
  return pieces
    .map((p) => `${p.height}x${p.width}x${p.quantity}`)
    .sort()
    .join('|');
}

/** The number's last plan when this list is that same sheet again; null otherwise, or when unknown. */
async function sameSheetAgain(db: SupabaseClient, waId: string, now: Date, pieces: ReadPiece[]): Promise<PlannedRead | null> {
  try {
    const last = await plannedPhotoRead(db, waId, now);
    return last && last.summary && sheetKey(last.pieces) === sheetKey(pieces) ? last : null;
  } catch (error) {
    console.error('[whatsapp] same sheet lookup failed', describe(error));
    return null;
  }
}

/**
 * Whether a plan went out to this number since `since` (a photo_result row: a
 * failed send is stored as send_failed), or a question about its sizes, whose
 * answer or end of wait sends it (comma-question.ts). Unknown counts as no: the
 * plan again rather than nothing.
 */
async function planWentOut(db: SupabaseClient, waId: string, since: Date): Promise<boolean> {
  try {
    if ((await lastBotWamid(db, waId, 'photo_result', since)) !== null) return true;
    return (await lastBotWamid(db, waId, 'comma_question', since)) !== null;
  } catch (error) {
    console.error('[whatsapp] sent plan lookup failed', describe(error));
    return false;
  }
}

/** A plan made and stored, about to be sent: `hold` may keep it until the person answers (comma-question.ts). */
export interface HeldPlan {
  readId: string;
  code: string;
  pieces: ReadPiece[];
}

/** The account's balance, or null when it cannot be read (the line is then left out). */
export async function balanceOrNull(db: SupabaseClient, userId: string): Promise<number | null> {
  try {
    return await accountBalance(db, userId);
  } catch (error) {
    console.error('[whatsapp] balance lookup failed', describe(error));
    return null;
  }
}

/** The lines under an account's plan: its free credits when just made, and the balance. */
export function accountLines(lang: Lang, created: boolean, balance: number | null): string[] {
  return [...(created ? [ACCOUNT_COPY.created[lang]] : []), ...(balance === null ? [] : [ACCOUNT_COPY.balance(lang, balance)])];
}

/**
 * Under an account's plan, never in the way of it: the button that asks for
 * the login link and, with 📄, the plan to print of that read
 * (`pdf:<readId>`), when the bot planned it (spec 2026-12-20-whatsapp-pdf): a
 * list too long for it has none.
 */
export async function offerPlanButtons(
  offer: ((text: string, buttons: readonly MenuButton[]) => Promise<boolean>) | undefined,
  lang: Lang,
  pdf: { readId: string; planned: boolean },
): Promise<void> {
  if (!offer) return;
  const buttons = pdf.planned ? [loginOfferButton(lang), pdfButton(lang, pdf.readId)] : [loginOfferButton(lang)];
  try {
    await offer(LOGIN_COPY.offer[lang], buttons);
  } catch (error) {
    console.error('[whatsapp] could not offer the login link', describe(error));
  }
}

/** The plan's text, caption and card, each with these lines at the end. */
export function withAccountLines(messages: PlanMessages, lines: string[]): PlanMessages {
  if (lines.length === 0) return messages;
  const tail = `\n${lines.join('\n')}`;
  return {
    ...messages,
    text: `${messages.text}${tail}`,
    caption: `${messages.caption}${tail}`,
    card: { ...messages.card, body: `${messages.card.body}${tail}` },
  };
}

/**
 * Takes what this read costs: 1 crédit for a photo (whatsapp_charge_read, once
 * per read), the typed lists of a credit for measures typed here or a
 * drawing's list (cover_plan_list, as on the site). 'insufficient' when the
 * credits ran out since the reservation (photos sent together). Throws when
 * the ledger cannot say.
 */
async function chargeRead(db: SupabaseClient, userId: string, readId: string, pieces: ReadPiece[], typed: boolean): Promise<'charged' | 'insufficient'> {
  if (typed) {
    const cover = await coverPlanList(db, userId, pieceKeys(pieces), false);
    if (!cover) throw new Error('typed list not covered');
    return cover.status === 'insufficient' ? 'insufficient' : 'charged';
  }
  const { data, error } = await db.rpc('whatsapp_charge_read', { p_user_id: userId, p_read_id: readId });
  if (error) throw new Error(`charge failed (${error.code ?? 'no code'})`);
  const row = (data ?? {}) as { success?: unknown; error?: unknown };
  if (row.success === true) return 'charged';
  if (row.error === 'INSUFFICIENT_CREDITS') return 'insufficient';
  throw new Error(`charge refused (${String(row.error)})`);
}

export async function planAndAnswer<Failed>(input: {
  db: SupabaseClient;
  /** The reserved read (reservePhotoRead) this list completes. */
  readId: string;
  read: { pieces: ReadPiece[]; sheet: ReadSheet | null };
  lang: Lang;
  now: Date;
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>;
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
  /** Frees the read and says what the caller does instead; `text` is what to tell the prospect, when anything. */
  fail: (reason: string, text?: string) => Promise<Failed>;
  /** Measurements typed here, not a photo: stored as such (PHOTO_COPY.already). */
  typed?: boolean;
  /** The photo this list was read from (a data URL, upright), kept with the account's project (kept-photo.ts). */
  photo?: string;
  /**
   * Account mode (spec 2026-12-19-whatsapp-comptes): the account the read was
   * reserved for. The plan is charged before it goes out, carries the
   * balance, and becomes a project. Needs `waId`.
   */
  account?: WhatsappAccount;
  waId?: string;
  /**
   * The button that asks for the login link, sent under an account's plan
   * (spec 2026-12-19-whatsapp-connexion): the person taps, never types.
   */
  offerLogin?: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
  /**
   * An account's photo with a size that may have lost its comma: asks before
   * the plan goes out (comma-question.ts). True when it asked, and the plan
   * will be sent with the answer, or without it a little later.
   */
  hold?: (plan: HeldPlan) => Promise<boolean>;
  /**
   * The same photo sent again: whether its plan still waits for that answer,
   * asked again then (comma-question.ts commaRemind). Nothing else is sent.
   */
  remind?: (plan: HeldPlan) => Promise<boolean>;
}): Promise<Failed | 'handled'> {
  const { db, readId, read, lang, now, deliver, deliverImage, fail } = input;
  const account = input.account && input.waId ? input.account : null;
  // After the plan (and its project).
  const offerLogin = (pdf: { readId: string; planned: boolean }): Promise<void> => offerPlanButtons(account ? input.offerLogin : undefined, lang, pdf);

  let result: PlanMessages;
  let saved: { pieces: ReadPiece[]; sheet: ReadSheet; code: string } | null = null;
  let doubtful = false;
  let planned = false;
  try {
    // The reader's numbers are not trusted blindly: no line without a usable
    // size, no panel outside a plausible range, no plan too big for the budget.
    const pieces = usablePieces(read.pieces);
    if (pieces.length === 0) return await fail('no usable line');
    const pieceCount = pieces.reduce((sum, p) => sum + p.quantity, 0);
    // Read, but too long for WhatsApp: say so, never "unreadable" (21/11/2026).
    if (pieceCount > MAX_BOT_PIECES) return await fail('too many pieces', PHOTO_COPY.tooBig(lang, pieceCount));
    const sheet = plausiblePanel(read.sheet);

    // Over BOT_PLAN_MAX_PIECES the plan would not fit in the webhook's time:
    // the list is stored and linked, and the atelier plans it after sign-up.
    planned = pieceCount <= BOT_PLAN_MAX_PIECES;
    const planSummary = planned ? summarizeCutList(pieces, sheet) : listSummary(pieces, sheet);
    if (planned && planSummary.sheetsUsed === 0) return await fail('nothing fits the panel');
    const summary: PhotoSummary = input.typed ? { ...planSummary, typed: true } : planSummary;

    if (account && input.waId) {
      // The same sheet sent again: its plan again, for nothing. The read is
      // marked so it counts as no failure (photo-store.ts).
      const same = await sameSheetAgain(db, input.waId, now, pieces);
      if (same) {
        await failPhotoRead(db, readId, { reason: 'same sheet', ms: 0, details: { sameSheet: same.code } });
        if (input.remind && (await input.remind({ readId: same.id, code: same.code, pieces: same.pieces }))) {
          console.log('[whatsapp] same sheet, its plan waits for an answer about its sizes');
          return 'handled';
        }
        if (now.getTime() - same.createdAt.getTime() < SAME_SHEET_QUIET_MS && (await planWentOut(db, input.waId, same.createdAt))) {
          console.log('[whatsapp] same sheet as the plan just sent: not sent again');
          return 'handled';
        }
        const samePlanned = same.pieces.reduce((sum, p) => sum + p.quantity, 0) <= BOT_PLAN_MAX_PIECES;
        const lines = accountLines(lang, account.created, await balanceOrNull(db, account.userId));
        await sendPlan(withAccountLines(planMessages(lang, same.summary, same.pieces, same.code, samePlanned), lines), deliver, deliverImage);
        await offerLogin({ readId: same.id, planned: samePlanned });
        return 'handled';
      }
      // Only a plan is charged: a list too big for the bot is planned in the atelier.
      if (planned && (await chargeRead(db, account.userId, readId, pieces, input.typed === true)) === 'insufficient') {
        await failPhotoRead(db, readId, { reason: 'no credits', ms: 0, details: { noCredits: true } });
        // Once for the photos of an album that all passed the reservation (no-credits.ts).
        await sayNoCredits(db, input.waId, lang, now, deliver);
        return 'handled';
      }
    }

    const code = newPhotoCode();
    // Typed measures have their commas as the person wrote them.
    doubtful = !!input.hold && account !== null && planned && !input.typed && lostCommaFields(pieces).some((fields) => fields.length > 0);
    await completePhotoRead(db, readId, {
      code,
      pieces,
      sheet,
      summary: doubtful && account?.created ? { ...summary, newAccount: true } : summary,
      now,
    });
    result = planMessages(lang, summary, pieces, code, planned);
    if (account) {
      result = withAccountLines(result, accountLines(lang, account.created, await balanceOrNull(db, account.userId)));
      if (planned) saved = { pieces, sheet: summary.sheet, code };
    }
  } catch (error) {
    console.error('[whatsapp] plan answer threw', describe(error));
    return await fail('plan threw', PHOTO_COPY.ourFault[lang]);
  }

  // The account's history in the app; never in the way of the answer.
  const save = async () => {
    if (!account || !saved) return;
    await createWhatsappProject(db, {
      userId: account.userId,
      readId,
      now,
      ...saved,
      origin: input.typed ? 'typed' : 'photo',
      ...(input.photo && !input.typed ? { photo: input.photo } : {}),
    });
  };
  if (doubtful && saved && input.hold) {
    // The project first: a quick answer corrects it (comma-question.ts).
    await save();
    if (await input.hold({ readId, code: saved.code, pieces: saved.pieces })) return 'handled';
    await sendPlan(result, deliver, deliverImage);
  } else {
    // The read is stored and the number served: a failing send is logged, never undone.
    await sendPlan(result, deliver, deliverImage);
    await save();
  }
  await offerLogin({ readId, planned });
  return 'handled';
}

export interface PlanMessages {
  text: string;
  caption: string;
  card: PlanCard;
  image: string | null;
}

/** The answer for a stored read: the text, and the card with its picture when the list was planned. */
export function planMessages(lang: Lang, summary: PhotoSummary, pieces: ReadPiece[], code: string, planned = true): PlanMessages {
  return {
    text: planned ? photoResultText(lang, summary, pieces, photoLink(code)) : bigListText(lang, summary, photoLink(code)),
    // No picture for a list the bot does not plan (over BOT_PLAN_MAX_PIECES).
    caption: photoResultCaption(lang, summary, photoLink(code)),
    card: photoResultCard(lang, summary, photoLink(code)),
    image: planned ? planImageUrl(code) : null,
  };
}

/**
 * The plan picture first (owner, 21/11/2026); the text answer if it cannot go
 * out. A failing send is logged, never thrown.
 */
export async function sendPlan(
  result: PlanMessages,
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>,
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>,
): Promise<void> {
  try {
    if (deliverImage && result.image && (await deliverImage(result.image, result.caption, 'photo_result', result.card))) return;
  } catch (error) {
    console.error('[whatsapp] could not send the plan picture', describe(error));
  }
  try {
    await deliver(result.text, 'photo_result');
  } catch (error) {
    console.error('[whatsapp] could not send the photo result', describe(error));
  }
}
