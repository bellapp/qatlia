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
import { mightBePanel, readPanelSize, type AskPanel } from '@/lib/whatsapp/panel-size';
import { newPhotoCode, plannedPhotoRead, replanPhotoRead } from '@/lib/whatsapp/photo-store';
import { BOT_PLAN_MAX_PIECES, summarizeCutList } from '@/lib/whatsapp/photo-summary';
import { planMessages, sendPlan, type PhotoMessageKind } from '@/lib/whatsapp/plan-answer';
import { updateWhatsappProjectPanel } from '@/lib/whatsapp/project';
import type { PlanCard } from '@/lib/whatsapp/send';

export type PanelChangeOutcome = 'handled' | 'silent' | 'unchanged' | 'fallback';

/**
 * The one panel size a message gives, in a sentence or alone; null for
 * anything else (a piece with its count, a price, a date). Said's « عندي
 * 210* 140 » (07/12/2026), a piece or a panel, is neither. The rule is
 * panel-size.ts's: two numbers with a whole panel's sizes, whatever parts them.
 */
export function panelSizeInMessage(text: string): ReadSheet | null {
  return readPanelSize(text, 'sentence');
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
  /** The model, for a message that may give a panel the rule misses (panel-model.ts); asked only when there is a plan. */
  askModel?: AskPanel;
}): Promise<PanelChangeOutcome> {
  const { db, waId, lang, now, deliver, deliverImage, askModel } = input;
  let panel = panelSizeInMessage(input.text);
  if (!panel && !(askModel && mightBePanel(input.text))) return 'fallback';

  let read;
  try {
    read = await plannedPhotoRead(db, waId, now);
  } catch (error) {
    console.error('[whatsapp] panel change: read lookup failed', describe(error));
    return 'fallback';
  }
  if (!read) return 'fallback';
  if (!panel && askModel) panel = await askModel(input.text);
  if (!panel) return 'fallback';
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
    // An account's project takes the new panel, free (project.ts; never throws, nothing without one).
    await updateWhatsappProjectPanel(db, read.id, { pieces: read.pieces, sheet: panel, code });
    console.log('[whatsapp] plan made again on a typed panel');
    return 'handled';
  } catch (error) {
    console.error('[whatsapp] panel change failed', describe(error));
    return 'fallback';
  }
}
