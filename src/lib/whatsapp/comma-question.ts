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
 *
 * What the first day showed (25-26/12/2026), each with its test:
 * - « ok » to « I am reading your sheet », in the second the question went
 *   out, was taken as « it is right » (Jamal CHERKAOUI): TOO_SOON_MS;
 * - his « 231 », typed after the plan, went to the assistant: for
 *   STILL_ABOUT_MS a size typed alone is about the question, whatever the bot
 *   said since;
 * - « all right » then « one is wrong » (Ouahibi Jalal): the plan of the first
 *   tap landed under « write the right size », and a whole number was no longer
 *   taken: the note of that ask says so (`edit`);
 * - a voice note in answer to « write the right size » went to the assistant
 *   (champions soualem de boxe): handleCommaVoice.
 *
 * And 29/12/2026, when only the « ✅ » taps were understood (3 of 8):
 * - « 174*40 », the line written back, was planned as a list of one piece,
 *   charged (Rachid, twice): typedLine;
 * - « اه صحاح », after the assistant had answered something else (Rachid):
 *   saysRight, while the plan is still held (stillHeld);
 * - a voice note under the question (جواد العماري): `spoken`;
 * - « one is wrong », of five, then « write the right size » without saying
 *   which, then the photo sent again and silence (Hermano Madira): askSize
 *   offers the lines, commaRemind asks again.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReadPiece } from '@/lib/vision/read-cut-list';
