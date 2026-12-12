/**
 * A panel size typed after the plan: the same pieces planned again on it.
 *
 * 05–07/12/2026, 6 prospects of 61 plans typed their own panel after a plan
 * on the default 278 × 208 (« Paneau 130/280 », « 305*185 », « الوحات ديال 280
 * على122 », « اللوحة فيها 280 على 210 mdf ديال 18 »). They were sent to the
 * atelier; A answered « بدليه نتا ». Owner's go (07/12/2026): the plan is made
 * again here. It is the same sheet, read once: no other read is spent, the
 * link keeps its 24 hours, and a new list still goes to the atelier.
 *
 * Outcomes for the webhook:
 * - 'handled': the new plan went out;
 * - 'silent': another panel typed at once changed the read first, its plan is on the way;
 * - 'unchanged': the plan is on this panel already (typed while the photo was
 *   read, src/lib/whatsapp/photo.ts), nothing sent;
 * - 'fallback': not a panel size, or no plan to change: the message goes on as before.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Lang } from '@/lib/whatsapp/copy';
import type { ReadSheet } from '@/lib/vision/read-cut-list';
import { newPhotoCode, plannedPhotoRead, replanPhotoRead } from '@/lib/whatsapp/photo-store';
import { BOT_PLAN_MAX_PIECES, summarizeCutList } from '@/lib/whatsapp/photo-summary';
import { planMessages, sendPlan, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import type { PlanCard } from '@/lib/whatsapp/send';

export type PanelChangeOutcome = 'handled' | 'silent' | 'unchanged' | 'fallback';

/**
 * A size, with its decimals: « 280 », « 2440 », « 2,80 », « 244.5 ». A decimal
 * comma only after a single digit (metres): in « 280,210 » it parts two sizes.
 */
const SIZE = String.raw`(?:\d,\d+|\d+(?:\.\d+)?)`;
/**
 * Between two sizes: « x », « / », « على »… The Arabic comma always; the
 * Latin one before a size of three digits (mustaphadakhla85's « الاوحي280,210 »,
 * 09/12/2026), so « 2,80 x 1,22 » keeps its decimals. An apostrophe or a dash
 * too (Abdeltif's « 278'208 », 10/12/2026, left without a plan), or a
 * tatweel; « ف » and « فـ » as « في » (« 280 فـ 210 », said in voice notes).
 */
const BETWEEN = String.raw`(?:x|×|\*|/|،|,(?=\s*\d{3})|'|’|-|–|ـ|\.{2,}|…|على|في|فـ?|و|sur)`;
/** A word naming the panel: two loose sizes next to it are its size (J, 11/12/2026). */
const PANEL_WORD = /لوح|بلاك|بانو|panneau|plaque|\bpanel/i;
/** Two sizes: « 280x122 », « 130/280 », « 280 على 210 », « 244 sur 122 », « 280,210 ». */
const PAIR = new RegExp(String.raw`(${SIZE})\s*${BETWEEN}\s*(${SIZE})`, 'gi');
/**
 * Three sizes in a row (« 280x122x4 », « 280 على 210 على 2 », « 210-280-2 »):
 * a piece and its count, never a panel. Not « و » nor the comma: « 280 و 210
 * و 18 » may give the thickness, a comma list is COMMA_LIST's.
 */
const TRIPLE_BETWEEN = String.raw`(?:x|×|\*|/|-|–|ـ|\.{2,}|…|على|في|فـ?)`;
const TRIPLE = new RegExp(String.raw`${SIZE}\s*${TRIPLE_BETWEEN}\s*${SIZE}\s*${TRIPLE_BETWEEN}\s*${SIZE}`, 'i');
/** Three whole numbers parted by commas (« 280,210,2 », « 300،45،190 »): pieces again. */
const COMMA_LIST = /\d{2,4}\s*[,،]\s*\d{2,4}\s*[,،]\s*\d+/;
/** A thickness (« mdf ديال 18 ») may come with the size; any larger number makes it something else. */
const THICKNESS_MAX = 40;

