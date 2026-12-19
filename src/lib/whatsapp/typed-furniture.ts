/**
 * The overall sizes of one piece of furniture typed instead of a drawing
 * (11/12/2026: « إرتفاع. 1.95》العرض. 2.63》profondeur 48 », « فالطول 200
 * والعرض 210 ولغرق 60 بغيتو كوليس »; both were told « حساب البياسات خدمتك نتا »
 * and left). The carcass gets the drawing's rules and the drawing's proposal
 * with « ✅ / ✏️ » (drawing-pieces.ts, drawing-answer.ts, PR #240): the person
 * always confirms the list before any plan.
 *
 * Read without a model: a size word followed by its number, for the height,
 * the width and the depth, and no other number in the message.
 *
 * Outcomes for the webhook: 'handled' (the list went out), 'silent' (another
 * read of this number is running), 'fallback' (the number already had its
 * plan, or no read is possible now: the message goes on as before).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import { DRAWING_BUTTONS, type Lang, type MenuButton } from '@/lib/whatsapp/copy';
import { toLatinDigits } from '@/lib/whatsapp/digits';
import { PROPOSAL_MAX_CHARS, piecesFromCarcasses, proposalText, usableCarcasses } from '@/lib/whatsapp/drawing-pieces';
import { failPhotoRead, latestPhotoRead, reservePhotoRead } from '@/lib/whatsapp/photo-store';

export interface FurnitureSize {
  /** Outside sizes, in cm. */
  height: number;
  width: number;
  depth: number;
  /** Sliding doors were asked for (كوليس, coulissant): they are not counted. */
  sliding: boolean;
}

type Role = 'height' | 'length' | 'width' | 'depth';

const LATIN = 'a-zà-ÿ';
const latin = (words: string) => new RegExp(`(?<![${LATIN}])(?:${words})(?![${LATIN}])`, 'gi');
// Arabic words carry their prefixes (فالطول, والعرض, ولغرق): matched inside the word.
// A single letter counts only in capitals (« l'armoire » is no width).
const KEYWORDS: Array<{ role: Role; re: RegExp }> = [
  { role: 'height', re: /ارتفاع|إرتفاع|أرتفاع|علو/g },
  { role: 'height', re: latin('hauteur|haut|ht') },
  { role: 'height', re: /(?<![A-Za-z])H(?![A-Za-z])/g },
  { role: 'length', re: /طول|طوال/g },
  { role: 'length', re: latin('longueur|long') },
  { role: 'width', re: /عرض/g },
  { role: 'width', re: latin('largeur|large|larg') },
  { role: 'width', re: /(?<![A-Za-z])L(?![A-Za-z])/g },
  { role: 'depth', re: /غرق|عمق/g },
  { role: 'depth', re: latin('profondeur|profond|prof') },
  { role: 'depth', re: /(?<![A-Za-z])P(?![A-Za-z])/g },
];

const NUMBER = /\d+(?:[.,]\d+)?/g;
const UNIT_AFTER = /^\s*(mm|cm|m|مم|سم|متر|ميترو|مترو)(?![a-zà-ÿ؀-ۿ])/i;
/** A piece typed as usual (200x60x2): a list, never one piece of furniture. */
const PAIR = /\d\s*[x×*](?![a-z])|(?<![a-z])[x×*]\s*\d|\d\s*\/\s*\d/i;
const SLIDING = /كوليس|كولسي|coulis|glissant/i;
/** Between a size word and its number: punctuation, a few words, never another number. */
const MAX_GAP = 20;

const BOUNDS: Record<'height' | 'width' | 'depth', [number, number]> = {
  height: [30, 300],
  width: [20, 300],
  depth: [10, 100],
};

/**
 * In cm, each number on its own, as parseCarcasses (read-cut-list.ts) does for
 * a drawing: a unit written after it wins; otherwise below 10 is metres (1.95),
 * above 300 millimetres (2000), the rest centimetres.
 */
function toCm(value: number, unit: string | undefined): number {
  const u = unit?.toLowerCase();
  let cm: number;
  if (u === 'mm' || u === 'مم') cm = value / 10;
  else if (u === 'cm' || u === 'سم') cm = value;
  else if (u) cm = value * 100;
  else if (value < 10) cm = value * 100;
  else if (value > 300) cm = value / 10;
  else cm = value;
  return Math.round(cm * 10) / 10;
}

