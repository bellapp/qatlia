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
 *
 * Outcomes for the webhook:
 * - 'handled': this flow sent its answer;
 * - 'silent': nothing to send (another read of this number is still running
 *   after the wait, or the "already read" answer went out minutes ago). A
 *   photo whose read is still running is marked as waiting: the read says,
 *   after its plan, that the plan is of one photo;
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
import { failPhotoRead, latestPhotoRead, reservePhotoRead, type Reservation } from '@/lib/whatsapp/photo-store';
import { MAX_FOLLOW_UPS, applyFollowUp, claimFollowUp, followUpRead } from '@/lib/whatsapp/follow-up';
import { waitForPhotoRead, type ReadWait } from '@/lib/whatsapp/read-wait';
import { fetchMediaDataUrl } from '@/lib/whatsapp/media';
import { isExampleSheetMedia, looksLikeExampleSheet } from '@/lib/whatsapp/example-sheet';
import { classifyImage, readCutList, type ReadPiece, type ReadSheet } from '@/lib/vision/read-cut-list';
import { PROPOSAL_MAX_CHARS, piecesFromCarcasses, proposalText, usableCarcasses } from '@/lib/whatsapp/drawing-pieces';
import { photoLink } from '@/lib/whatsapp/photo-summary';
import { MAX_BOT_PIECES, planAndAnswer, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import type { PlanCard } from '@/lib/whatsapp/send';
import { countBotMessages, panelTextsSince, recordOutbound } from '@/lib/whatsapp/store';
import { panelSizeInMessage } from '@/lib/whatsapp/panel-change';
import { panelSizeAlone } from '@/lib/whatsapp/router';
import { mightBePanel, type AskPanel } from '@/lib/whatsapp/panel-size';

export type PhotoOutcome = 'handled' | 'hint' | 'silent';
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

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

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
   * on our side asks for the pieces typed (PHOTO_COPY.ourFault).
   */
  scheduleRetry?: () => Promise<boolean>;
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
}): Promise<PhotoOutcome> {
  const { db, config, event, lang, now, deliver, deliverImage } = input;
  const retry = input.retry === true;
  const clock = input.clock ?? Date.now;
  const started = clock();
  if (!event.mediaId) return 'hint';
  const mediaId = event.mediaId;
  // The bot's own example sent back as it is: no read, the free read stays theirs.
  if (!retry && isExampleSheetMedia(event.mediaSha256)) {
    await deliverSafely(deliver, await exampleAnswer(db, event.waId, lang, now));
    return 'handled';
  }

  /** Null when the reservation itself failed. */
  const reserve = async (): Promise<Reservation | null> => {
    try {
      return await reservePhotoRead(db, event.waId, now, config.photoDailyCap);
    } catch (error) {
      console.error('[whatsapp] photo reservation failed', describe(error));
      return null;
    }
  };
  let reservation: Reservation;
  const first = await reserve();
  if (first) reservation = first;
  else if (!retry) return 'hint';
  else reservation = { status: 'unavailable' };

  if (retry && reservation.status !== 'reserved') {
    // Another photo of this number is being read or was read: its answer covers this one.
    if (reservation.status === 'busy' || reservation.status === 'already') return 'silent';
    await deliverSafely(deliver, PHOTO_COPY.ourFault[lang]);
    return 'handled';
  }
  if (reservation.status === 'busy') {
    // A photo sent with another one (marwa_mira, 15/12/2026: two photos 9 s
    // apart, the second the rest of the first): once that one is read, this
    // one completes its plan (follow-up.ts), or takes the read it left free.
    // Still running after the wait, as before: marked, and the read says after
    // its plan that it is of one photo.
    const wait = await (input.waitForRead ?? waitForPhotoRead)(db, event.waId, now);
    const after = wait === 'running' ? null : await reserve();
    if (!after || after.status === 'busy') {
      await markWaiting(db, event);
      return 'silent';
    }
    reservation = after;
  }
  if (reservation.status === 'already') {
    // Soon after its plan: the sheet corrected, or its rest (follow-up.ts).
    const merged = await followUpPhoto({ db, config, waId: event.waId, mediaId, lang, now, deliver, deliverImage, clock, started });
    if (merged) return merged;
    if (!(await claimAlready(db, event.waId, now))) return 'silent';
    const link = reservation.code ? photoLink(reservation.code) : null;
    const text = (await toldAlreadyToday(db, event.waId, now))
      ? PHOTO_COPY.alreadyAgain[lang]
      : PHOTO_COPY.already(lang, link, reservation.typed === true);
    await deliver(text, 'photo_already');
    return 'handled';
  }
  if (reservation.status !== 'reserved') return 'hint';

  const readId = reservation.id;
  // The read again: "je lis" (then "je la relis") went out with the first read.
  let announced = retry;
  let failed = false;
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
    await deliverSafely(deliver, restarted ? PHOTO_COPY.retrying[lang] : PHOTO_COPY.ourFault[lang]);
    return 'handled';
  };

  const readTimeoutMs = retry ? RETRY_READ_TIMEOUT_MS : READ_TIMEOUT_MS;
  const readDeadlineMs = retry ? RETRY_READ_DEADLINE_MS : READ_DEADLINE_MS;

  let read: { pieces: ReadPiece[]; sheet: ReadSheet | null };
  try {
    if (!retry) {
      await deliver(PHOTO_COPY.reading[lang], 'photo_reading');
      announced = true;
    }

    const media = await fetchMediaDataUrl(config, event.mediaId);
    if (!media.ok) {
      found = { media: { reason: media.reason, ...(media.status !== undefined ? { status: media.status } : {}) } };
      const reason = `media ${media.reason} ${media.status ?? ''}`.trim();
      const photoRefused = media.reason === 'too_large' || media.reason === 'bad_type';
      return photoRefused ? await fail(reason) : await failOurs(reason);
    }

    // Never 0: that would mean no deadline.
    const timeoutMs = Math.max(1_000, Math.min(readTimeoutMs, readDeadlineMs - (clock() - started)));
    // A low reasoning effort: the reasoning counts against the tokens, and the time (read-cut-list.ts).
    const answer = await readCutList(media.dataUrl, { readPanel: true, timeoutMs, diagnose: true, reasoningEffort: 'low' });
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
        const example = kind === 'other' && deliverExample ? () => deliverExample(PHOTO_COPY.otherExample[lang]) : undefined;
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
  } catch (error) {
    console.error('[whatsapp] photo read threw', describe(error));
    return await failOurs('threw');
  }

  // A panel the prospect typed or said around the photo outranks the one read on the sheet.
  const typed = await typedPanel(db, event.waId, input.photosSince ?? now, input.askPanel);
  if (typed) read = { ...read, sheet: typed };

  const outcome = await planAndAnswer({ db, readId, read, lang, now, deliver, deliverImage, fail });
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
 * on, read back from that message: the prospect was told so.
 */
