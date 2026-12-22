/**
 * Sending the example cut list, shared by the webhook and the photo that waited
 * for its turn (photo-retry). Apart from deliver.ts, where a plan never goes
 * out as a bare picture: this one is nothing else.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import { EXAMPLE_FICHE_URL } from '@/lib/whatsapp/copy';
import { describeError } from '@/lib/whatsapp/deliver';
import { sendImage } from '@/lib/whatsapp/send';
import { SEND_FAILED_KIND, recordOutbound } from '@/lib/whatsapp/store';

/**
 * The example cut list, after the greeting or in answer to another image than
 * a list (kind 'photo_failed'). Best effort: a failure is only logged, never
 * thrown; true when it went out.
 */
export async function deliverExample(
  db: SupabaseClient,
  config: WhatsAppConfig,
  waId: string,
  caption: string,
  kind: 'example' | 'photo_failed' = 'example',
): Promise<boolean> {
  try {
    const wamid = await sendImage(config, waId, EXAMPLE_FICHE_URL, caption);
    await recordOutbound(db, { waId, wamid, direction: 'bot', kind: wamid === null ? SEND_FAILED_KIND : kind, body: caption });
    return wamid !== null;
  } catch (error) {
    console.error('[whatsapp] could not send the example cut list', describeError(error));
    return false;
  }
}
