/**
 * One more sheet for someone in a hurry.
 *
 * عصام أمير, 17/12/2026 15:04: his second sheet a minute after his plan, his
 * client with him (« معايا واحد كليان ضروري خاصني نوريه débitage »), sent to the
 * atelier three times. Owner, the same day: « pour ces cas tu fais
 * l'exception ». A number whose read is used gets one more, once for good, when
 * the person says it is urgent or that the client is there (saysUrgent), in the
 * URGENT_WINDOW_MS before the sheet or after a photo just refused.
 *
 * It is a plan of its own, never added to the first one: his first sheet was
 * beige, the second another colour. It takes the place of the number's read (a
 * new code, 24 hours of its own), so a panel typed after it, or its rest
 * (follow-up.ts), apply to it. The first plan's link stops working.
 *
 * A failed read does not use the exception up: MAX_URGENT_TRIES sheets are
 * read at most, one is planned. Nothing here runs when the reading is turned
 * off (photoDailyCap 0): the callers check it.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReadPiece, ReadSheet } from '@/lib/vision/read-cut-list';
import { PHOTO_COPY, type Lang } from '@/lib/whatsapp/copy';
import { applyFollowUp, withNote, type FollowUpOutcome } from '@/lib/whatsapp/follow-up';
import { newPhotoCode, plannedPhotoRead, replacePhotoRead, servedRead, type PhotoSummary, type ServedRead } from '@/lib/whatsapp/photo-store';
import { BOT_PLAN_MAX_PIECES, listSummary, plausiblePanel, summarizeCutList, usablePieces } from '@/lib/whatsapp/photo-summary';
import { MAX_BOT_PIECES, planMessages, sendPlan, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import type { PlanCard } from '@/lib/whatsapp/send';
import { countBotMessages, lastBotWamid, panelTextsSince, recordOutbound } from '@/lib/whatsapp/store';

/** How long « it is urgent » counts for the sheet sent after it, and a refused photo for « it is urgent ». */
export const URGENT_WINDOW_MS = 2 * 60 * 60 * 1000;
/** How many sheets are read for the one that is planned: each is a call to the model. */
export const MAX_URGENT_TRIES = 2;

/** Rows of whatsapp_messages, never sent: a try taken, the exception used, a photo refused. */
const TRY_KIND = 'photo_urgent_claim';
const DONE_KIND = 'photo_urgent_done';
const REFUSED_KIND = 'photo_refused';
const REFUSED_PREFIX = 'claim:photo_refused:';
const EVER = new Date(0);

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

/** « ماشي مزروب », « pas urgent »; « واش ضروري نتسجل؟ », « ضروري ندير حساب؟ » ask whether something is required. */
const NOT_URGENT: readonly RegExp[] = [
  /(?:ماشي|مش|مو|غير)\s+(?:مزروب|زربان|ضروري|مستعجل|عاجل)\S*/g,
  /(?:واش|هل)\s+(?:من\s+ال)?ضروري/g,
  /ضروري\s+(?:باش\s+)?(?:ندير|ندي|نتسجل|نسجل|الحساب|حساب|التسجيل|يكون|تكون|نكون)\S*/g,
  /\bpas\s+(?:très\s+|tres\s+|si\s+|trop\s+)?(?:urgent|press[ée])/g,
];
const URGENT: readonly RegExp[] = [
  /مزروب|زربان|مستعجل|عاجل|ضروري|بالزربة|بزربة/,
  // The client is there, or waits. « عندي كليان » alone is any job.
  /(?:معايا|معاي|معي|قدامي|حدايا)[^.\n]{0,20}(?:كليان|زبون)/,
  /(?:كليان|زبون)[^.\n]{0,20}(?:معايا|معاي|معي|قدامي|حدايا|واقف|كالس|جالس|كيتسن|كيستن|ينتظر)/,
  /\burgen(?:t|ce)/,
  // « Je suis pressé », never « aggloméré pressé ».
  /\b(?:suis|on est|sommes)\s+(?:très\s+|tres\s+|vraiment\s+)?press[ée]/,
  /\bclient[^.\n]{0,20}(?:devant moi|avec moi|à côté|a cote|en face|attend)/,
  /\b(?:mazroub|mezroub|mzroub|zerban|zarban|mosta3jil|3ajil|darouri|daruri|drori)/,
];

/** Whether the person says they are in a hurry, or that their client is there. */
export function saysUrgent(text: string): boolean {
  const said = NOT_URGENT.reduce((rest, pattern) => rest.replace(pattern, ' '), text.toLowerCase().replace(/[ً-ْـ]/g, ''));
  return URGENT.some((pattern) => pattern.test(said));
}

/**
 * The number's read when it may be replaced by an urgent sheet: the person
 * said so lately (or in `message`) and the exception is not used. Null
 * otherwise, and when a lookup fails: the sheet is then answered as before.
 */
