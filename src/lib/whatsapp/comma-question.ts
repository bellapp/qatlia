/**
 * « 195 or 19,5? », asked before the plan of a sheet goes out (owner,
 * 25/12/2026). A comma written as two small strokes (« 19:5 ») is read 195 or
 * 198 by every affordable model; the site shows such a size in yellow
 * (src/lib/vision/doubts.ts), the bot asks: the person has the sheet at hand.
 *
 * One message per sheet, whatever the number of doubtful sizes. About 6 photos
 * in 10 have one, and most are right, so the plan never depends on an answer:
 *
 * 1. the plan is made, charged and saved as before (plan-answer.ts), only its
 *    send is held (commaHold);
 * 2. a tap or the right size typed sends it, made again when a size changes
 *    (handleCommaAnswer);
 * 3. no answer after COMMA_WAIT_MS: it goes as it was read, naming the sizes to
 *    check (sendUnansweredPlan, in a request of its own, photo-retry.ts). A
 *    later answer still corrects it, for nothing.
 *
 * One claim per read (claimPlan) keeps an answer and the end of the wait from
 * both sending the plan. Account mode only (migration 032).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReadPiece } from '@/lib/vision/read-cut-list';
import { lostCommaFields, type DoubtField } from '@/lib/vision/doubts';
import { linkedAccount } from '@/lib/whatsapp/account';
import { COMMA_COPY, PDF_COPY, commaButtons, parseCommaTap, type Lang, type MenuButton } from '@/lib/whatsapp/copy';
import { toLatinDigits } from '@/lib/whatsapp/digits';
import { drawingReply } from '@/lib/whatsapp/drawing-answer';
import { withNote } from '@/lib/whatsapp/follow-up';
import { newPhotoCode, plannedReadById, replanPhotoRead, type PhotoSummary, type PlannedRead } from '@/lib/whatsapp/photo-store';
import { summarizeCutList } from '@/lib/whatsapp/photo-summary';
import { accountLines, balanceOrNull, offerPlanButtons, planMessages, sendPlan, withAccountLines, type HeldPlan, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import { updateWhatsappProjectPanel, updateWhatsappProjectPiece } from '@/lib/whatsapp/project';
import type { PlanCard } from '@/lib/whatsapp/send';
import { lastBotKind, lastBotWamid, recordOutbound } from '@/lib/whatsapp/store';

/** How long the plan waits for the answer: time to look at the sheet, not to go and do something else. */
export const COMMA_WAIT_MS = 2 * 60 * 1000;
const LOOKUP_AGAIN_MS = 5_000;
/** The question, and « write the right size »: a size typed right under them is the answer. */
export const COMMA_QUESTION_KIND = 'comma_question';
export const COMMA_EDIT_KIND = 'comma_edit';
/** Never sent: which read the last question is about, in its wamid. */
export const COMMA_ABOUT_KIND = 'comma_about';
const ABOUT_PREFIX = 'claim:comma_about:';
/** How long a size typed after other messages can still answer the question. */
const LATE_ANSWER_MS = 24 * 60 * 60 * 1000;
/** A typed size this close (relative) to a doubtful one, or to its tenth, is about it. */
const NEAR = 0.1;
const FAR = 0.5;
/** A sheet in millimetres gives sizes over 1000. */
const MAX_SIZE = 4000;