/** Prices (« 250/200 درهم ») are never sizes. */
const MONEY = /درهم|ثمن|فلوس|\bdh\b|\bdhs\b|\bmad\b|prix/i;

/** In cm: millimetres (2440) and metres (2,80) brought back. */
function toCm(raw: string): number {
  const value = Number(raw.replace(',', '.'));
  if (value >= 1000) return value / 10;
  if (value < 10) return value * 100;
  return value;
}

/**
 * The one panel size a message gives, in a sentence or alone; null for
 * anything else. A panel as panelSizeAlone (src/lib/whatsapp/router.ts) takes
 * it: the long side 240 to 310 cm, the short one 120 to 215 cm. Said's « عندي
 * 210* 140 » (07/12/2026), a piece or a panel, is neither.
 */
export function panelSizeInMessage(text: string): ReadSheet | null {
  if (TRIPLE.test(text) || COMMA_LIST.test(text) || MONEY.test(text)) return null;
  const pairs = Array.from(text.matchAll(PAIR));
  let first: string;
  let second: string;
  if (pairs.length === 1) {
    const [whole] = pairs[0];
    [, first, second] = pairs[0];
    const others = text.replace(whole, ' ').match(new RegExp(SIZE, 'g')) ?? [];
    if (others.some((other) => Number(other.replace(',', '.')) > THICKNESS_MAX)) return null;
  } else if (pairs.length === 0 && PANEL_WORD.test(text)) {
    // « اللوحة الطول 280 والعرض 210 »: the two sizes apart, the panel named.
    const sizes = (text.match(new RegExp(SIZE, 'g')) ?? []).filter((size) => Number(size.replace(',', '.')) > THICKNESS_MAX);
    if (sizes.length !== 2) return null;
    [first, second] = sizes;
  } else {
    return null;
  }
  const [a, b] = [toCm(first), toCm(second)];
  const height = Math.max(a, b);
  const width = Math.min(a, b);
  if (height < 240 || height > 310 || width < 120 || width > 215) return null;
  return { height, width };
}

const samePanel = (a: ReadSheet, b: ReadSheet) =>
  (a.height === b.height && a.width === b.width) || (a.height === b.width && a.width === b.height);

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

export async function handlePanelChange(input: {
  db: SupabaseClient;
  waId: string;
  /** This message only: a panel typed earlier was answered already. */
  text: string;
  lang: Lang;
  now: Date;
  deliver: (text: string, kind: PhotoMessageKind) => Promise<boolean>;
  deliverImage?: (link: string, caption: string, kind: PhotoMessageKind, card: PlanCard) => Promise<boolean>;
}): Promise<PanelChangeOutcome> {
  const { db, waId, lang, now, deliver, deliverImage } = input;
  const panel = panelSizeInMessage(input.text);
  if (!panel) return 'fallback';

  let read;
  try {
    read = await plannedPhotoRead(db, waId, now);
  } catch (error) {
    console.error('[whatsapp] panel change: read lookup failed', describe(error));
    return 'fallback';
  }
  if (!read) return 'fallback';
  if (samePanel(read.panel, panel)) return 'unchanged';
  // Over this the bot never planned the list: the atelier does.
  if (read.pieces.reduce((sum, p) => sum + p.quantity, 0) > BOT_PLAN_MAX_PIECES) return 'fallback';

  try {
    const summary = summarizeCutList(read.pieces, panel);
    if (summary.sheetsUsed === 0) return 'fallback';
    const code = newPhotoCode();
    const changed = await replanPhotoRead(db, read.id, { previousCode: read.code, code, sheet: panel, summary });
    if (!changed) return 'silent';
    await sendPlan(planMessages(lang, summary, read.pieces, code), deliver, deliverImage);
    console.log('[whatsapp] plan made again on a typed panel');
    return 'handled';
  } catch (error) {
    console.error('[whatsapp] panel change failed', describe(error));
    return 'fallback';
  }
}
