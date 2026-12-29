/**
 * The bot reads a photographed cut list (plan 2026-11-19): once per number,
 * it says it is reading, downloads the photo, reads it with the site's reader
 * (plus the panel size), computes the plan on that panel or the default one,
 * stores the result behind a short code and answers with a picture of the
 * plan's first panel, the summary and the link (the summary as text when the
 * picture cannot go out). The full plan stays in the app, after sign-up.
 *
 * One exception to « once per number » (17/12/2026, follow-up.ts): a photo
 * that comes soon after the plan, a few times at most, is the same sheet
 * corrected or its rest. It is read and merged into the plan (followUpPhoto).
 * A photo that comes during the read waits for it to end, then is merged too.
 * Another, the same day (urgent.ts): someone in a hurry, their client waiting,
 * gets one more sheet read here, on a plan of its own.
 *
 * Outcomes for the webhook:
 * - 'handled': this flow sent its answer;
 * - 'silent': nothing to send (another read of this number gave no plan by
 *   the end of the wait, or the "already read" answer went out minutes ago).
 *   That photo is marked as waiting: the read says, after its plan, that the
 *   plan is of one photo. Account mode: this photo waits for its turn in a
 *   request of its own (photo-queue.ts), or is not read because those sent
 *   with it showed no sheet;
 * - 'queued': only for a photo that waited (`queued`): another took the turn;
 * - 'hint': the reading cannot help (off, capped, unreadable photo, any
 *   failure); the webhook sends today's image hint instead.
 *
 * A read that stopped on our side (out of time, download, provider) frees the
 * number and starts again once, in a request of its own (scheduleRetry,
 * src/lib/whatsapp/photo-retry.ts); the prospect is never asked to send the
 * photo again.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import type { InboundEvent } from '@/lib/whatsapp/payload';
import { DRAWING_BUTTONS, PHOTO_COPY, type Lang, type MenuButton } from '@/lib/whatsapp/copy';
import { sayNoCredits } from '@/lib/whatsapp/no-credits';
import { failPhotoRead, latestPhotoRead, plannedPhotoRead, reservePhotoRead, servedRead, type PlannedRead, type Reservation, type ServedRead } from '@/lib/whatsapp/photo-store';
import { MAX_FOLLOW_UPS, applyFollowUp, claimFollowUp, followUpRead } from '@/lib/whatsapp/follow-up';
import { MAX_URGENT_TRIES, applyUrgent, claimUrgent, markRefusedPhoto, urgentRead } from '@/lib/whatsapp/urgent';
import { waitForPhotoRead, type ReadWait } from '@/lib/whatsapp/read-wait';
import { fetchMediaDataUrl } from '@/lib/whatsapp/media';
import { isExampleSheetMedia, looksLikeExampleSheet } from '@/lib/whatsapp/example-sheet';
import { classifyImage, readCutList, type ReadPiece, type ReadSheet } from '@/lib/vision/read-cut-list';
import { uprightPhoto } from '@/lib/vision/upright';
import { PROPOSAL_MAX_CHARS, piecesFromCarcasses, proposalText, usableCarcasses } from '@/lib/whatsapp/drawing-pieces';
import { photoLink } from '@/lib/whatsapp/photo-summary';
import { MAX_BOT_PIECES, planAndAnswer, type HeldPlan, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import type { PlanCard } from '@/lib/whatsapp/send';
import { countBotMessages, firstPhotoSince, lastPhotoAnswerAt, panelTextsSince, recordOutbound } from '@/lib/whatsapp/store';
import { panelSizeInMessage } from '@/lib/whatsapp/panel-change';
import { panelSizeAlone } from '@/lib/whatsapp/router';
import { mightBePanel, type AskPanel } from '@/lib/whatsapp/panel-size';

export type PhotoOutcome = 'handled' | 'hint' | 'silent' | 'queued';
export { MAX_BOT_PIECES };
export type { PhotoMessageKind };

/**
 * Time budget inside the webhook's 60 s: the media requests have 10 s each
 * (media.ts), the model what is left of READ_DEADLINE_MS, up to
 * READ_TIMEOUT_MS (30 s until a clear sheet failed 32 s in, 23/11/2026; the
 * reads that worked took up to 27 s), and the plan is bounded by the piece
 * count. Past PICTURE_DEADLINE_MS the answer goes as text.
 */
const READ_TIMEOUT_MS = 40_000;
const READ_DEADLINE_MS = 45_000;
/**
 * The read again (src/lib/whatsapp/photo-retry.ts) runs in a request of its
 * own of 300 s: 150 s for the model (a dense sheet in 4 columns stopped at
 * 43 then 46 s, 28/11/2026), and well over a minute left to plan, store and
 * send. The first read stays inside the webhook's 60 s.
 */
const RETRY_READ_TIMEOUT_MS = 150_000;
const RETRY_READ_DEADLINE_MS = 160_000;
/**
 * A photo sent after the plan is read in the webhook only with this much of
 * READ_DEADLINE_MS left (the reads that worked took 5 to 27 s); with less, it
 * is read in a request of its own (followUpPhoto). Turning a photo upright
 * (uprightPhoto) leaves at least this much to the read too.
 */
const MIN_READ_MS = 15_000;
/**
 * A read with no pieces asks what the photo showed (classifyPhoto), with this
 * deadline, only while no more than CLASSIFY_UNTIL_MS have gone since the
 * start: the failed reads seen took 5 to 7 s, a slow one keeps its old text.
 */