/** The height, width and depth of one piece of furniture typed in this message; null when it is anything else. */
export function furnitureSize(raw: string | null): FurnitureSize | null {
  if (!raw) return null;
  const text = toLatinDigits(raw);
  if (PAIR.test(text)) return null;

  const numbers = Array.from(text.matchAll(NUMBER)).map((m) => {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const unit = UNIT_AFTER.exec(text.slice(end))?.[1];
    return { value: Number(m[0].replace(',', '.')), start, unit };
  });
  // One piece of furniture: its three sizes, and no count or price beside them.
  if (numbers.length !== 3) return null;

  const words = KEYWORDS.flatMap(({ role, re }) =>
    Array.from(text.matchAll(re)).map((m) => ({ role, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length })),
  ).sort((a, b) => a.start - b.start);

  const found: Partial<Record<Role, number>> = {};
  const used = new Set<number>();
  for (const n of numbers) {
    // The size word just before this number, with nothing but a short gap between them.
    const before = words.filter((w) => w.end <= n.start);
    const word = before[before.length - 1];
    if (!word) return null;
    const gap = text.slice(word.end, n.start);
    if (gap.length > MAX_GAP || /\d/.test(gap)) return null;
    const index = words.indexOf(word);
    if (used.has(index) || found[word.role] !== undefined) return null;
    used.add(index);
    found[word.role] = toCm(n.value, n.unit);
  }

  // طول / longueur: the height when no height word is given, else the width.
  let { height, width } = found;
  const { length, depth } = found;
  if (length !== undefined) {
    if (height === undefined) height = length;
    else if (width === undefined) width = length;
    else return null;
  }
  if (height === undefined || width === undefined || depth === undefined) return null;

  const size = { height, width, depth };
  for (const key of ['height', 'width', 'depth'] as const) {
    const [min, max] = BOUNDS[key];
    if (size[key] < min || size[key] > max) return null;
  }
  return { ...size, sliding: SLIDING.test(text) };
}

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

export type TypedFurnitureOutcome = 'handled' | 'silent' | 'fallback';

export async function handleTypedFurniture(input: {
  db: SupabaseClient;
  config: Pick<WhatsAppConfig, 'photoDailyCap'>;
  waId: string;
  size: FurnitureSize;
  lang: Lang;
  now: Date;
  /** Sends the list with « ✅ / ✏️ » as a 'drawing_proposal' (lastBotKind); false when it could not go out. */
  deliverChoice: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>;
  /**
   * Account mode (spec 2026-12-19-whatsapp-comptes): a number with plans gets
   * the list too. No credit left: 'fallback', the assistant answers with the balance.
   */
  accounts?: boolean;
}): Promise<TypedFurnitureOutcome> {
  const { db, config, waId, size, lang, now, deliverChoice } = input;
  const accounts = input.accounts === true;
  if (config.photoDailyCap <= 0) return 'fallback';

  // A number already served gets the usual answer (the atelier), never a new list.
  try {
    if (!accounts && (await latestPhotoRead(db, waId, now))) return 'fallback';
  } catch (error) {
    console.error('[whatsapp] typed furniture: latest read lookup failed', describe(error));
    return 'fallback';
  }

  // The drawing's defaults: what is not given is 0 (no divider, shelf or door).
  const carcasses = usableCarcasses([{ height: size.height, width: size.width, depth: size.depth, dividers: 0, shelves: 0, doors: 0 }]);
  const pieces = piecesFromCarcasses(carcasses, lang);
  const text = proposalText(carcasses, pieces, lang, { typed: true, sliding: size.sliding });
  if (pieces.length === 0 || text.length > PROPOSAL_MAX_CHARS) return 'fallback';

  // The list is kept in a read of this number, as for a drawing (photo.ts):
  // « ✅ » then takes it as the number's one free read (drawing-answer.ts).
  let reservation;
  try {
    reservation = await reservePhotoRead(db, waId, now, config.photoDailyCap, { typed: true, ...(accounts ? { account: { profileName: null } } : {}) });
  } catch (error) {
    console.error('[whatsapp] typed furniture reservation failed', describe(error));
    return 'fallback';
  }
  if (reservation.status === 'busy') return 'silent';
  if (reservation.status !== 'reserved') return 'fallback';

  const sent = await deliverChoice(text, DRAWING_BUTTONS[lang]).catch((error: unknown) => {
    console.error('[whatsapp] could not send the typed furniture list', describe(error));
    return false;
  });
  // Kept only once it went out: a list the person never saw is never planned.
  // notAList: the typed reservation of « ✅ » does not count it as a failed read.
  try {
    await failPhotoRead(db, reservation.id, {
      reason: sent ? 'typed furniture, pieces proposed' : 'typed furniture, list not sent',
      ms: 0,
      details: { notAList: 'dimensions', ...(sent ? { proposal: pieces } : {}) },
    });
  } catch (error) {
    console.error('[whatsapp] could not keep the typed furniture list', describe(error));
  }
  return sent ? 'handled' : 'fallback';
}
