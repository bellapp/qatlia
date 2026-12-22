/**
 * A panel size typed or said by a prospect, known by its sizes and not by what
 * parts them.
 *
 * From 05 to 12/12/2026 each review added one more separator to a list: a comma
 * (mustaphadakhla85's « الاوحي280,210 »), an apostrophe (Abdeltif's « 278'208 »),
 * two dots (J's « 210..280 »), a dash, « ف »… askorelhsn (13/12/2026) typed
 * « 210 280 » while his photo was read: the space was not in the list, his 15
 * panels came on 278 × 208. The owner's call (13/12/2026): two numbers with the
 * sizes of a whole panel are the panel, whatever stands between them, as long
 * as it is no word but a few joining ones (« على », « في », « sur »…).
 */

import type { ReadSheet } from '@/lib/vision/read-cut-list';
import { toLatinDigits } from '@/lib/whatsapp/digits';

/**
 * 'alone': the message is the size and nothing else, a panel word at most in
 * front (ismailamhih96, 05/12/2026: « 120x244 », then his pieces). Before a
 * photo only such a message counts: « عندي دولاب 250 على 180 » is furniture.
 * 'sentence': after a photo or a plan, a panel said in a sentence counts too
 * (« عندي لوح فيها280×122 »).
 */
export type PanelMode = 'alone' | 'sentence';

/** Asks someone (the model) for the panel a message gives; null when none or unknown. */
export type AskPanel = (text: string) => Promise<ReadSheet | null>;

/** A whole panel: the long side 240 to 310 cm, the short one 120 to 215 cm. */
const LONG_MIN = 240;
const LONG_MAX = 310;
const SHORT_MIN = 120;
const SHORT_MAX = 215;

/**
 * Half a panel cut along its length: 280 × 105, 278 × 104, 275 × 102.5
 * (brahim, 21/12/2026, « 105 280 »: taken for a piece to cut). Kept narrow:
 * « 250x100 » is a piece.
 */
const HALF_LONG_MIN = 275;
const HALF_LONG_MAX = 285;
const HALF_SHORT_MIN = 102;
const HALF_SHORT_MAX = 106;

/** A whole or half panel's size from two sides in cm, in any order, the longer first; null for anything else. */
export function panelInRange(a: number, b: number): ReadSheet | null {
  const height = Math.max(a, b);
  const width = Math.min(a, b);
  const whole = height >= LONG_MIN && height <= LONG_MAX && width >= SHORT_MIN && width <= SHORT_MAX;
  const half = height >= HALF_LONG_MIN && height <= HALF_LONG_MAX && width >= HALF_SHORT_MIN && width <= HALF_SHORT_MAX;
  return whole || half ? { height, width } : null;
}

/**
 * A number: « 280 », « 2440 », « 2.80 », « 244.5 », « 2,80 ». A decimal comma
 * only after a single digit (metres): in « 280,210 » it parts two sizes.
 */
const NUMBER = /(?<!\d)\d,\d+|\d+(?:\.\d+)?/g;

/** Latin letters right before or after a number that keep it a number: « 120x244 », « 2440mm ». */
const UNIT_BEFORE = new Set(['x']);
const UNIT_AFTER = new Set(['x', 'm', 'cm', 'mm']);

/** Words that join two sizes (« 280 على 210 », « 244 sur 122 », « 280 3la 210 »). */
const JOINING_WORDS = new Set(['x', 'على', 'علي', 'في', 'ف', 'و', 'sur', 'par', 'fi', '3la', 'ala']);

/** Prices (« 250/200 درهم », « 250 200 دراهم », « شحال 280 210 ») are never sizes. */
const MONEY = /درهم|دراهم|ريال|ثمن|تمن|سعر|فلوس|شحال|بكم|prix|dirham|(?<![a-z])(?:dhs?|mad)(?![a-z])/i;

/** Furniture (« دولاب 250 180 », « باب 250 180 »): its sizes, never the panel's, unless the panel is named. */
const FURNITURE = /دولاب|دواليب|خزانة|باب|بيبان|كوزينة|سرير|طابلة|placard|armoire|\bporte|meuble|cuisine|tiroir|\blit\b|\btable\b/i;

/** The usual thicknesses in mm: one written after the panel's sizes is no count (« 280x210 18 »). */
const THICKNESSES = new Set([16, 18, 19, 22]);
/** A small number in mm (« 18mm », « 18 مم ») or after a material (« mdf 18 ») is a thickness. */
const MM_AFTER = /^\s*(?:mm|مم|ملم|ملي)/i;
const MATERIAL_BEFORE = /(?:mdf|agglo|ميديام|ملامين)\s*$/i;
/** A small number before panels (« 3 لوحات 280 على 210 ») counts the panels, not pieces. */
const PANELS_AFTER = /^\s*(?:لوح|ألواح|الواح|بلاك|بلايك|panneaux?|plaques?|lawhat|blakat)/i;

