/**
 * What comes soon after the plan, for the same job.
 *
 * Relecture du 15-16/12/2026: 5 of the 11 photos refused as « a second sheet »
 * were the sheet just planned. ,🤷 sent his again twice, a line completed, then
 * a note in the margin. Brahim typed the rest of his list 26 minutes after his
 * plan (« هادي التتمة ديال الشيت لي بقى »), then photographed the whole list
 * recopied on one sheet. marwa_mira sent two photos 9 s apart, the second the
 * rest of the first. All were sent to the atelier.
 *
 * Owner's go (17/12/2026), an exception to « one read per number »: within
 * FOLLOW_UP_WINDOW_MS of the plan, and MAX_FOLLOW_UPS times at most, a new
 * photo or new typed measurements are read and merged into the same read
 * (same row, a new code, its 24 hours kept). It is still the preview of one
 * job: later, or past the count, a list goes to the atelier as before.
 *
 * The new list replaces the plan when it is the same list again (corrected,
 * photographed better, recopied with its rest); it is added when it is other
 * pieces (mergePieces).
 *
 * Nothing here runs when the reading is turned off (photoDailyCap 0): the
 * callers check it. These reads are not counted in the daily cap: two per
 * number at most.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReadPiece, ReadSheet } from '@/lib/vision/read-cut-list';
import { PHOTO_COPY, type Lang } from '@/lib/whatsapp/copy';
import { newPhotoCode, plannedPhotoRead, replanPhotoRead, type PhotoSummary, type PlannedRead } from '@/lib/whatsapp/photo-store';
import { BOT_PLAN_MAX_PIECES, listSummary, plausiblePanel, summarizeCutList, usablePieces } from '@/lib/whatsapp/photo-summary';
import { MAX_BOT_PIECES, planMessages, sendPlan, type PhotoMessageKind, type PlanMessages } from '@/lib/whatsapp/plan-answer';
import type { PlanCard } from '@/lib/whatsapp/send';
import { countBotMessages, recordOutbound } from '@/lib/whatsapp/store';

/** How long after its plan a read still takes a correction or its rest. */
export const FOLLOW_UP_WINDOW_MS = 2 * 60 * 60 * 1000;
/** How many lists a read takes after its plan: each one is a call to the model. */
export const MAX_FOLLOW_UPS = 2;
/** The slot a merged list takes (claimFollowUp): a row of whatsapp_messages, never sent. */
export const FOLLOW_UP_CLAIM_KIND = 'photo_followup_claim';
/** The database's clock and this server's may differ by a little. */
const CLOCK_SKEW_MS = 5_000;
/** A merge whose read changed under it is made again this many times (two photos read at once). */
const MERGE_ATTEMPTS = 3;

export type MergeMode = 'replaced' | 'added';

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

/** A piece by its two sizes, whichever way it was read. */
const sizeKey = (piece: ReadPiece) => `${Math.min(piece.height, piece.width)}x${Math.max(piece.height, piece.width)}`;

/**
 * The plan's pieces once `read` came. The same list again, when `read` holds
 * at least two thirds of the sizes already planned: it replaces the plan
 * (quantities and lines corrected, the rest recopied after it). Anything else
 * is the rest of the list, added after it. Replacing cannot be undone, so what
 * counts is how much of the plan the new list holds, never how much of the new
 * list the plan holds: a rest often repeats sizes of the sheet (the sides of
 * the next cabinet), and one more door never replaces a short plan.
 */
export function mergePieces(existing: ReadPiece[], read: ReadPiece[]): { pieces: ReadPiece[]; mode: MergeMode } {
  const planned = new Set(existing.map(sizeKey));
  const sent = new Set(read.map(sizeKey));
  const held = Array.from(planned).filter((size) => sent.has(size)).length;
  const sameList = held * 3 >= planned.size * 2;
  return sameList ? { pieces: read, mode: 'replaced' } : { pieces: [...existing, ...read], mode: 'added' };
}

/**
 * The number's plan while a new list can still be merged into it: its link is
 * valid, it was made less than FOLLOW_UP_WINDOW_MS ago and a slot is left.
 * Null otherwise, and when a lookup fails: the list is then answered as before.
 */
export async function followUpRead(db: SupabaseClient, waId: string, now: Date): Promise<PlannedRead | null> {
  try {
    const read = await plannedPhotoRead(db, waId, now);
    if (!read || now.getTime() - read.createdAt.getTime() > FOLLOW_UP_WINDOW_MS) return null;
    const since = new Date(read.createdAt.getTime() - CLOCK_SKEW_MS);
    if ((await countBotMessages(db, waId, FOLLOW_UP_CLAIM_KIND, since)) >= MAX_FOLLOW_UPS) return null;
    return read;
  } catch (error) {
    console.error('[whatsapp] follow-up lookup failed', describe(error));
    return null;
  }
}