// 12 s since 11/12/2026: a drawing's carcasses are read in the same call.
const CLASSIFY_TIMEOUT_MS = 12_000;
const CLASSIFY_UNTIL_MS = 30_000;
/** A photo that came during another's read: no text, only its mark (see sayOthersWaiting). */
const WAITING_KIND = 'photo_waiting';
/** The database's clock and this server's may differ by a little. */
const CLOCK_SKEW_MS = 5_000;
/**
 * One "already read" answer per number in this window: photos sent together
 * share it. It was 10 minutes until a photo sent 2 min 20 s after the last
 * answer got nothing at all (🤲, 28/11/2026), then 1 minute until one sent 57 s
 * after got nothing either (الحمدلله 🤲🏼, 14/12/2026).
 */
const ALREADY_COOLDOWN_MS = 30 * 1000;
/** Told "already read" in this window: the next photo gets the short line (PHOTO_COPY.alreadyAgain). */
const ALREADY_AGAIN_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A panel typed alone this long before the photo, or given since, is the one planned on (typedPanel). */
const TYPED_PANEL_WINDOW_MS = 30 * 60 * 1000;

/**
 * Photos of a number that came this close to each other were sent together (an
 * album, or one after the other). Each is read in its own request (account
 * mode: each on its own reservation), so each would say « كنقرا » and give its
 * answer (pladuor Abdellatif, 19/12/2026: an album of 3 drawings, 3 « كنقرا »
 * and 3 identical long texts). They share one « كنقرا », and the same answer
 * text goes once (claimBurstAnswer).
 */
export const PHOTO_BURST_MS = 20_000;

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

/** A short fingerprint of a text, for a claim's wamid. */
function fingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/** The photos sent together with one. */
export interface PhotoBurst {
  /** The wamid of the first; null when unknown: the lookup failed, or none is stored yet. */
  first: string | null;
  /** Since when a photo is one of them. */
  since: Date;
}

/**
 * The photos sent together with this one: since PHOTO_BURST_MS before it, and
 * after the bot's last answer to a photo (a photo sent once that answer came,
 * as it asked, is a new one).
 */
async function photoBurst(db: SupabaseClient, waId: string, now: Date): Promise<PhotoBurst> {
  const window = new Date(now.getTime() - PHOTO_BURST_MS);
  try {
    const answered = await lastPhotoAnswerAt(db, waId, window);
    const since = answered && answered.getTime() >= window.getTime() ? new Date(answered.getTime() + 1) : window;
    return { first: await firstPhotoSince(db, waId, since), since };
  } catch (error) {
    console.error('[whatsapp] photos sent together: lookup failed', describe(error));
    return { first: null, since: window };
  }
}

/**
 * True for the one request that sends this text for the photos sent together
 * (`burst`, photoBurst): the claim's wamid is unique per burst and text. Always
 * true when the burst is unknown, or the claim cannot be written: an answer
 * twice rather than none.
 */
async function claimBurstAnswer(db: SupabaseClient, waId: string, burst: string | null, text: string): Promise<boolean> {
  if (!burst) return true;
  try {
    return await recordOutbound(db, {
      waId,
      wamid: `claim:photo_burst:${burst}:${fingerprint(text)}`,
      direction: 'bot',
      kind: 'photo_burst_claim',
      body: null,
    });
  } catch (error) {
    console.error('[whatsapp] photos sent together: claim failed', describe(error));
    return true;
  }
}

/**
 * One "already read" message per number and ALREADY_COOLDOWN_MS: true for the
 * caller that may send it. Photos sent together all pass the count before any
 * answer is stored (anas, 20/11/2026: four identical answers in two seconds).
 * The claim's wamid is unique per number and 10-minute window: one wins.
 */
async function claimAlready(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - ALREADY_COOLDOWN_MS);
  if ((await countBotMessages(db, waId, 'photo_already', since)) > 0) return false;
  const window = Math.floor(now.getTime() / ALREADY_COOLDOWN_MS);
  return recordOutbound(db, {
    waId,
    wamid: `claim:photo_already:${waId}:${window}`,
    direction: 'bot',
    kind: 'photo_already_claim',
    body: null,
  });
}

/**
 * Whether this number was told "already read" in the last day (✌️✌️✌️✌️,
 * 13-14/12/2026: the same long text three times). A failing lookup counts as
 * no: the long text, as before.
 */
async function toldAlreadyToday(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  try {
    return (await countBotMessages(db, waId, 'photo_already', new Date(now.getTime() - ALREADY_AGAIN_WINDOW_MS))) > 0;
  } catch (error) {
    console.error('[whatsapp] earlier "already read" lookup failed', describe(error));
    return false;
  }
}

/** Marks a photo that came during another's read; a failure only leaves it unmentioned, as before. */
async function markWaiting(db: SupabaseClient, event: InboundEvent): Promise<void> {
  try {
    await recordOutbound(db, {
      waId: event.waId,
      wamid: `claim:photo_waiting:${event.wamid}`,
      direction: 'bot',
      kind: WAITING_KIND,
      body: null,
    });
  } catch (error) {
    console.error('[whatsapp] could not mark a waiting photo', describe(error));
  }
}

/**
 * After the plan: photos that came during the read (markWaiting) were not
 * read, and the prospect is told once (azzeadden, 23/11/2026: two sheets sent
 * together, the plan of one, not a word about the other). Never throws.
 */
