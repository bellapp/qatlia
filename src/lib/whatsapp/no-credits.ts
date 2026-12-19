/**
 * The empty balance of a WhatsApp account (spec 2026-12-19-whatsapp-comptes),
 * said once per number and NO_CREDITS_COOLDOWN_MS: photos sent together at
 * zero all reach it before any answer is stored, and four identical texts
 * would follow. The claim is a unique wamid per number and window, as for the
 * « already read » answer (photo.ts claimAlready). A failing lookup still
 * says it: one short text rather than silence.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { ACCOUNT_COPY, type Lang } from '@/lib/whatsapp/copy';
import { countBotMessages, recordOutbound } from '@/lib/whatsapp/store';

export const NO_CREDITS_COOLDOWN_MS = 10 * 60 * 1000;

const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

async function claim(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  try {
    const since = new Date(now.getTime() - NO_CREDITS_COOLDOWN_MS);
    if ((await countBotMessages(db, waId, 'no_credits', since)) > 0) return false;
    const window = Math.floor(now.getTime() / NO_CREDITS_COOLDOWN_MS);
    return await recordOutbound(db, {
      waId,
      wamid: `claim:no_credits:${waId}:${window}`,
      direction: 'bot',
      kind: 'no_credits_claim',
      body: null,
    });
  } catch (error) {
    console.error('[whatsapp] empty balance claim failed', describe(error));
    return true;
  }
}

export async function sayNoCredits(
  db: SupabaseClient,
  waId: string,
  lang: Lang,
  now: Date,
  deliver: (text: string, kind: 'no_credits') => Promise<boolean>,
): Promise<void> {
  if (!(await claim(db, waId, now))) return;
  try {
    await deliver(ACCOUNT_COPY.noCredits[lang], 'no_credits');
  } catch (error) {
    console.error('[whatsapp] could not send the empty balance text', describe(error));
  }
}