import { lostCommaFields, type DoubtField } from '@/lib/vision/doubts';
import { linkedAccount } from '@/lib/whatsapp/account';
import {
  COMMA_COPY,
  PDF_COPY,
  commaButtons,
  commaChoices,
  editOneButtons,
  parseCommaTap,
  parseSpot,
  spotText,
  type Lang,
  type MenuButton,
  type SizeSpot,
} from '@/lib/whatsapp/copy';
import { toLatinDigits } from '@/lib/whatsapp/digits';
import { drawingReply } from '@/lib/whatsapp/drawing-answer';
import { withNote } from '@/lib/whatsapp/follow-up';
import { readPanelSize } from '@/lib/whatsapp/panel-size';
import { newPhotoCode, plannedReadById, replanPhotoRead, type PhotoSummary, type PlannedRead } from '@/lib/whatsapp/photo-store';
import { summarizeCutList } from '@/lib/whatsapp/photo-summary';
import { accountLines, balanceOrNull, offerPlanButtons, planMessages, sendPlan, withAccountLines, type HeldPlan, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import { updateWhatsappProjectPanel, updateWhatsappProjectPiece } from '@/lib/whatsapp/project';
import type { PlanCard } from '@/lib/whatsapp/send';
import { lastBotKind, lastBotWamid, recordOutbound } from '@/lib/whatsapp/store';

/** How long the plan waits for the answer: time to look at the sheet, not to go and do something else. */
export const COMMA_WAIT_MS = 2 * 60 * 1000;
/**
 * « ✏️ » tapped during the wait: this much longer for the size to be written.
 * Both waits and the send fit in the request that holds them (photo-retry: 300 s).
 */
export const COMMA_EDIT_WAIT_MS = 90 * 1000;
const LOOKUP_AGAIN_MS = 5_000;
/** The question, and « write the right size »: a size typed right under them is the answer. */
export const COMMA_QUESTION_KIND = 'comma_question';
export const COMMA_EDIT_KIND = 'comma_edit';
/** « Write it, do not say it », to a voice note under « write the right size »: once, a second one is heard as usual. */
export const COMMA_EDIT_VOICE_KIND = 'comma_edit_voice';
/** Never sent: which read the last question is about, when, and whether it was « write the right size », in its wamid. */
export const COMMA_ABOUT_KIND = 'comma_about';
const ABOUT_PREFIX = 'claim:comma_about:';
/** How long a size typed after other messages can still answer the question. */
const LATE_ANSWER_MS = 24 * 60 * 60 * 1000;
/**
 * How long a size typed alone is about the question or « write the right
 * size », whatever the bot said since (the plan, most often).
 */
const STILL_ABOUT_MS = 10 * 60 * 1000;
/** A yes typed this soon after the question was written before it could be read: it answers what came before. */
const TOO_SOON_MS = 5_000;
/** A plan is held no longer than this after the last ask: both waits, and the time to send. Later, something went wrong. */
const HELD_MAX_MS = COMMA_WAIT_MS + COMMA_EDIT_WAIT_MS + 30_000;
/** A typed size this close (relative) to a doubtful one, or to its tenth, is about it. */
const NEAR = 0.1;
const FAR = 0.5;
/** A sheet in millimetres gives sizes over 1000. */
const MAX_SIZE = 4000;

type Deliver = (text: string, kind: PhotoMessageKind | typeof COMMA_EDIT_KIND | typeof COMMA_EDIT_VOICE_KIND) => Promise<boolean>;
type DeliverImage = (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
type OfferLogin = (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
/** Sends a text with its choices: buttons, or a list above three (deliver.ts). */
type AskChoice = (text: string, buttons: readonly MenuButton[], kind: typeof COMMA_QUESTION_KIND | typeof COMMA_EDIT_KIND) => Promise<boolean>;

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

const plain = (text: string | null): string => toLatinDigits(text ?? '').toLowerCase().replace(/[’`]/g, "'");
const wordsOf = (line: string): string[] => line.split(/[^a-zà-ÿء-يً-ْٱ-ۓ0-9']+/).filter((word) => /[a-zà-ÿء-ي]/.test(word));
const saysNo = (text: string | null): boolean => wordsOf(plain(text)).some((word) => NO.has(word));

const NUMBER = /\d+(?:[.,:]\d+)?/g;
const LINE = /(\d+(?:[.,:]\d+)?)\s*(?:[x×*/]|على|في|ف|sur|par)\s*(\d+(?:[.,:]\d+)?)/;
/** More words than this around a line, and it is about something else. */
const LINE_WORDS_MAX = 6;

/**
 * Two sizes and no third number (« 174*40 », « را قلت ليك 174*40 », « 174 على
 * 40 »): the line asked about, written back, when it is on the sheet
 * (lineChanges). Null for a whole panel's sizes (panel-change.ts) and for a
 * piece with its count, a list like any other.
 */
export function typedLine(text: string | null): [number, number] | null {
  const line = plain(text);
  const found = LINE.exec(line);
  if (!found || (line.match(NUMBER) ?? []).length !== 2 || wordsOf(line).length > LINE_WORDS_MAX) return null;
  if (readPanelSize(line, 'sentence')) return null;
  const [a, b] = [found[1], found[2]].map((number) => Number(number.replace(/[,:]/, '.')));
  return a > 0 && b > 0 && a <= MAX_SIZE && b <= MAX_SIZE ? [a, b] : null;
}

/** « Right », said of the sizes: it answers the question whatever was said since. */
const RIGHT = new Set([
  'صحيح', 'صحيحه', 'صحيحين', 'صحاح', 'مضبوط', 'مضبوطه', 'مضبوطين', 'نيشان',
  'juste', 'justes', 'exact', 'exactes', 'exacts', 'correct', 'correctes', 's7i7', 's7a7', 'sahih',
]);
/** A plain yes: it may say yes to anything, so it counts right under the question only. */
const PLAIN_YES = new Set([
  'نعم', 'ايه', 'اه', 'ايوا', 'ايوه', 'واخا', 'مزيان', 'تمام', 'صافي', 'وي', 'oui', 'ok', 'okay', 'yes', 'ah', 'iyeh', 'wakha',
]);
/** Words around them that change nothing. */
const YES_FILLERS = new Set([
  'خويا', 'راه', 'را', 'راها', 'راهم', 'هي', 'هو', 'هوما', 'هما', 'كلشي', 'كاملين', 'كلهم', 'هاد', 'هادو', 'هادوك', 'والله',
  'القياس', 'القياسات', 'قياس', 'قياسات', 'العبار', 'السطر', 'السلام', 'سلام', 'عليكم', 'شكرا',
  'tout', 'toutes', 'tous', 'est', 'sont', "c'est", 'cest', 'elles', 'elle', 'les', 'la', 'mesure', 'mesures', 'bonjour', 'merci', 'khoya', 'rah',
]);

/**
 * A message that only says the sizes are right (« اه صحاح », « كلشي صحيح
 * خويا »): 'right' when it says so, 'yes' for a bare yes; null as soon as one
 * word says anything else, a question or a « but » included.
 */
export function saysRight(text: string | null): 'right' | 'yes' | null {
  const line = plain(text).replace(/[ً-ْ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
  // A question, or a number (the digits of « s7i7 » are letters).
  if (/[؟?]|(^|[^a-z\d])\d/.test(line)) return null;
  const words = wordsOf(line).filter((word) => !YES_FILLERS.has(word));
  if (words.length === 0 || !words.every((word) => RIGHT.has(word) || PLAIN_YES.has(word))) return null;
  return words.some((word) => RIGHT.has(word)) ? 'right' : 'yes';
}

interface Change {
  doubt: CommaDoubt;
  size: number;
}

/**
 * What a line written back says of the doubtful sizes: its other side is on
 * the sheet, and the doubtful one is the size as it was read, its tenth, or
 * close (`within`). `chosen`: the size said wrong, whatever it becomes. Null
 * when no line asked about is that one.
 */
export function lineChanges(
  pieces: readonly ReadPiece[],
  doubts: readonly CommaDoubt[],
  line: readonly [number, number],
  within: number,
  chosen: CommaDoubt | null = null,
): Change[] | null {
  const ways = [line, [line[1], line[0]] as const].map(([height, width]) => ({ height, width }));
  const otherSide = (doubt: CommaDoubt): DoubtField => (doubt.field === 'height' ? 'width' : 'height');
  const onLine = (doubt: CommaDoubt, way: Record<DoubtField, number>) => same(pieces[doubt.line][otherSide(doubt)], way[otherSide(doubt)]);
  for (const way of ways) if (chosen && onLine(chosen, way)) return [{ doubt: chosen, size: way[chosen.field] }];
  for (const way of ways) {
    for (const field of ['height', 'width'] as const) {
      const doubt = doubtFor(doubts.filter((d) => d.field === field && onLine(d, way)), way[field], within);
      if (doubt) return [{ doubt, size: way[field] }];
    }
  }
  // Both sizes of the line are in doubt, and both changed.
  for (const way of ways) {
    for (const height of doubts.filter((d) => d.field === 'height')) {
      const width = doubts.find((d) => d.line === height.line && d.field === 'width');
      if (!width || !doubtFor([height], way.height, NEAR) || !doubtFor([width], way.width, NEAR)) continue;
      return [{ doubt: height, size: way.height }, { doubt: width, size: way.width }];
    }
  }
  return null;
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

const PLAN_CLAIM_KIND = 'comma_plan_claim';
const planClaim = (readId: string) => `claim:comma_plan:${readId}`;

/** True for the one caller that sends the held plan: the answer, or the end of the wait. */
async function claimPlan(db: SupabaseClient, waId: string, readId: string): Promise<boolean> {
  return recordOutbound(db, { waId, wamid: planClaim(readId), direction: 'bot', kind: PLAN_CLAIM_KIND, body: null });
}

/**
 * Whether the plan asked about still waits: nobody claimed it, and no plan went
 * out since the ask (a panel typed meanwhile sends it without a claim,
 * panel-change.ts).
 */
async function stillHeld(db: SupabaseClient, waId: string, about: AboutNote, now: Date): Promise<boolean> {
  if (now.getTime() - about.at > HELD_MAX_MS) return false;
  const since = new Date(about.at);
  if ((await lastBotWamid(db, waId, 'photo_result', since)) !== null) return false;
  return (await lastBotWamid(db, waId, PLAN_CLAIM_KIND, since)) !== planClaim(about.readId);
}

/** `edit`: the note of « write the right size », not of the question; `spot`: of this one, chosen. */
async function noteAbout(db: SupabaseClient, waId: string, readId: string, at: number, edit = false, spot: SizeSpot | null = null): Promise<void> {
  const wamid = `${ABOUT_PREFIX}${readId}:${at}${edit ? ':edit' : ''}${edit && spot ? `:${spotText(spot)}` : ''}`;
  await recordOutbound(db, { waId, wamid, direction: 'bot', kind: COMMA_ABOUT_KIND, body: null });
}

interface AboutNote {
  readId: string;
  /** When it was asked, in ms; 0 when the note does not say. */
  at: number;
  edit: boolean;
  /** The size said wrong, once chosen. */
  spot: SizeSpot | null;
}

/** The last thing asked of this number about a size, in the last LATE_ANSWER_MS. */
async function lastAbout(db: SupabaseClient, waId: string, now: Date): Promise<AboutNote | null> {
  const wamid = await lastBotWamid(db, waId, COMMA_ABOUT_KIND, new Date(now.getTime() - LATE_ANSWER_MS));
  if (!wamid?.startsWith(ABOUT_PREFIX)) return null;
  const [readId, at, flag, spot] = wamid.slice(ABOUT_PREFIX.length).split(':');
  return readId ? { readId, at: Number(at) || 0, edit: flag === 'edit', spot: parseSpot(spot) } : null;
}

/** The question about these doubtful sizes: its text and its buttons. */
function questionFor(lang: Lang, readId: string, pieces: readonly ReadPiece[], doubts: readonly CommaDoubt[]): { text: string; buttons: MenuButton[] } {
  const lines = Array.from(new Set(doubts.map((doubt) => doubt.line))).map((line) => pieces[line]);
  const values = doubts.map((doubt) => doubt.value);
  return { text: COMMA_COPY.question(lang, lines, values), buttons: commaButtons(lang, readId, values) };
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
      const { text, buttons } = questionFor(lang, readId, pieces, doubts);
      if (!(await input.ask(text, buttons))) return false;
      if (await input.startWait({ readId, code })) return true;
      // Nothing would send the plan without an answer: it goes now.
      await claimPlan(db, waId, readId);
    } catch (error) {
      console.error('[whatsapp] comma question failed, the plan goes at once', describe(error));
    }
    return false;
  };
}

/**
 * The same photo sent again while its plan waits for the answer (Hermano
 * Madira, 29/12/2026 11:34: « one is wrong », then the photo again, « this
 * one », and nothing for 2 minutes 30): said, and asked again; after « one is
 * wrong », which one. True when the plan is held: nothing else goes, and the
 * wait already begun still sends it. A photo that came before the question was
 * asked (two of the same sheet, 7 s apart) asks nothing more. A failure counts
 * as not held: the answer of before.
 */
export function commaRemind(input: {
  db: SupabaseClient;
  waId: string;
  lang: Lang;
  askChoice: AskChoice;
}): (plan: HeldPlan, photoAt: Date) => Promise<boolean> {
  const { db, waId, lang, askChoice } = input;
  return async ({ readId, pieces }, photoAt) => {
    try {
      const now = new Date(Math.max(Date.now(), photoAt.getTime()));
      const about = await lastAbout(db, waId, now);
      if (!about || about.readId !== readId || !(await stillHeld(db, waId, about, now))) return false;
      if (photoAt.getTime() <= about.at) return true;
      const doubts = commaDoubts(pieces);
      if (doubts.length === 0) return false;
      // Still « one is wrong » when it was said: the plan waits longer (sendUnansweredPlan).
      await noteAbout(db, waId, readId, now.getTime(), about.edit);
      const again = (text: string) => `${COMMA_COPY.sameSheet[lang]}\n\n${text}`;
      if (about.edit && doubts.length > 1 && (await askChoice(again(COMMA_COPY.which[lang]), commaChoices(lang, readId, pieces, doubts), COMMA_EDIT_KIND))) return true;
      // The question itself, also when the list could not go: never silence.
      const { text, buttons } = questionFor(lang, readId, pieces, doubts);
      await askChoice(again(text), buttons, COMMA_QUESTION_KIND);
      return true;
    } catch (error) {
      console.error('[whatsapp] same sheet during the question: not asked again', describe(error));
      return false;
    }
  };
}

interface Send {
  db: SupabaseClient;
  waId: string;
  lang: Lang;
  deliver: Deliver;
  deliverImage?: DeliverImage;
  offerLogin?: OfferLogin;
  /** « Which one is wrong? » with the lines to choose from; without it, or when it cannot go, « write the right size ». */
  askChoice?: AskChoice;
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

/** The same read with these sizes (of one line) corrected, planned and stored; null when it changed meanwhile, or nothing fits. */
async function correct(db: SupabaseClient, read: PlannedRead, changes: readonly Change[]): Promise<PlannedRead | null> {
  const { line } = changes[0].doubt;
  const sizes = Object.fromEntries(changes.map(({ doubt, size }) => [doubt.field, size]));
  const pieces = read.pieces.map((piece, i) => (i === line ? { ...piece, ...sizes } : piece));
  const plan = summarizeCutList(pieces, read.stated);
  if (plan.sheetsUsed === 0) return null;
  const summary: PhotoSummary = { ...plan, ...(read.summary.newAccount ? { newAccount: true as const } : {}) };
  const code = newPhotoCode();
  if (!(await replanPhotoRead(db, read.id, { previousCode: read.code, code, sheet: read.stated, summary, pieces }))) return null;
  // The account's project follows, free; both never throw.
  await updateWhatsappProjectPanel(db, read.id, { pieces, sheet: summary.sheet, code });
  await updateWhatsappProjectPiece(db, read.id, line, pieces[line]);
  return { ...read, pieces, summary, code, panel: summary.sheet };
}

/**
 * How far a size typed without a tap may be from the doubtful one it corrects:
 * - `under`: right under the question or « write the right size »: up to FAR,
 *   and the size is asked again when none fits;
 * - `edit`: « write the right size » was asked in the last STILL_ABOUT_MS and
 *   the bot spoke since (the plan of an earlier tap): up to FAR;
 * - `near`: a size with its comma, under the plan sent since (« 18 » may be a
 *   thickness) or in the last STILL_ABOUT_MS: up to NEAR;
 * - `exact`: a whole number in the last STILL_ABOUT_MS: only the size as it was
 *   read, what the first button says.
 */
type Reach = 'under' | 'edit' | 'near' | 'exact';

/**
 * A tap under the question, the right size typed, the line written back, or
 * « they are right »: 'none' when the message is none of them (it is then
 * routed as usual). Reads nothing for an ordinary message.
 *
 * `spoken`: the text is what a voice note says. It can say yes, or no; a size
 * is never taken from it, only asked again in writing.
 */
export async function handleCommaAnswer(input: Send & { text: string | null; now: Date; spoken?: boolean }): Promise<'handled' | 'none'> {
  const { db, waId, lang, text, now, deliver } = input;
  const spoken = input.spoken === true;
  const tap = spoken ? null : parseCommaTap(text);
  const typed = tap ? null : typedSize(text);
  const line = tap || typed !== null ? null : typedLine(text);
  const yes = tap || typed !== null || line ? null : (saysRight(text) ?? (drawingReply(text) === 'yes' ? 'yes' : null));
  if (!tap && typed === null && !line && !yes) return 'none';
  // « بغيت 3 لوحات », said: a number among other words is no answer.
  if (spoken && typed === 'unclear' && !saysNo(text)) return 'none';

  /** « Write the right size »: of the one chosen, or first which one, when several are in doubt. */
  const askSize = async (about: PlannedRead, chosen: SizeSpot | null = null): Promise<'handled'> => {
    await noteAbout(db, waId, about.id, now.getTime(), true, chosen);
    if (spoken) {
      await deliver(COMMA_COPY.editVoice[lang], COMMA_EDIT_VOICE_KIND);
      return 'handled';
    }
    const doubts = commaDoubts(about.pieces);
    const value = chosen ? about.pieces[chosen.line][chosen.field] : 0;
    let sent = false;
    // A size corrected already has no lost comma to offer.
    if (chosen && input.askChoice && Number.isInteger(value) && value >= 100) {
      sent = await input.askChoice(COMMA_COPY.editOne(lang, about.pieces[chosen.line], value), editOneButtons(about.id, chosen, value), COMMA_EDIT_KIND);
    } else if (!chosen && input.askChoice && doubts.length > 1) {
      sent = await input.askChoice(COMMA_COPY.which[lang], commaChoices(lang, about.id, about.pieces, doubts), COMMA_EDIT_KIND);
    }
    if (!sent) await deliver(COMMA_COPY.edit[lang], COMMA_EDIT_KIND);
    return 'handled';
  };

  let claimed = false;
  let read: PlannedRead | null = null;
  try {
    let readId = tap?.readId ?? null;
    let reach: Reach = 'under';
    let underEdit = false;
    /** The size said wrong, chosen in the list. */
    let spot: SizeSpot | null = null;
    if (!readId) {
      const last = await lastBotKind(db, waId);
      underEdit = last === COMMA_EDIT_KIND || last === COMMA_EDIT_VOICE_KIND;
      // Under « write the right size », a second voice note is heard as usual (handleCommaVoice).
      if (spoken && underEdit) return 'none';
      const under = last === COMMA_QUESTION_KIND || (underEdit && (typed !== null || line !== null));
      if (!under && (typed === 'unclear' || yes === 'yes')) return 'none';
      const about = await lastAbout(db, waId, now);
      if (!about) return 'none';
      const since = now.getTime() - about.at;
      if (spoken && !under && about.edit) return 'none';
      if (about.edit) spot = about.spot;
      if (under) {
        // Written before the question could be read: it stays open, with its buttons.
        if (yes && since < TOO_SOON_MS) {
          console.log('[whatsapp] comma question: a yes written as it went out is not its answer');
          return 'handled';
        }
      } else if (yes) {
        // « They are right », once the bot spoke of something else: only while the plan waits for it.
        if (about.edit || since < TOO_SOON_MS || !(await stillHeld(db, waId, about, now))) return 'none';
      } else if (line) {
        if (since > STILL_ABOUT_MS) return 'none';
        reach = about.edit ? 'edit' : 'near';
      } else {
        const fresh = since <= STILL_ABOUT_MS;
        const whole = Number.isInteger(typed);
        if (fresh && about.edit) reach = 'edit';
        else if (!whole && (fresh || last === 'photo_result' || last === 'login_offer')) reach = 'near';
        else if (whole && fresh) reach = 'exact';
        else return 'none';
      }
      readId = about.readId;
    }
    read = await plannedReadById(db, waId, readId, now);
    if (!read) {
      if (!tap) return 'none';
      await deliver(PDF_COPY.gone[lang], 'photo_failed');
      return 'handled';
    }

    const doubts = commaDoubts(read.pieces);
    const stored = read.pieces;
    const at = (chosen: SizeSpot | null): CommaDoubt | null => {
      const value = chosen ? stored[chosen.line]?.[chosen.field] : undefined;
      return chosen && value !== undefined ? { line: chosen.line, field: chosen.field, value } : null;
    };
    const chosen = at(spot);
    // « 209 غالطة », of several: that one, said wrong.
    const named = typed === 'unclear' && doubts.length > 1 ? Number(plain(text).match(NUMBER)?.[0].replace(/[,:]/, '.')) : NaN;
    if (tap?.answer === 'edit' || typed === 'unclear') return await askSize(read, chosen ?? doubts.find((d) => same(d.value, named)) ?? null);

    const editing = underEdit || reach === 'edit';
    // Asked which one is wrong: written as it was read, it names it, it does not say it is right.
    const choosing = editing && !chosen && doubts.length > 1;
    let changes: Change[] = [];
    const tapped = tap && typeof tap.answer === 'object' ? tap.answer : null;
    if (tapped && 'line' in tapped) {
      const { line: row, field, to } = tapped;
      const doubt = at({ line: row, field });
      if (doubt && to === null) return await askSize(read, { line: row, field });
      spot = { line: row, field };
      if (doubt && to !== null) changes = [{ doubt, size: to }];
    } else if (tapped && 'from' in tapped) {
      const { from, to } = tapped;
      const doubt = doubts.find((d) => same(d.value, from));
      if (doubt) changes = [{ doubt, size: to }];
    } else if (typeof typed === 'number') {
      const size = typed;
      let doubt: CommaDoubt | null;
      // « Write the right size », of the one chosen or the only doubtful one: whatever was typed is that size.
      if (editing && (chosen || doubts.length === 1)) doubt = chosen ?? doubts[0];
      else if (reach === 'exact') doubt = doubts.find((d) => same(d.value, size)) ?? null;
      else doubt = doubtFor(doubts, size, reach === 'near' || spoken ? NEAR : FAR);
      if (!doubt) return reach === 'under' && doubts.length > 0 && !spoken ? await askSize(read) : 'none';
      changes = [{ doubt, size }];
    } else if (line) {
      const said = lineChanges(stored, doubts, line, editing ? FAR : NEAR, editing ? chosen : null);
      // Not a line asked about: a piece or a panel, unless the right size was being asked.
      if (!said) return underEdit ? await askSize(read, chosen) : 'none';
      if (saysNo(text)) return await askSize(read, chosen ?? (doubts.length > 1 ? said[0].doubt : null));
      changes = said;
    }
    if (choosing && changes.length > 0 && changes.every(({ doubt, size }) => same(doubt.value, size))) return await askSize(read, changes[0].doubt);
    changes = changes.filter(({ doubt, size }) => !same(doubt.value, size));
    if (spoken && changes.length > 0) return await askSize(read);

    claimed = await claimPlan(db, waId, readId);
    if (changes.length > 0) {
      let fixed = await correct(db, read, changes);
      if (!fixed) {
        // Changed meanwhile: by the same answer given twice (its plan is on the
        // way), or a panel typed: once more on what is stored now.
        const latest = (await plannedReadById(db, waId, readId, now)) ?? read;
        read = latest;
        if (changes.every(({ doubt, size }) => same(latest.pieces[doubt.line]?.[doubt.field] ?? 0, size))) return 'handled';
        fixed = await correct(db, read, changes);
      }
      if (fixed) {
        console.log('[whatsapp] size corrected after the comma question');
        // The one chosen is done: a size written next is about another one.
        if (spot) await noteAbout(db, waId, readId, now.getTime(), true);
        await sendHeldPlan(input, fixed, changes.map(({ doubt, size }) => COMMA_COPY.fixed(lang, doubt.value, size)).join('\n'));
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
 * A voice note right under « write the right size » (champions soualem de
 * boxe, 26/12/2026: the assistant answered it with the number of panels): the
 * size is asked again, in writing. Once: under that ask a voice note is heard
 * as usual ('none'), like any other one.
 */
export async function handleCommaVoice(input: Pick<Send, 'db' | 'waId' | 'lang' | 'deliver'>): Promise<'handled' | 'none'> {
  const { db, waId, lang, deliver } = input;
  try {
    if ((await lastBotKind(db, waId)) !== COMMA_EDIT_KIND) return 'none';
    return (await deliver(COMMA_COPY.editVoice[lang], COMMA_EDIT_VOICE_KIND)) ? 'handled' : 'none';
  } catch (error) {
    console.error('[whatsapp] comma voice failed, heard as usual', describe(error));
    return 'none';
  }
}

/**
 * The end of the wait: the plan as it was read, with the sizes to check. Nothing
 * when it was answered, or made again on another panel meanwhile (`code`): that
 * plan went out. It was charged: a lookup that fails is tried again, and a claim
 * that cannot be written sends it, twice rather than never. « ✏️ » tapped
 * meanwhile: it waits COMMA_EDIT_WAIT_MS more for the size.
 */
export async function sendUnansweredPlan(
  input: Send & { readId: string; code: string; now?: () => Date; sleep?: (ms: number) => Promise<void> },
): Promise<'sent' | 'silent'> {
  const { db, waId, lang, readId, code } = input;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const clock = input.now ?? (() => new Date());
  await sleep(COMMA_WAIT_MS);
  const writing = await lastAbout(db, waId, clock()).then(
    (about) => about?.readId === readId && about.edit,
    (error: unknown) => {
      console.error('[whatsapp] held plan: « write the right size » lookup failed, no longer wait', describe(error));
      return false;
    },
  );
  if (writing) await sleep(COMMA_EDIT_WAIT_MS);
  const lookup = () => plannedReadById(db, waId, readId, clock());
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