/**
 * Takes one of the read's slots: its number, from 1, or 0 when none is left.
 * The claim's wamid is unique per read and slot, so photos sent together never
 * share one and never get a third.
 */
export async function claimFollowUp(db: SupabaseClient, waId: string, readId: string): Promise<number> {
  for (let slot = 1; slot <= MAX_FOLLOW_UPS; slot += 1) {
    const taken = await recordOutbound(db, {
      waId,
      wamid: `claim:photo_followup:${readId}:${slot}`,
      direction: 'bot',
      kind: FOLLOW_UP_CLAIM_KIND,
      body: null,
    });
    if (taken) return slot;
  }
  return 0;
}

export type FollowUpOutcome =
  | { status: 'handled'; mode: MergeMode }
  /** No line with two usable sizes, or nothing fits the panel: the plan stays. */
  | { status: 'unusable' }
  /** Over MAX_BOT_PIECES once merged: the plan stays. */
  | { status: 'too_big'; pieceCount: number }
  /** The read kept changing under the merge, or is gone: the plan stays. */
  | { status: 'conflict' };

/** The plan's answer with one line before it, saying what the new list did. */
export function withNote(messages: PlanMessages, note: string): PlanMessages {
  return {
    ...messages,
    text: `${note}\n${messages.text}`,
    caption: `${note}\n${messages.caption}`,
    card: { ...messages.card, body: `${note}\n${messages.card.body}` },
  };
}

/**
 * Merges a list just read into the number's read, plans it, stores it behind a
 * new code and sends the plan card. Nothing is sent unless the read was
 * stored: the caller says what happened otherwise. Throws only on an
 * unexpected database error.
 */
export async function applyFollowUp(input: {
  db: SupabaseClient;
  waId: string;
  now: Date;
  lang: Lang;
  /** The read as followUpRead gave it. */
  read: PlannedRead;
  /** The list just read, from a photo or typed. */
  pieces: ReadPiece[];
  /** The panel that list states, when it states one. */
  sheet: ReadSheet | null;
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>;
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
  /**
   * How many times the merge is tried when the read changes under it; all of
   * MERGE_ATTEMPTS when omitted. 1 for typed measures: they are read with the
   * person's messages just before them, so a plan another list changed
   * meanwhile may hold them already (typed-list.ts).
   */
  attempts?: number;
}): Promise<FollowUpOutcome> {
  const { db, waId, now, lang, deliver, deliverImage } = input;
  const fresh = usablePieces(input.pieces);
  if (fresh.length === 0) return { status: 'unusable' };

  const attempts = input.attempts ?? MERGE_ATTEMPTS;
  let current: PlannedRead | null = input.read;
  for (let attempt = 0; attempt < attempts && current; attempt += 1) {
    const { pieces, mode } = mergePieces(current.pieces, fresh);
    const pieceCount = pieces.reduce((sum, piece) => sum + piece.quantity, 0);
    if (pieceCount > MAX_BOT_PIECES) return { status: 'too_big', pieceCount };
    // The panel the plan was given (written on the first sheet, or typed since:
    // a sheet sent again never takes the plan back to the panel written on
    // it); else the one the new list states; else a standard one that holds
    // every piece.
    const sheet = current.stated ?? plausiblePanel(input.sheet);
    const planned = pieceCount <= BOT_PLAN_MAX_PIECES;
    const planSummary = planned ? summarizeCutList(pieces, sheet) : listSummary(pieces, sheet);
    if (planned && planSummary.sheetsUsed === 0) return { status: 'unusable' };
    const summary: PhotoSummary = current.typed ? { ...planSummary, typed: true } : planSummary;
    const code = newPhotoCode();
    if (await replanPhotoRead(db, current.id, { previousCode: current.code, code, sheet, summary, pieces })) {
      console.log('[whatsapp] plan made again with a list sent after it', mode);
      await sendPlan(withNote(planMessages(lang, summary, pieces, code, planned), PHOTO_COPY.followUp[mode][lang]), deliver, deliverImage);
      return { status: 'handled', mode };
    }
    // Another list, or a panel, changed the read first: merged into what is stored now.
    if (attempt + 1 < attempts) current = await plannedPhotoRead(db, waId, now);
  }
  return { status: 'conflict' };
}