/** Three whole numbers parted by commas (ibrahim ma's « 300،45،190،45 », « 280,210,2 »): pieces. */
const COMMA_LIST = /\d{2,4}\s*[,،]\s*\d{2,4}\s*[,،]\s*\d+/;

/** A word naming the panel, anywhere: two sizes apart next to it are its size (J, 11/12/2026). */
const PANEL_WORD = /لوح|ألواح|الواح|بلاك|بلايك|بانو|panneau|paneau|plaque|\bpanel|\blawha|\blouha|\blou7a|\bblaka|\bplaka|\bbano/i;

/** A panel word in front of a size typed alone (« بلاكة 244/122 », « Lawha 210/280 »). */
const LEADING_PANEL_WORD =
  /^(?:panneau|paneau|plaque|panel|lawha|louha|lou7a|blaka|plaka|bano|البلاكة|بلاكة|بلاكا|اللوحة|لوحة|اللوح|لوح|البانو|بانو)\s*/i;

/** The tatweel stretches a letter (« فـ »), it parts nothing (« 210ـ280 »). */
const TATWEEL = /ـ/g;

/**
 * What is not part of a word: spaces, signs, the Arabic comma and question
 * mark (« ، », « ؟ »). Words are Latin letters (accents too), Arabic letters
 * and digits (« 3la »).
 */
// The accented Latin letters skip « × » (U+00D7) and « ÷ » (U+00F7): signs, not letters.
const NOT_WORD = /[^A-Za-zÀ-ÖØ-öø-ɏء-غف-يٱ-ۓ\d]+/;

interface NumberToken {
  raw: string;
  start: number;
  end: number;
  /** The size in cm: millimetres (2440) and metres (2,80) brought back. */
  cm: number;
  /**
   * A size rather than a count or a thickness: a decimal, or above 40.
   * Millimetres are whole centimetres (2440, 2070): « 2026 » is a year.
   */
  isSize: boolean;
  line: number;
}

function toCm(raw: string): number {
  const value = Number(raw.replace(',', '.'));
  if (value >= 1000) return value / 10;
  if (value < 10) return value * 100;
  return value;
}

/** « 2m80 », « 2 m 80 »: metres and centimetres, as « 2.80 ». */
function clean(text: string): string {
  return toLatinDigits(text).replace(/(?<!\d)(\d)\s*m\s*(\d{2})(?!\d)/gi, '$1.$2');
}

/** The Latin letters glued to a position, read backwards or forwards. */
function latinRun(text: string, from: number, step: -1 | 1): string {
  let run = '';
  for (let i = from; i >= 0 && i < text.length && /[a-z]/i.test(text[i]); i += step) {
    run = step === 1 ? run + text[i] : text[i] + run;
  }
  return run.toLowerCase();
}

/**
 * The numbers of a text. One glued to Latin letters is not a number: darija in
 * Latin letters writes some letters with digits (« war9 », « 3la », « m3a »).
 * Glued to Arabic letters it is one (« الاوحي280,210 »).
 */
function numbersOf(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  for (const match of Array.from(text.matchAll(NUMBER))) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const before = latinRun(text, start - 1, -1);
    const after = latinRun(text, end, 1);
    if ((before && !UNIT_BEFORE.has(before)) || (after && !UNIT_AFTER.has(after))) continue;
    const raw = match[0];
    const value = Number(raw.replace(',', '.'));
    tokens.push({
      raw,
      start,
      end,
      cm: toCm(raw),
      isSize: (/[.,]/.test(raw) || value > 40) && (value < 1000 || value % 10 === 0),
      line: text.slice(0, start).split('\n').length,
    });
  }
  return tokens;
}

/** Two numbers side by side: nothing but signs between them, or one joining word, on one line. */
function adjacent(text: string, left: NumberToken, right: NumberToken): boolean {
  const gap = text.slice(left.end, right.start);
  if (gap.includes('\n')) return false;
  const words = gap.replace(TATWEEL, '').split(NOT_WORD).filter(Boolean);
  if (words.length === 0) return true;
  return words.length === 1 && JOINING_WORDS.has(words[0].toLowerCase());
}

/**
 * A small number written with the panel's two sizes that is its thickness:
 * in mm (« 18mm », « 18 مم »), after a material (« mdf 18 »), or after the
 * sizes, brought by « و » (« 280 و 210 و 18 ») or a usual thickness (« 280x210 18 »).
 */