async function sayOthersWaiting(
  db: SupabaseClient,
  waId: string,
  lang: Lang,
  now: Date,
  /** From when photos marked waiting belong to this read: when its photo came. */
  photosSince: Date,
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>,
): Promise<void> {
  try {
    const since = new Date(photosSince.getTime() - CLOCK_SKEW_MS);
    if ((await countBotMessages(db, waId, WAITING_KIND, since)) === 0) return;
    if (!(await claimAlready(db, waId, now))) return;
    await deliver(PHOTO_COPY.others[lang], 'photo_already');
  } catch (error) {
    console.error('[whatsapp] could not mention the other photos', describe(error));
  }
}

export async function handlePhoto(input: {
  db: SupabaseClient;
  config: Pick<WhatsAppConfig, 'photoDailyCap' | 'accessToken' | 'graphVersion'>;
  event: InboundEvent;
  lang: Lang;
  now: Date;
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>;
  /**
   * Sends the plan picture by link: as `card`, with its button to the link,
   * or with its caption; false when it could not go out. Absent, or false,
   * the answer goes as text (photoResultText).
   */
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
  /**
   * Starts the read again in a request of its own (src/lib/whatsapp/photo-retry.ts),
   * once the number is freed: true when it started. Absent, a read that stopped
   * on our side asks for the pieces typed (PHOTO_COPY.ourFault). `followUp`:
   * the photo came after the plan and took this slot of it (follow-up.ts), or
   * this try of the exception for someone in a hurry (`urgent`, urgent.ts).
   */
  scheduleRetry?: (followUp?: number, urgent?: boolean) => Promise<boolean>;
  /**
   * Sends the example sheet with this caption; false when it could not go out.
   * Used when the photo was another image than a list. Absent, or false, the
   * not-a-list text goes instead.
   */
  deliverExample?: (caption: string) => Promise<boolean>;
  /**
   * Sends a text with reply buttons; false when it could not go out. Used for
   * the piece list proposed from a drawing. Absent, or false, the drawing text goes instead.
   */
  deliverChoice?: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
  /**
   * This is that read again: "je lis" already went out, the read gets more
   * time, and a failure on our side asks for the pieces typed.
   */
  retry?: boolean;
  /**
   * The read again of a photo sent after the plan: the slot of the plan its
   * first read took (photo-retry.ts). It is merged without taking another.
   */
  followUpSlot?: number;
  /** The same for one more sheet of someone in a hurry (urgent.ts): the try it took. */
  urgentSlot?: number;
  /**
   * How much of the request's time went before this photo, in ms: two photos
   * of one delivery are handled one after the other, in the same 60 s. Counted
   * for a photo sent after the plan only (followUpPhoto).
   */
  spentMs?: number;
  /**
   * The read again: when its photo came. Photos marked waiting since then
   * are mentioned after the plan (abdellah, 08/12/2026: marked during the
   * first read, before the read again began). Absent: `now`.
   */
  photosSince?: Date;
  /** The model, for a panel the rule misses in a message typed since the photo (panel-model.ts). */
  askPanel?: AskPanel;
  /** Milliseconds now; tests move it. */
  clock?: () => number;
  /** Waits for the read of another photo of this number (read-wait.ts); tests answer at once. */
  waitForRead?: (db: SupabaseClient, waId: string, receivedAt: Date) => Promise<ReadWait>;
  /**
   * Account mode (migration 032, spec 2026-12-19-whatsapp-comptes): each
   * photo is read and charged to the number's account. No « already read »,
   * no photo after the plan merged into it, no urgent exception.
   */
  accounts?: boolean;
  /**
   * Account mode: starts the wait of a photo whose turn has not come, in a
   * request of its own (photo-queue.ts); true when it started. Absent, or
   * false, the photo is read at once: never lost.
   */
  scheduleQueue?: (together: PhotoBurst) => Promise<boolean>;
  /**
   * This photo waited for its turn: the photos it came with, as they were
   * found when it came (looked up again, the answers sent since would make it
   * a new photo, with a « كنقرا » and an answer of its own).
   */
  queued?: PhotoBurst;
  /** The wait ended: read whatever is running. */
  unlimited?: boolean;
  /** The button under an account's plan that asks for the login link (plan-answer.ts). */
  offerLogin?: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
  /** Asks about a size that may have lost its comma before an account's plan goes out (comma-question.ts). */
  hold?: (plan: HeldPlan) => Promise<boolean>;
  /** Asks again when this photo, come at this time, is the sheet whose plan waits for the answer (comma-question.ts). */
  remind?: (plan: HeldPlan, photoAt: Date) => Promise<boolean>;
}): Promise<PhotoOutcome> {
  const { db, config, event, lang, now, deliver, deliverImage } = input;
  const retry = input.retry === true;
  const accounts = input.accounts === true;
  const clock = input.clock ?? Date.now;
  const started = clock();
  if (!event.mediaId) return 'hint';
  const mediaId = event.mediaId;
  // The bot's own example sent back as it is: no read, the free read stays theirs.
  if (!retry && isExampleSheetMedia(event.mediaSha256)) {
    await deliverSafely(deliver, accounts ? PHOTO_COPY.example[lang] : await exampleAnswer(db, event.waId, lang, now));
    return 'handled';
  }

  let burst: Promise<PhotoBurst> | null = input.queued ? Promise.resolve(input.queued) : null;
  const sentTogether = (): Promise<PhotoBurst> => (burst ??= photoBurst(db, event.waId, now));
  const reserve = async (inTurn: boolean): Promise<Reservation> => {
    const account = accounts ? { account: { profileName: event.profileName ?? null } } : {};
    const turn = inTurn ? { burstSince: (await sentTogether()).since } : {};
    return reservePhotoRead(db, event.waId, now, config.photoDailyCap, { ...account, ...turn });
  };

  let reservation: Reservation;
  try {
    // A read again had its turn: it is never made to wait.
    reservation = await reserve(accounts && !retry && !input.unlimited);
    if (reservation.status === 'queued') {
      if (input.queued) return 'queued';
      if (input.scheduleQueue && (await input.scheduleQueue(await sentTogether()))) return 'silent';
      reservation = await reserve(false);
    }
  } catch (error) {
    console.error('[whatsapp] photo reservation failed', describe(error));
    if (!retry && !input.queued) return 'hint';
    reservation = { status: 'unavailable' };
  }

  // The photos sent with this one were answered: that answer is its own too.
  if (reservation.status === 'no_sheet_in_burst') return 'silent';

  // No credit left: said even after « je la relis », never « type your pieces »;
  // once for photos sent together (no-credits.ts).
  if (reservation.status === 'no_credits') {
    await sayNoCredits(db, event.waId, lang, now, deliver);
    return 'handled';
  }

  // A photo sent soon after the plan, merged into it (follow-up.ts). Never
  // while the reading is turned off: the number's read answers 'already'
  // whatever the cap is.
  const followUp = (retrySlot?: number, urgent = false): Promise<PhotoOutcome | null> =>
    config.photoDailyCap > 0
      ? followUpPhoto({
          db,
          config,
          waId: event.waId,
          mediaId,
          lang,
          now,
          deliver,
          deliverImage,
          clock,
          started: started - (input.spentMs ?? 0),
          urgent,
          ...(input.askPanel ? { askPanel: input.askPanel } : {}),
          ...(retrySlot !== undefined ? { retrySlot } : {}),
          ...(input.scheduleRetry ? { scheduleRetry: input.scheduleRetry } : {}),
        })
      : Promise.resolve(null);

  if (retry && reservation.status !== 'reserved') {
    // The read again of a photo sent after the plan: merged, with the slot it has.
    if (reservation.status === 'already' && input.followUpSlot !== undefined) {
      return (await followUp(input.followUpSlot)) ?? 'silent';
    }
    // One more sheet for someone in a hurry: on its own plan, with the try it has.
    if (reservation.status === 'already' && input.urgentSlot !== undefined) {
      return (await followUp(input.urgentSlot, true)) ?? 'silent';
    }
    // Another photo of this number is being read or was read: its answer covers this one.
    if (reservation.status === 'busy' || reservation.status === 'already') return 'silent';
    await deliverSafely(deliver, PHOTO_COPY.ourFault[lang]);
    return 'handled';
  }
  if (reservation.status === 'busy') {
    // A photo sent with another one (marwa_mira, 15/12/2026: two photos 9 s
    // apart, the second the rest of the first): once that one has its plan,
    // this one completes it. No plan after the wait (still being read, not a
    // list, or read again in a request of its own), as before: marked, and the
    // read says after its plan that it is of one photo. The number is never
    // reserved again from here: this photo would become the number's read, an
    // album of photos that are not lists would get one read and one answer
    // each, and the piece list of a drawing would lose its « ✅ ».
    const wait = await (input.waitForRead ?? waitForPhotoRead)(db, event.waId, now);
    const merged = wait === 'running' ? null : await followUp();
    if (merged) return merged;
    await markWaiting(db, event);
    return 'silent';
  }
  if (reservation.status === 'already') {
    // Soon after its plan: the sheet corrected, or its rest.
    const merged = await followUp();
    if (merged) return merged;
    // In a hurry, the client waiting: one more sheet, once.
    const urgent = await followUp(undefined, true);
    if (urgent) return urgent;
    // « It is urgent », said after this answer, reads it (the webhook).
    await markRefusedPhoto(db, event.waId, mediaId);
    if (!(await claimAlready(db, event.waId, now))) return 'silent';
    const link = reservation.code ? photoLink(reservation.code) : null;
    const text = (await toldAlreadyToday(db, event.waId, now))
      ? PHOTO_COPY.alreadyAgain[lang]
      : PHOTO_COPY.already(lang, link, reservation.typed === true);
    await deliver(text, 'photo_already');
    return 'handled';
  }
  // Too many failed reads today (mohammed, 20/12/2026: told to retake it on the
  // site, then nothing for the photo 2 minutes later): the measurements typed
  // here, once for photos sent together, again for a photo sent later.
  if (reservation.status === 'too_many_failures') {
    const text = PHOTO_COPY.typeMeasurements[lang];
    if (await claimBurstAnswer(db, event.waId, (await sentTogether()).first, text)) await deliverSafely(deliver, text);
    return 'handled';
  }
  // It waited, « كنقرا » went out for the photos sent together: never silence.
  if (input.queued && reservation.status !== 'reserved') {
    const text = PHOTO_COPY.ourFault[lang];
    if (await claimBurstAnswer(db, event.waId, input.queued.first, text)) await deliverSafely(deliver, text);
    return 'handled';
  }
  if (reservation.status !== 'reserved') return 'hint';

  const readId = reservation.id;
  // The read again: "je lis" (then "je la relis") went out with the first read.
  let announced = retry;
  let failed = false;
  // Photos sent together share « كنقرا » and each answer text (PHOTO_BURST_MS).
  // A read again is not: « je la relis » went out for this photo, its answer follows.
  const mine = async (text: string): Promise<boolean> =>
    retry || claimBurstAnswer(db, event.waId, (await sentTogether()).first, text);
  // Frees the number. Once "je lis" went out the prospect gets the failed-read
  // text (never the hint, whose cooldown could leave "je lis" unanswered).
  // Why the read failed, for the owner (photo-store.ts failPhotoRead): the
  // attempt, the media id to find the photo in YCloud, and what is known.
  let found: Record<string, unknown> = {};
  const details = () => ({ attempt: retry ? 'again' : 'first', mediaId: event.mediaId, wamid: event.wamid, ...found });
  // `first`, when given, is tried before the text: true when it went out.
  const fail = async (
    reason: string,
    text: string = PHOTO_COPY.unreadable[lang],
    first?: () => Promise<boolean>,
  ): Promise<PhotoOutcome> => {
    failed = true;
    console.log('[whatsapp] photo read failed', retry ? `${reason} (read again)` : reason, JSON.stringify(found));
    try {
      await failPhotoRead(db, readId, { reason: retry ? `${reason} (read again)` : reason, ms: clock() - started, details: details() });
    } catch (error) {
      console.error('[whatsapp] could not mark the photo read failed', describe(error));
    }
    if (!announced) return 'hint';
    if (first) {
      try {
        if (await first()) return 'handled';
      } catch (error) {
        console.error('[whatsapp] could not send the example sheet', describe(error));
      }
    }
    // The same text already went to a photo sent with this one.
    if (!(await mine(text))) return 'handled';
    await deliverSafely(deliver, text);
    return 'handled';
  };

  // Stopped on our side (out of time, download, provider): the photo is fine.
  // The first time, the number is freed and the read starts again in a request
  // of its own, with its own time (N, 28/11/2026: out of time 48 s after the
  // photo, then asked to send it again). Never "send it again".
  const failOurs = async (reason: string): Promise<PhotoOutcome> => {
    if (retry || !input.scheduleRetry || !announced) return fail(reason, PHOTO_COPY.ourFault[lang]);
    failed = true;
    console.log('[whatsapp] photo read failed, read again', reason, JSON.stringify(found));
    try {
      await failPhotoRead(db, readId, { reason, ms: clock() - started, details: details() });
    } catch (error) {
      console.error('[whatsapp] could not mark the photo read failed', describe(error));
    }
    let restarted = false;
    try {
      restarted = await input.scheduleRetry();
    } catch (error) {
      console.error('[whatsapp] could not start the read again', describe(error));
    }
    const text = restarted ? PHOTO_COPY.retrying[lang] : PHOTO_COPY.ourFault[lang];
    if (await mine(text)) await deliverSafely(deliver, text);
    return 'handled';
  };

  const readTimeoutMs = retry ? RETRY_READ_TIMEOUT_MS : READ_TIMEOUT_MS;
  const readDeadlineMs = retry ? RETRY_READ_DEADLINE_MS : READ_DEADLINE_MS;

  let read: { pieces: ReadPiece[]; sheet: ReadSheet | null };
  // The photo as it was read, for the account's project (kept-photo.ts).
  let sheetPhoto: string | undefined;
  try {
    if (!retry) {
      // One « كنقرا » for photos sent together: the others are announced by it.
      if (await mine(PHOTO_COPY.reading[lang])) await deliver(PHOTO_COPY.reading[lang], 'photo_reading');
      announced = true;
    }

    const media = await fetchMediaDataUrl(config, event.mediaId);
    if (!media.ok) {
      found = { media: { reason: media.reason, ...(media.status !== undefined ? { status: media.status } : {}) } };
      const reason = `media ${media.reason} ${media.status ?? ''}`.trim();
      const photoRefused = media.reason === 'too_large' || media.reason === 'bad_type';
      return photoRefused ? await fail(reason) : await failOurs(reason);
    }

    // A sheet photographed on its side is read upright, when time allows both.
    const photo = await uprightPhoto(media.dataUrl, { timeoutMs: readDeadlineMs - (clock() - started) - MIN_READ_MS });
    // Never 0: that would mean no deadline.
    const timeoutMs = Math.max(1_000, Math.min(readTimeoutMs, readDeadlineMs - (clock() - started)));
    // A low reasoning effort: the reasoning counts against the tokens, and the time (read-cut-list.ts).
    const answer = await readCutList(photo.dataUrl,{ readPanel: true, timeoutMs, diagnose: true, reasoningEffort: 'low' });
    if ('diag' in answer && answer.diag) found = { read: answer.diag };
    // Cut short (the reasoning spent the tokens, finish « length ») or silent:
    // nothing was read, the photo is not at fault (سعيد, 09/12/2026: told
    // « عاود صوّرها » a minute after « ما تعاودش تصيفطها »).
    const diag = 'diag' in answer ? answer.diag : undefined;
    if (answer.status === 'unreadable' && (diag?.finishReason === 'length' || diag?.category === 'empty')) {
      return await failOurs(`read cut short ${diag.category ?? ''}/${diag.finishReason ?? ''}`);
    }
    // A PDF is a document, never a drawing or a photo of the furniture.
    const picture = media.mimeType !== 'application/pdf';
    if (answer.status === 'unreadable' && picture && clock() - started <= CLASSIFY_UNTIL_MS) {
      // A drawing, the furniture itself or another image: say what the bot needs, never "take it again".
      const seen = await classifyImage(media.dataUrl, { timeoutMs: CLASSIFY_TIMEOUT_MS });
      if (seen) {
        const { kind, carcasses } = seen;
        found = { ...found, notAList: kind };
        const { deliverExample, deliverChoice } = input;
        // A drawing with its dimensions: its pieces, to confirm (drawing-answer.ts).
        const usable = kind === 'drawing' && deliverChoice ? usableCarcasses(carcasses) : [];
        const proposal = piecesFromCarcasses(usable, lang);
        const text = proposalText(usable, proposal, lang);
        // Kept only once it went out: a list the person never saw is never planned (drawing-answer.ts).
        if (proposal.length > 0 && deliverChoice && text.length <= PROPOSAL_MAX_CHARS) {
          // The same list already went to a photo sent with this one: nothing more.
          if (!(await mine(text))) return await fail(`read unreadable, ${kind}, same pieces as a photo sent with it`, text, async () => true);
          const sent = await deliverChoice(text, DRAWING_BUTTONS[lang]).catch((error: unknown) => {
            console.error('[whatsapp] could not send the drawing list', describe(error));
            return false;
          });
          if (sent) found = { ...found, proposal };
          return await fail(
            `read unreadable, ${kind}${sent ? ', pieces proposed' : ''}`,
            PHOTO_COPY.notAList.drawing[lang],
            sent ? async () => true : undefined,
          );
        }
        // Another image: the example sheet shows what a list looks like.
        // Sent once for photos sent together; true when another photo's went out.
        const example =
          kind === 'other' && deliverExample
            ? async () => !(await mine(PHOTO_COPY.otherExample[lang])) || deliverExample(PHOTO_COPY.otherExample[lang])
            : undefined;
        return await fail(`read unreadable, ${kind}`, PHOTO_COPY.notAList[kind][lang], example);
      }
    }
    // After « je la relis », never « take it again »: the pieces typed get the plan.
    if (answer.status === 'unreadable') return await fail('read unreadable', retry ? PHOTO_COPY.ourFault[lang] : undefined);
    // Out of time, refused or no provider: nothing to do with the photo. httpStatus 0 is out of time.
    // Refused for credit (09/12/2026, the key spent): a read again is refused too,
    // and its failure followed « je la relis » within a second. One text; the owner is told.
    if (answer.status === 'error' && answer.creditRefused) return await fail('read refused: credit', PHOTO_COPY.ourFault[lang]);
    if (answer.status === 'error') {
      return await failOurs(answer.httpStatus === 0 ? 'read timeout' : `read http ${answer.httpStatus}`);
    }
    if (answer.status !== 'ok') return await failOurs(`read ${answer.status}`);
    // A photo of the example (other bytes): the read is freed, never their plan.
    if (looksLikeExampleSheet(answer.pieces)) return await fail('example sheet', PHOTO_COPY.example[lang]);
    read = answer;
    sheetPhoto = photo.dataUrl;
  } catch (error) {
    console.error('[whatsapp] photo read threw', describe(error));
    return await failOurs('threw');
  }

  // A panel the prospect typed or said around the photo, or wrote under it, outranks the one read on the sheet.
  const typed = await typedPanel(db, event.waId, input.photosSince ?? now, input.askPanel, event.wamid);
  if (typed) read = { ...read, sheet: typed };

  const account = reservation.account;
  const { remind } = input;
  const outcome = await planAndAnswer({
    db,
    readId,
    read,
    lang,
    now,
    deliver,
    deliverImage,
    fail,
    ...(account ? { account, waId: event.waId } : {}),
    ...(account && sheetPhoto ? { photo: sheetPhoto } : {}),
    ...(input.offerLogin ? { offerLogin: input.offerLogin } : {}),
    ...(input.hold ? { hold: input.hold } : {}),
    ...(remind ? { remind: (plan: HeldPlan) => remind(plan, input.photosSince ?? now) } : {}),
  });
  if (!failed) await sayOthersWaiting(db, event.waId, lang, now, input.photosSince ?? now, deliver);
  return outcome;
}