export async function typedPanel(
  db: SupabaseClient,
  waId: string,
  photoAt: Date,
  askModel?: AskPanel,
): Promise<ReadSheet | null> {
  try {
    const texts = await panelTextsSince(db, waId, new Date(photoAt.getTime() - TYPED_PANEL_WINDOW_MS));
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
 * the « already read » answer, as before. Once « je lis » went out it always
 * answers: the new plan, or that the plan stays as it is, with its link. The
 * number's read is never failed nor freed from here.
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
  /** When this photo's handling began, on `clock`: the read gets what is left of READ_DEADLINE_MS. */
  started: number;
}): Promise<PhotoOutcome | null> {
  const { db, config, waId, lang, now, deliver, deliverImage, clock, started } = input;
  const open = await followUpRead(db, waId, now);
  if (!open) return null;
  let slot = 0;
  try {
    slot = await claimFollowUp(db, waId, open.id);
  } catch (error) {
    console.error('[whatsapp] follow-up claim failed', describe(error));
  }
  if (slot === 0) return null;

  const link = photoLink(open.code);
  const planStays = async (reason: string): Promise<PhotoOutcome> => {
    console.log('[whatsapp] photo after the plan not merged', reason);
    await deliverSafely(deliver, PHOTO_COPY.followUpFailed(lang, link, slot < MAX_FOLLOW_UPS));
    return 'handled';
  };

  try {
    await deliver(PHOTO_COPY.reading[lang], 'photo_reading');
    const media = await fetchMediaDataUrl(config, input.mediaId);
    if (!media.ok) return await planStays(`media ${media.reason} ${media.status ?? ''}`.trim());
    // Never 0: that would mean no deadline.
    const timeoutMs = Math.max(1_000, Math.min(READ_TIMEOUT_MS, READ_DEADLINE_MS - (clock() - started)));
    const answer = await readCutList(media.dataUrl, { readPanel: true, timeoutMs, diagnose: true, reasoningEffort: 'low' });
    if (answer.status !== 'ok') return await planStays(`read ${answer.status}`);
    if (looksLikeExampleSheet(answer.pieces)) {
      await deliverSafely(deliver, PHOTO_COPY.exampleAfterPlan(lang, link));
      return 'handled';
    }
    const outcome = await applyFollowUp({ db, waId, now, lang, read: open, pieces: answer.pieces, sheet: answer.sheet, deliver, deliverImage });
    if (outcome.status === 'handled') return 'handled';
    if (outcome.status === 'too_big') {
      await deliverSafely(deliver, PHOTO_COPY.tooBig(lang, outcome.pieceCount));
      return 'handled';
    }
    return await planStays(outcome.status);
  } catch (error) {
    console.error('[whatsapp] photo after the plan threw', describe(error));
    return await planStays('threw');
  }
}

/** A failure text: always tried, never throws. */
async function deliverSafely(deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>, text: string): Promise<void> {
  try {
    await deliver(text, 'photo_failed');
  } catch (error) {
    console.error('[whatsapp] could not send the failed-read text', describe(error));
  }
}