function isThickness(text: string, token: NumberToken, sizes: NumberToken[]): boolean {
  if (token.isSize) return false;
  if (MM_AFTER.test(text.slice(token.end)) || MATERIAL_BEFORE.test(text.slice(0, token.start))) return true;
  const last = sizes[sizes.length - 1];
  if (!last || token.start < last.end) return false;
  return /^\s*و\s*$/.test(text.slice(last.end, token.start)) || THICKNESSES.has(Number(token.raw));
}

/**
 * Three numbers in a row (« 280x122x4 », « 210-280-2 »): a piece and its count.
 * Not when one of them is the thickness (« 280 و 210 و 18 », « mdf 18 280x210 »).
 */
function hasTriple(text: string, tokens: NumberToken[]): boolean {
  for (let i = 0; i + 2 < tokens.length; i++) {
    const [a, b, c] = [tokens[i], tokens[i + 1], tokens[i + 2]];
    if (!adjacent(text, a, b) || !adjacent(text, b, c)) continue;
    if (!isThickness(text, c, [a, b]) && !isThickness(text, a, [b, c])) return true;
  }
  return false;
}

const linesWithNumbers = (tokens: NumberToken[]) => new Set(tokens.map((token) => token.line)).size;

function alone(text: string): ReadSheet | null {
  const rest = text.trim().replace(LEADING_PANEL_WORD, '');
  const tokens = numbersOf(rest);
  if (tokens.length !== 2) return null;
  const [first, second] = tokens;
  // Two sizes (« 3 2 » is no 300 × 200), nothing before the first, nothing after the second but a unit.
  if (!first.isSize || !second.isSize) return null;
  if (rest.slice(0, first.start).trim() !== '') return null;
  if (!/^\s*(?:cm|mm)?\s*$/i.test(rest.slice(second.end))) return null;
  if (!adjacent(rest, first, second)) return null;
  return panelInRange(first.cm, second.cm);
}

/** Furniture named, and no panel: its sizes are the furniture's. */
const furnitureOnly = (text: string) => FURNITURE.test(text) && !PANEL_WORD.test(text);

function inSentence(text: string): ReadSheet | null {
  if (MONEY.test(text) || COMMA_LIST.test(text) || furnitureOnly(text)) return null;
  const tokens = numbersOf(text);
  if (linesWithNumbers(tokens) > 1 || hasTriple(text, tokens)) return null;
  const sizes = tokens.filter((token) => token.isSize);
  const small = tokens.filter((token) => !token.isSize);
  // One small number may be a thickness (« mdf ديال 18 »); two make a date or a list.
  if (sizes.length !== 2 || small.length > 1) return null;
  // Any other small number is a count of pieces (« 4 280x122 », « 4 بياسات 280 210 », « qte 2 »),
  // unless it counts the panels (« 3 لوحات 280 على 210 »).
  const countsPanels = (token: NumberToken) => PANELS_AFTER.test(text.slice(token.end));
  if (small.some((token) => !isThickness(text, token, sizes) && !countsPanels(token))) return null;
  const [first, second] = sizes;
  const sideBySide = tokens.indexOf(second) === tokens.indexOf(first) + 1 && adjacent(text, first, second);
  // Apart (« اللوحة الطول 280 والعرض 210 »), the two sizes need the panel named.
  if (!sideBySide && !PANEL_WORD.test(text)) return null;
  return panelInRange(first.cm, second.cm);
}

/** The one panel size a message gives; null for anything else (a piece, a count, a price, a date). */
export function readPanelSize(text: string, mode: PanelMode): ReadSheet | null {
  if (!text) return null;
  const cleaned = clean(text);
  return mode === 'alone' ? alone(cleaned) : inSentence(cleaned);
}

/** A side of a panel, either one, in cm: what a message must hold to be worth asking about. */
const SIDE_MIN = SHORT_MIN;
const SIDE_MAX = LONG_MAX;

/**
 * Worth asking the model whether it gives a panel: one line with two or three
 * numbers, one of them a panel's side, no price, no furniture, no piece with
 * its count. Never a list of pieces, a piece (« 60x45 »), a date or a phone:
 * each would wait for the model before its own answer.
 */
export function mightBePanel(text: string): boolean {
  if (!text) return false;
  const cleaned = clean(text);
  if (MONEY.test(cleaned) || furnitureOnly(cleaned)) return false;
  const tokens = numbersOf(cleaned);
  if (tokens.length < 2 || tokens.length > 3) return false;
  if (!tokens.some((token) => token.isSize && token.cm >= SIDE_MIN && token.cm <= SIDE_MAX)) return false;
  return linesWithNumbers(tokens) === 1 && !hasTriple(cleaned, tokens);
}