/**
 * The last panel size the prospect typed or said from TYPED_PANEL_WINDOW_MS
 * before the photo until now; null when none, or when the lookup fails.
 * عمر, 08/12/2026: « اللوحة 280 على 122 » typed while his photo was read, and
 * the plan came on 278 × 208. Before the photo only a size typed alone counts
 * (ismailamhih96, 05/12/2026: « 120x244 »): « عندي دولاب 250 على 180 » is a
 * piece of furniture, never the panel. A message since the photo that may give
 * a panel the rule misses is asked of the model, when there is one (askModel);
 * one before the photo never is. A panel the bot told the prospect it noted
 * while the photo was read (the webhook asked the model) is the one planned
 * on, read back from that message: the prospect was told so. `photoWamid`: the
 * photo planned, whose own caption counts like a text sent with it.
 */
export async function typedPanel(
  db: SupabaseClient,
  waId: string,
  photoAt: Date,
  askModel?: AskPanel,
  photoWamid?: string,
): Promise<ReadSheet | null> {
  try {
    const texts = await panelTextsSince(db, waId, new Date(photoAt.getTime() - TYPED_PANEL_WINDOW_MS), photoWamid);
    const sinceThePhoto = photoAt.getTime() - CLOCK_SKEW_MS;
    let asked = false;
    for (const { text, at, noted } of [...texts].reverse()) {
      const since = at.getTime() >= sinceThePhoto;
      if (noted) {
        const panel = since ? panelSizeInMessage(text) : null;
        if (panel) return panel;
        continue;
      }
      const panel = since ? panelSizeInMessage(text) : panelSizeAlone(text);
      if (panel) return panel;
      // One call at most, for the latest message: each may wait up to 4 s, after
      // a read that may have used most of the webhook's 60 s.
      if (since && askModel && !asked && mightBePanel(text)) {
        asked = true;
        const answer = await askModel(text);
        if (answer) return answer;
      }
    }
  } catch (error) {
    console.error('[whatsapp] typed panel lookup failed', describe(error));
  }
  return null;
}

