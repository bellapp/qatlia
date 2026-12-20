/**
 * Two messages close together get one answer (relecture du 19-20/12/2026).
 * Kept out of the webhook's route file: a Next.js route may export only its
 * route fields, and a constant there fails the build.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { InboundEvent } from '@/lib/whatsapp/payload';
import { botSpokeSince, firstInboundWithBody } from '@/lib/whatsapp/store';

/**
 * A menu choice the number already made this recently is answered once, by
 * its first tap (Dar Moudeco, 20/12/2026: « Tarifs » tapped twice 3 s apart,
 * the prices twice).
 */
export const MENU_REPEAT_MS = 15_000;

/**
 * A bare greeting (« Slm », « سلام ») after the bot wrote this recently gets no
 * answer: the greeting already answered it (Abd, Drisse, 19-20/12/2026: the
 * ad's message, « Slm » 3 s later, then « وعليكم السلام خويا! » on its own).
 */
export const GREETED_REPLY_MS = 2 * 60 * 1000;

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

/** Another tap of this menu choice came first, in MENU_REPEAT_MS: it answers. A failing check answers. */
export async function menuTapRepeated(db: SupabaseClient, event: InboundEvent, now: Date): Promise<boolean> {
  const text = event.text?.trim();
  if (!text) return false;
  try {
    const first = await firstInboundWithBody(db, event.waId, text, new Date(now.getTime() - MENU_REPEAT_MS));
    return first !== null && first !== event.wamid;
  } catch (error) {
    console.error('[whatsapp] repeated menu tap check failed', describe(error));
    return false;
  }
}

/** The bot wrote to this number in GREETED_REPLY_MS before `now`. A failing check says no: the assistant answers. */
export async function botJustSpoke(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  try {
    return await botSpokeSince(db, waId, new Date(now.getTime() - GREETED_REPLY_MS));
  } catch (error) {
    console.error('[whatsapp] recent bot message check failed', describe(error));
    return false;
  }
}