export async function urgentRead(db: SupabaseClient, waId: string, now: Date, message = ''): Promise<ServedRead | null> {
  try {
    if (!saysUrgent(message)) {
      const texts = await panelTextsSince(db, waId, new Date(now.getTime() - URGENT_WINDOW_MS));
      if (!texts.some((item) => !item.noted && saysUrgent(item.text))) return null;
    }
    if ((await countBotMessages(db, waId, DONE_KIND, EVER)) > 0) return null;
    if ((await countBotMessages(db, waId, TRY_KIND, EVER)) >= MAX_URGENT_TRIES) return null;
    return await servedRead(db, waId);
  } catch (error) {
    console.error('[whatsapp] urgent sheet lookup failed', describe(error));
    return null;
  }
}

/** Takes one try of the exception: its number, from 1, or 0 when none is left or the claim fails. */
export async function claimUrgent(db: SupabaseClient, waId: string): Promise<number> {
  try {
    for (let slot = 1; slot <= MAX_URGENT_TRIES; slot += 1) {
      const wamid = `claim:photo_urgent:${waId}:${slot}`;
      if (await recordOutbound(db, { waId, wamid, direction: 'bot', kind: TRY_KIND, body: null })) return slot;
    }
  } catch (error) {
    console.error('[whatsapp] urgent sheet claim failed', describe(error));
  }
  return 0;
}

/**
 * Remembers a photo sent to the atelier: « it is urgent » said after it reads
 * it, and the person never sends it again. Never throws.
 */
export async function markRefusedPhoto(db: SupabaseClient, waId: string, mediaId: string): Promise<void> {
  try {
    await recordOutbound(db, { waId, wamid: `${REFUSED_PREFIX}${mediaId}`, direction: 'bot', kind: REFUSED_KIND, body: null });
  } catch (error) {
    console.error('[whatsapp] could not mark a refused photo', describe(error));
  }
}

/** The media id of the last photo refused in URGENT_WINDOW_MS; null when none, or when the lookup fails. */
export async function refusedPhoto(db: SupabaseClient, waId: string, now: Date): Promise<string | null> {
  try {
    const wamid = await lastBotWamid(db, waId, REFUSED_KIND, new Date(now.getTime() - URGENT_WINDOW_MS));
    return wamid?.startsWith(REFUSED_PREFIX) ? wamid.slice(REFUSED_PREFIX.length) : null;
  } catch (error) {
    console.error('[whatsapp] refused photo lookup failed', describe(error));
    return null;
  }
}

/**
 * Plans an urgent sheet just read in the place of the number's read, and sends
 * it. Two sheets read at once: the first stored is the plan, the other is
 * merged into it, as any list sent soon after a plan. Throws only on an
 * unexpected database error.
 */
export async function applyUrgent(input: {
  db: SupabaseClient;
  waId: string;
  now: Date;
  lang: Lang;
  read: ServedRead;
  pieces: ReadPiece[];
  /** The panel the sheet states, or the one typed around it. */
  sheet: ReadSheet | null;
  /** Measurements typed here, not a photo. */
  typed?: boolean;
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>;
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
}): Promise<FollowUpOutcome> {
  const { db, waId, now, lang, deliver, deliverImage } = input;
  const pieces = usablePieces(input.pieces);
  if (pieces.length === 0) return { status: 'unusable' };
  const pieceCount = pieces.reduce((sum, piece) => sum + piece.quantity, 0);
  if (pieceCount > MAX_BOT_PIECES) return { status: 'too_big', pieceCount };
  const sheet = plausiblePanel(input.sheet);
  const planned = pieceCount <= BOT_PLAN_MAX_PIECES;
  const planSummary = planned ? summarizeCutList(pieces, sheet) : listSummary(pieces, sheet);
  if (planned && planSummary.sheetsUsed === 0) return { status: 'unusable' };

  const first = await recordOutbound(db, {
    waId,
    wamid: `claim:photo_urgent_done:${waId}`,
    direction: 'bot',
    kind: DONE_KIND,
    body: null,
  });
  if (!first) {
    const current = await plannedPhotoRead(db, waId, now);
    if (!current) return { status: 'conflict' };
    return applyFollowUp({ db, waId, now, lang, read: current, pieces, sheet, deliver, deliverImage });
  }

  const summary: PhotoSummary = input.typed ? { ...planSummary, typed: true } : planSummary;
  const code = newPhotoCode();
  if (!(await replacePhotoRead(db, input.read.id, { previousCode: input.read.code, code, sheet, summary, pieces, now }))) {
    return { status: 'conflict' };
  }
  console.log('[whatsapp] urgent sheet planned');
  await sendPlan(withNote(planMessages(lang, summary, pieces, code, planned), PHOTO_COPY.urgent[lang]), deliver, deliverImage);
  return { status: 'handled', mode: 'replaced' };
}