type Deliver = (text: string, kind: PhotoMessageKind | typeof COMMA_EDIT_KIND) => Promise<boolean>;
type DeliverImage = (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
type OfferLogin = (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

export interface CommaDoubt {
  line: number;
  field: DoubtField;
  /** The size as it was read. */
  value: number;
}

export function commaDoubts(pieces: readonly ReadPiece[]): CommaDoubt[] {
  return lostCommaFields(pieces).flatMap((fields, line) => fields.map((field) => ({ line, field, value: pieces[line][field] })));
}

const tenth = (value: number) => Math.round(value) / 10;
const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** Words around a size that change nothing. */
const SIZE_FILLERS = new Set(['cm', 'سم', 'سنتيم', 'هي', 'هو', 'راه', 'راها', "c'est", 'cest']);
/** « 19 ونص », « 19 et demi ». */
const HALF = /(^|\s)(و\s?نص|نص|et demie?)(?=\s|$)/;
const NO = new Set(['لا', 'non', 'غالط', 'غالطة', 'غلط', 'خطأ', 'faux', 'fausse', 'ماشي', 'no']);

/**
 * What a message says of the size asked about: the size, given alone or almost
 * (« 19,5 », « 19:5 », « ١٩٫٥ », « هي 19.5 », « 19 ونص »); 'unclear' for a no, or a
 * number inside other words (« ماشي 198 », « 198 غالطة »): never guessed; null
 * for anything else. 1, 2 and 3 alone are the menu's.
 */
export function typedSize(text: string | null): number | 'unclear' | null {
  const line = toLatinDigits(text ?? '').toLowerCase().replace(/[’`]/g, "'").trim();
  if (!line || /^[123]$/.test(line) || /\d\s*[x×*/=]/.test(line)) return null;
  const numbers = line.match(/\d+(?:[.,:]\d+)?/g) ?? [];
  if (numbers.length > 1) return null;
  const number = numbers[0] ?? '';
  const half = number !== '' && HALF.test(line);
  const words = (half ? line.replace(HALF, ' ') : line)
    .replace(number, ' ')
    .split(/[\s،؟,.!?]+/)
    .filter((word) => /[a-zà-ÿ؀-ۿ]/.test(word) && !SIZE_FILLERS.has(word));
  if (number === '' || words.length > 0) {
    const says = number !== '' ? words.length <= 2 : words.length <= 4 && words.some((word) => NO.has(word));
    return says ? 'unclear' : null;
  }
  const size = Number(number.replace(/[,:]/, '.')) + (half && Number.isInteger(Number(number)) ? 0.5 : 0);
  return size > 0 && size <= MAX_SIZE ? size : null;
}

/**
 * The doubtful size a typed one is about: the closest, itself or its tenth
 * (19,5 for a 198 read on « 19:5 »). Null when it is about none: `within` is
 * the farthest accepted, a share of the size.
 */
export function doubtFor(doubts: readonly CommaDoubt[], size: number, within: number): CommaDoubt | null {
  const gap = (doubt: CommaDoubt) => Math.min(...[doubt.value, tenth(doubt.value)].map((v) => Math.abs(v - size) / v));
  const [closest] = [...doubts].sort((a, b) => gap(a) - gap(b));
  return closest && gap(closest) <= within ? closest : null;
}

/** True for the one caller that sends the held plan: the answer, or the end of the wait. */
async function claimPlan(db: SupabaseClient, waId: string, readId: string): Promise<boolean> {
  return recordOutbound(db, { waId, wamid: `claim:comma_plan:${readId}`, direction: 'bot', kind: 'comma_plan_claim', body: null });
}

async function noteAbout(db: SupabaseClient, waId: string, readId: string, at: number): Promise<void> {
  await recordOutbound(db, { waId, wamid: `${ABOUT_PREFIX}${readId}:${at}`, direction: 'bot', kind: COMMA_ABOUT_KIND, body: null });
}

/**
 * Asks about the doubtful sizes of a plan just made: true when the question
 * went out and the wait began, so the plan is not sent now. False in any other
 * case: the plan goes at once, as before.
 */
export function commaHold(input: {
  db: SupabaseClient;
  waId: string;
  lang: Lang;
  /** Sends the question (COMMA_QUESTION_KIND) with its buttons. */
  ask: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
  /** Starts sendUnansweredPlan in a request of its own; true when it started. */
  startWait: (plan: { readId: string; code: string }) => Promise<boolean>;
}): (plan: HeldPlan) => Promise<boolean> {
  const { db, waId, lang } = input;
  return async ({ readId, code, pieces }) => {
    const doubts = commaDoubts(pieces);
    if (doubts.length === 0) return false;
    try {
      // Before the question: the last thing the bot said must stay the question.
      await noteAbout(db, waId, readId, Date.now());
      const lines = Array.from(new Set(doubts.map((doubt) => doubt.line))).map((line) => pieces[line]);
      const values = doubts.map((doubt) => doubt.value);
      if (!(await input.ask(COMMA_COPY.question(lang, lines, values), commaButtons(lang, readId, values)))) return false;
      if (await input.startWait({ readId, code })) return true;
      // Nothing would send the plan without an answer: it goes now.
      await claimPlan(db, waId, readId);
    } catch (error) {
      console.error('[whatsapp] comma question failed, the plan goes at once', describe(error));
    }
    return false;
  };
}

interface Send {
  db: SupabaseClient;
  waId: string;
  lang: Lang;
  deliver: Deliver;
  deliverImage?: DeliverImage;
  offerLogin?: OfferLogin;
}

/** The plan of a held read, with what an account's plan always carries (plan-answer.ts). */
async function sendHeldPlan(to: Send, read: PlannedRead, note?: string): Promise<void> {
  const { db, waId, lang } = to;
  let userId: string | null = null;
  try {
    userId = await linkedAccount(db, waId);
  } catch (error) {
    console.error('[whatsapp] held plan: account lookup failed', describe(error));
  }
  const lines = accountLines(lang, read.summary.newAccount === true, userId ? await balanceOrNull(db, userId) : null);
  const messages = withAccountLines(planMessages(lang, read.summary, read.pieces, read.code), lines);
  await sendPlan(note ? withNote(messages, note) : messages, to.deliver, to.deliverImage);
  await offerPlanButtons(to.offerLogin, lang, { readId: read.id, planned: true });
}

/** The same read with this size corrected, planned and stored; null when it changed meanwhile, or nothing fits. */
async function correct(db: SupabaseClient, read: PlannedRead, doubt: CommaDoubt, size: number): Promise<PlannedRead | null> {
  const pieces = read.pieces.map((piece, i) => (i === doubt.line ? { ...piece, [doubt.field]: size } : piece));
  const plan = summarizeCutList(pieces, read.stated);
  if (plan.sheetsUsed === 0) return null;
  const summary: PhotoSummary = { ...plan, ...(read.summary.newAccount ? { newAccount: true as const } : {}) };
  const code = newPhotoCode();
  if (!(await replanPhotoRead(db, read.id, { previousCode: read.code, code, sheet: read.stated, summary, pieces }))) return null;
  // The account's project follows, free; both never throw.
  await updateWhatsappProjectPanel(db, read.id, { pieces, sheet: summary.sheet, code });
  await updateWhatsappProjectPiece(db, read.id, doubt.line, pieces[doubt.line]);
  return { ...read, pieces, summary, code, panel: summary.sheet };
}

/**
 * A tap under the question, or the right size typed: 'none' when the message is
 * neither (it is then routed as usual). Reads nothing for an ordinary message.
 */
export async function handleCommaAnswer(input: Send & { text: string | null; now: Date }): Promise<'handled' | 'none'> {
  const { db, waId, lang, text, now, deliver } = input;
  const tap = parseCommaTap(text);
  const typed = tap ? null : typedSize(text);
  const yes = !tap && typed === null && drawingReply(text) === 'yes';
  if (!tap && typed === null && !yes) return 'none';

  const askSize = async (readId: string): Promise<'handled'> => {
    await noteAbout(db, waId, readId, now.getTime());
    await deliver(COMMA_COPY.edit[lang], COMMA_EDIT_KIND);
    return 'handled';
  };

  let claimed = false;
  let read: PlannedRead | null = null;
  try {
    let readId = tap?.readId ?? null;
    let last: string | null = null;
    let under = true;
    if (!readId) {
      last = await lastBotKind(db, waId);
      under = last === COMMA_QUESTION_KIND || (last === COMMA_EDIT_KIND && typed !== null);
      // Under the plan sent since: only a size with its comma (« 18 » may be a thickness).
      const late = typeof typed === 'number' && !Number.isInteger(typed) && (last === 'photo_result' || last === 'login_offer');
      if (!under && !late) return 'none';
      const about = await lastBotWamid(db, waId, COMMA_ABOUT_KIND, new Date(now.getTime() - LATE_ANSWER_MS));
      readId = about?.startsWith(ABOUT_PREFIX) ? about.slice(ABOUT_PREFIX.length).split(':')[0] : null;
      if (!readId) return 'none';
    }
    read = await plannedReadById(db, waId, readId, now);
    if (!read) {
      if (!tap) return 'none';
      await deliver(PDF_COPY.gone[lang], 'photo_failed');
      return 'handled';
    }

    if (tap?.answer === 'edit' || typed === 'unclear') return await askSize(readId);

    const doubts = commaDoubts(read.pieces);
    let doubt: CommaDoubt | null = null;
    let size = 0;
    if (tap && typeof tap.answer === 'object') {
      const { from, to } = tap.answer;
      doubt = doubts.find((d) => same(d.value, from)) ?? null;
      size = to;
    } else if (typeof typed === 'number') {
      size = typed;
      // « Write the right size », for the only doubtful one: whatever was typed is that size.
      doubt = last === COMMA_EDIT_KIND && doubts.length === 1 ? doubts[0] : doubtFor(doubts, size, under ? FAR : NEAR);
      if (!doubt) return under && doubts.length > 0 ? await askSize(readId) : 'none';
    }

    claimed = await claimPlan(db, waId, readId);
    if (doubt && !same(doubt.value, size)) {
      let fixed = await correct(db, read, doubt, size);
      if (!fixed) {
        // Changed meanwhile: by the same answer given twice (its plan is on the
        // way), or a panel typed: once more on what is stored now.
        read = (await plannedReadById(db, waId, readId, now)) ?? read;
        if (same(read.pieces[doubt.line]?.[doubt.field] ?? 0, size)) return 'handled';
        fixed = await correct(db, read, doubt, size);
      }
      if (fixed) {
        console.log('[whatsapp] size corrected after the comma question');
        await sendHeldPlan(input, fixed, COMMA_COPY.fixed(lang, doubt.value, size));
        return 'handled';
      }
      console.error('[whatsapp] comma answer: the plan could not be made again');
    }
    // Right as it was read (or corrected already): the plan, unless it went out.
    if (claimed) await sendHeldPlan(input, read);
    else await deliver(COMMA_COPY.above[lang], 'photo_already');
    return 'handled';
  } catch (error) {
    console.error('[whatsapp] comma answer failed', describe(error));
    // The wait will not send it any more: never silence.
    if (claimed && read) {
      await sendHeldPlan(input, read).catch((failure: unknown) => console.error('[whatsapp] held plan not sent', describe(failure)));
      return 'handled';
    }
    return 'none';
  }
}

/**
 * The end of the wait: the plan as it was read, with the sizes to check. Nothing
 * when it was answered, or made again on another panel meanwhile (`code`): that
 * plan went out. It was charged: a lookup that fails is tried again, and a claim
 * that cannot be written sends it, twice rather than never.
 */
export async function sendUnansweredPlan(
  input: Send & { readId: string; code: string; now?: () => Date; sleep?: (ms: number) => Promise<void> },
): Promise<'sent' | 'silent'> {
  const { db, waId, lang, readId, code } = input;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  await sleep(COMMA_WAIT_MS);
  const lookup = () => plannedReadById(db, waId, readId, (input.now ?? (() => new Date()))());
  const read = await lookup().catch(async (error: unknown) => {
    console.error('[whatsapp] held plan lookup failed, tried again', describe(error));
    await sleep(LOOKUP_AGAIN_MS);
    return lookup();
  });
  if (!read || read.code !== code) return 'silent';
  const mine = await claimPlan(db, waId, readId).catch((error: unknown) => {
    console.error('[whatsapp] held plan claim failed, the plan goes', describe(error));
    return true;
  });
  if (!mine) return 'silent';
  await sendHeldPlan(input, read, COMMA_COPY.unanswered(lang, commaDoubts(read.pieces).map((doubt) => doubt.value)));
  return 'sent';
}
