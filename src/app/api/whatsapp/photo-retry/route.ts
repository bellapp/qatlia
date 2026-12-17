/**
 * The read again of a WhatsApp photo whose first read stopped on our side
 * (src/lib/whatsapp/photo-retry.ts): the webhook posts the photo's id, signed
 * with the app secret, and this request reads it once more with its own 300 s,
 * then answers the prospect (the plan, or the pieces to type). Never read again
 * from here: a second failure ends there. The same for a photo sent soon after
 * the plan, merged into it (src/lib/whatsapp/follow-up.ts).
 *
 * Nothing sensitive (secret, body, phone numbers) is logged.
 */

import { createClient } from '@supabase/supabase-js';
import { getSupabaseAdminConfig } from '@/lib/billing/config';
import { getWhatsAppConfig } from '@/lib/whatsapp/config';
import { deliver, deliverPicture, describeError } from '@/lib/whatsapp/deliver';
import { handlePhoto } from '@/lib/whatsapp/photo';
import { panelAsker } from '@/lib/whatsapp/panel-model';
import { RETRY_HEADER, readRetryJob } from '@/lib/whatsapp/photo-retry';

export const dynamic = 'force-dynamic';
/**
 * 300 s: fluid compute is on for this project (its default function duration
 * is 300 s, the most a Hobby plan allows, vercel.com/docs/functions/limitations).
 * The read again stopped at 46 s like the first one (28/11/2026); a request of
 * its own has the time a dense sheet needs.
 */
export const maxDuration = 300;

export async function POST(request: Request): Promise<Response> {
  const rawBody = await request.text();
  const config = getWhatsAppConfig();
  if (!config) return new Response('Not found', { status: 404 });

  const job = readRetryJob(rawBody, request.headers.get(RETRY_HEADER), config.appSecret, Date.now());
  if (!job) return new Response('Invalid signature', { status: 401 });
  if (!config.enabled) return new Response('ok', { status: 200 });

  const adminConfig = getSupabaseAdminConfig(process.env);
  if (!adminConfig) {
    console.error('[whatsapp] photo read again: supabase admin non configuré');
    return new Response('ok', { status: 200 });
  }
  const db = createClient(adminConfig.url, adminConfig.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const now = new Date();
  const { waId } = job;
  try {
    await handlePhoto({
      db,
      config,
      event: {
        type: 'inbound',
        wamid: job.wamid,
        waId,
        profileName: null,
        kind: 'image',
        text: null,
        referral: null,
        mediaId: job.mediaId,
      },
      lang: job.lang,
      now,
      retry: true,
      // The photos sent with this one were marked during the first read, before this one began.
      ...(job.photoAt !== undefined ? { photosSince: new Date(job.photoAt) } : {}),
      // A photo sent after the plan: it keeps the slot it took (src/lib/whatsapp/follow-up.ts).
      ...(job.followUp !== undefined ? { followUpSlot: job.followUp } : {}),
      // One more sheet for someone in a hurry: the try it took (src/lib/whatsapp/urgent.ts).
      ...(job.urgent !== undefined ? { urgentSlot: job.urgent } : {}),
      deliver: (text, kind) => deliver(db, config, waId, text, kind),
      deliverImage: (link, _caption, kind, card) => deliverPicture(db, config, waId, link, kind, now, card),
      askPanel: panelAsker(config),
    });
  } catch (error) {
    console.error('[whatsapp] photo read again failed', describeError(error));
  }
  return new Response('ok', { status: 200 });
}