/**
 * The answer to the bot's example sent back: with the plan's link when the
 * number has one already, the plain example text otherwise or when the lookup fails.
 */
async function exampleAnswer(db: SupabaseClient, waId: string, lang: Lang, now: Date): Promise<string> {
  try {
    const latest = await latestPhotoRead(db, waId, now);
    if (latest) return PHOTO_COPY.exampleAfterPlan(lang, latest.code ? photoLink(latest.code) : null);
  } catch (error) {
    console.error('[whatsapp] example: latest read lookup failed', describe(error));
  }
  return PHOTO_COPY.example[lang];
}

/**
 * A photo from a number that has its plan, sent soon after it (,🤷,
 * 16/12/2026: his sheet again, a line completed, 7 minutes after the plan;
 * Brahim, 15/12/2026: his whole list recopied): read like a first photo and
 * merged into the plan (src/lib/whatsapp/follow-up.ts). Null when the plan
 * takes nothing more (too old, two lists merged already): the photo then gets
 * the « already read » answer, as before. Once its slot is taken it always
 * answers: the new plan, or the plan's link as it is now and what to do. The
 * number's read is never failed nor freed from here.
 *
 * A read that stops on our side (out of time, download, provider) starts
 * again once in a request of its own, with its slot (`scheduleRetry`, then
 * `retrySlot`), like a first read: never « send it again » for a failure of
 * ours (N, 28/11/2026). So does a read the request has too little time left
 * for (two photos in one delivery share its 60 s).
 *
 * `urgent`: the same read for someone in a hurry whose plan takes nothing more
 * (urgent.ts). The photo gets a plan of its own in the place of the number's
 * read; null when the person is not in a hurry or had the exception.
 */
async function followUpPhoto(input: {
  db: SupabaseClient;
  config: Pick<WhatsAppConfig, 'accessToken' | 'graphVersion'>;
  waId: string;
  mediaId: string;
  lang: Lang;
  now: Date;
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>;
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
  clock: () => number;
  /** When the request's time began to count for this photo, on `clock`: the read gets what is left of its deadline. */
  started: number;
  /** This is the read again: the slot its first read took. « je lis » went out, and it is never read a third time. */
  retrySlot?: number;
  scheduleRetry?: (followUp?: number, urgent?: boolean) => Promise<boolean>;
  urgent: boolean;
  /** The model, for a panel typed around an urgent photo (typedPanel). */
  askPanel?: AskPanel;
}): Promise<PhotoOutcome | null> {
  const { db, config, waId, lang, now, deliver, deliverImage, clock, started, urgent } = input;
  const retry = input.retrySlot !== undefined;
  const lastSlot = urgent ? MAX_URGENT_TRIES : MAX_FOLLOW_UPS;

  let open: PlannedRead | ServedRead | null;
  let slot = 0;
  if (input.retrySlot !== undefined) {
    // Its slot is taken already; only the plan must still be there.
    try {
      open = urgent ? await servedRead(db, waId) : await plannedPhotoRead(db, waId, now);
    } catch (error) {
      console.error('[whatsapp] photo after the plan, read again: plan lookup failed', describe(error));
      open = null;
    }
    if (!open) {
      // « je la relis » went out: never silence.
      await deliverSafely(deliver, PHOTO_COPY.ourFault[lang]);
      return 'handled';
    }
    slot = input.retrySlot;
  } else {
    open = urgent ? await urgentRead(db, waId, now) : await followUpRead(db, waId, now);
    if (!open) return null;
    try {
      slot = urgent ? await claimUrgent(db, waId) : await claimFollowUp(db, waId, open.id);
    } catch (error) {
      console.error('[whatsapp] follow-up claim failed', describe(error));
    }
    if (slot === 0) return null;
  }
  const plan = open;

  // The plan's link as it is now: another list, or a panel, may have changed
  // it while this photo was read, and the link read before would be dead.
  // Null only for an urgent sheet: the first plan's link may have expired.
  const linkNow = async (): Promise<string | null> => {
    try {
      const current = await plannedPhotoRead(db, waId, now);
      if (current) return photoLink(current.code);
    } catch (error) {
      console.error('[whatsapp] photo after the plan: plan lookup failed', describe(error));
    }
    return urgent || !plan.code ? null : photoLink(plan.code);
  };
  // What the person can still do: nothing once the plan takes no other list.
  const planStays = async (reason: string, next: 'again' | 'type' | 'none'): Promise<PhotoOutcome> => {
    console.log('[whatsapp] photo after the plan not merged', retry ? `${reason} (read again)` : reason);
    const then = slot < lastSlot ? next : 'none';
    const link = urgent ? null : await linkNow();
    if (link) await deliverSafely(deliver, PHOTO_COPY.followUpFailed(lang, link, then));
    else await deliverSafely(deliver, PHOTO_COPY[then === 'again' ? 'unreadable' : then === 'type' ? 'ourFault' : 'alreadyAgain'][lang]);
    return 'handled';
  };
  // The photo is at fault. After « je la relis », never « take it again »: the pieces typed.
  const photoFault = (reason: string) => planStays(reason, retry ? 'type' : 'again');
  // Stopped on our side: read again once, in a request of its own; else the pieces typed.
  const ours = async (reason: string): Promise<PhotoOutcome> => {
    if (!retry && input.scheduleRetry) {
      let restarted = false;
      try {
        restarted = await (urgent ? input.scheduleRetry(slot, true) : input.scheduleRetry(slot));
      } catch (error) {
        console.error('[whatsapp] could not start the read again', describe(error));
      }
      if (restarted) {
        console.log('[whatsapp] photo after the plan, read again', reason);
        await deliverSafely(deliver, PHOTO_COPY.retrying[lang]);
        return 'handled';
      }
    }
    return planStays(reason, 'type');
  };

  const readTimeoutMs = retry ? RETRY_READ_TIMEOUT_MS : READ_TIMEOUT_MS;
  const readDeadlineMs = retry ? RETRY_READ_DEADLINE_MS : READ_DEADLINE_MS;

  try {
    // Too little of the request left for a read: it starts in its own request at once.
    if (!retry && input.scheduleRetry && readDeadlineMs - (clock() - started) < MIN_READ_MS) {
      return await ours('no time left');
    }
    if (!retry) await deliver(PHOTO_COPY.reading[lang], 'photo_reading');
    const media = await fetchMediaDataUrl(config, input.mediaId);
    if (!media.ok) {
      const reason = `media ${media.reason} ${media.status ?? ''}`.trim();
      return media.reason === 'too_large' || media.reason === 'bad_type' ? await photoFault(reason) : await ours(reason);
    }
    // Read upright, as for a first read.
    const photo = await uprightPhoto(media.dataUrl, { timeoutMs: readDeadlineMs - (clock() - started) - MIN_READ_MS });
    // Never 0: that would mean no deadline.
    const timeoutMs = Math.max(1_000, Math.min(readTimeoutMs, readDeadlineMs - (clock() - started)));
    const answer = await readCutList(photo.dataUrl,{ readPanel: true, timeoutMs, diagnose: true, reasoningEffort: 'low' });
    if (answer.status === 'unreadable') {
      // Cut short or silent: nothing was read, the photo is not at fault (as for a first read).
      const diag = 'diag' in answer ? answer.diag : undefined;
      if (diag?.finishReason === 'length' || diag?.category === 'empty') {
        return await ours(`read cut short ${diag.category ?? ''}/${diag.finishReason ?? ''}`);
      }
      return await photoFault('read unreadable');
    }
    // The key spent: a read again, and typed pieces, would be refused too.
    if (answer.status === 'error' && answer.creditRefused) return await planStays('read refused: credit', 'none');
    if (answer.status === 'error') return await ours(answer.httpStatus === 0 ? 'read timeout' : `read http ${answer.httpStatus}`);
    if (answer.status !== 'ok') return await ours(`read ${answer.status}`);
    if (looksLikeExampleSheet(answer.pieces)) {
      await deliverSafely(deliver, PHOTO_COPY.exampleAfterPlan(lang, await linkNow()));
      return 'handled';
    }
    const common = { db, waId, now, lang, pieces: answer.pieces, deliver, deliverImage };
    const outcome = isPlanned(plan)
      ? await applyFollowUp({ ...common, read: plan, sheet: answer.sheet })
      // A plan of its own: a panel typed around the photo outranks the sheet's, as for a first read.
      : await applyUrgent({ ...common, read: plan, sheet: (await typedPanel(db, waId, now, input.askPanel)) ?? answer.sheet });
    if (outcome.status === 'handled') return 'handled';
    if (outcome.status === 'too_big') {
      await deliverSafely(deliver, PHOTO_COPY.tooBig(lang, outcome.pieceCount));
      return 'handled';
    }
    // Nothing usable on the photo; or the plan kept changing under the merge.
    return outcome.status === 'unusable' ? await photoFault('nothing usable') : await planStays(outcome.status, 'type');
  } catch (error) {
    console.error('[whatsapp] photo after the plan threw', describe(error));
    return await planStays('threw', 'type');
  }
}

/** A plan another list can be merged into, against the read an urgent sheet takes the place of. */
function isPlanned(read: PlannedRead | ServedRead): read is PlannedRead {
  return 'pieces' in read;
}

/** A failure text: always tried, never throws. */
async function deliverSafely(deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>, text: string): Promise<void> {
  try {
    await deliver(text, 'photo_failed');
  } catch (error) {
    console.error('[whatsapp] could not send the failed-read text', describe(error));
  }
}
