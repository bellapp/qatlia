/**
 * The read again of a WhatsApp photo whose first read stopped on our side
 * (src/lib/whatsapp/photo-retry.ts): the webhook posts the photo's id, signed
 * with the app secret, and this request reads it once more with its own 300 s,
 * then answers the prospect (the plan, or the pieces to type). Never read again
 * from here: a second failure ends there. The same for a photo sent soon after
 * the plan, merged into it (src/lib/whatsapp/follow-up.ts).
 *
 * Also where a photo waits for its turn when many are sent at once
 * (`together`, src/lib/whatsapp/photo-queue.ts), then gets its first read, and
 * where a plan waits for an answer about its sizes (`held`,
 * src/lib/whatsapp/comma-question.ts), then goes without it.
 *
 * Nothing sensitive (secret, body, phone numbers) is logged.
 */

import { createClient } from '@supabase/supabase-js';
import { accountsEnabled } from '@/lib/whatsapp/account';
import { getSupabaseAdminConfig } from '@/lib/billing/config';
import { getWhatsAppConfig } from '@/lib/whatsapp/config';
import { commaHold, commaRemind, sendUnansweredPlan } from '@/lib/whatsapp/comma-question';
import { COMMA_COPY } from '@/lib/whatsapp/copy';
import { deliver, deliverPicture, describeError, type DeliverKind } from '@/lib/whatsapp/deliver';
import { planOfferFor } from '@/lib/whatsapp/app-offer';
import { deliverExample } from '@/lib/whatsapp/deliver-example';
import { handlePhoto, type PhotoMessageKind } from '@/lib/whatsapp/photo';
import { panelAsker } from '@/lib/whatsapp/panel-model';
import { readQueuedPhoto } from '@/lib/whatsapp/photo-queue';
import { RETRY_HEADER, readRetryJob, startPhotoRetry } from '@/lib/whatsapp/photo-retry';
import type { PlanCard } from '@/lib/whatsapp/send';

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

  const { waId, together, held } = job;
  const origin = new URL(request.url).origin;
  // `now` is when the read begins: after its wait, for a photo that had one.
  const photo = (accounts: boolean, now: Date) => ({
    db,
    config,
    accounts,
    event: {
      type: 'inbound' as const,
      wamid: job.wamid,
      waId,
      profileName: null,
      kind: 'image' as const,
      text: null,
      referral: null,
      mediaId: job.mediaId,
    },
    lang: job.lang,
    now,
    // When the photo came, before this request began: a panel typed around it,
    // and the photos marked during its first read, count from then.
    ...(job.photoAt !== undefined ? { photosSince: new Date(job.photoAt) } : {}),
    deliver: (text: string, kind: DeliverKind) => deliver(db, config, waId, text, kind),
    // The buttons under an account's plan, then the app once (app-offer.ts).
    offerLogin: planOfferFor(db, config, waId, job.lang),
    deliverImage: (link: string, _caption: string, kind: PhotoMessageKind, card: PlanCard) => deliverPicture(db, config, waId, link, kind, now, card),
    askPanel: panelAsker(config),
    // « 195 or 19,5? » before the plan, as in the webhook.
    hold: commaHold({
      db,
      waId,
      lang: job.lang,
      ask: (text, buttons) => deliver(db, config, waId, text, 'comma_question', buttons),
      startWait: (plan) =>
        startPhotoRetry(origin, config.appSecret, { waId, wamid: job.wamid, mediaId: job.mediaId, lang: job.lang, at: Date.now(), held: plan }),
    }),
    // The same photo again while that plan waits: asked again, as in the webhook.
    remind: commaRemind({
      db,
      waId,
      lang: job.lang,
      askChoice: (text, buttons, kind) => deliver(db, config, waId, text, kind, buttons, COMMA_COPY.listButton[job.lang]),
    }),
  });
  try {
    // No answer about the sizes of a plan already made: it goes after the wait.
    if (held) {
      await sendUnansweredPlan({
        db,
        waId,
        lang: job.lang,
        ...held,
        deliver: (text, kind) => deliver(db, config, waId, text, kind),
        // The picture's time counts from its send, not from before the wait.
        deliverImage: (link, _caption, kind, card) => deliverPicture(db, config, waId, link, kind, new Date(), card),
        offerLogin: planOfferFor(db, config, waId, job.lang),
      });
      return new Response('ok', { status: 200 });
    }

    // Account mode (migration 032): charged to the account like the first read.
    // No plan slot nor hurry there; a job from before the switch drops them.
    const accounts = await accountsEnabled(db);

    // A photo waiting for its turn: its first read, answered as the webhook
    // answers one, and started again in one more request if it stops on our side.
    if (together) {
      const since = new Date(together.since);
      await readQueuedPhoto({
        db,
        waId,
        since,
        read: (unlimited) =>
          handlePhoto({
            ...photo(accounts, new Date()),
            queued: { first: together.first, since },
            unlimited,
            deliverExample: (caption) => deliverExample(db, config, waId, caption, 'photo_failed'),
            deliverChoice: (text, buttons) => deliver(db, config, waId, text, 'drawing_proposal', buttons),
            scheduleRetry: () =>
              startPhotoRetry(origin, config.appSecret, {
                waId,
                wamid: job.wamid,
                mediaId: job.mediaId,
                lang: job.lang,
                at: Date.now(),
                ...(job.photoAt !== undefined ? { photoAt: job.photoAt } : {}),
              }),
          }),
      });
      return new Response('ok', { status: 200 });
    }

    await handlePhoto({
      ...photo(accounts, new Date()),
      retry: true,
      // A photo sent after the plan: it keeps the slot it took (src/lib/whatsapp/follow-up.ts).
      ...(!accounts && job.followUp !== undefined ? { followUpSlot: job.followUp } : {}),
      // One more sheet for someone in a hurry: the try it took (src/lib/whatsapp/urgent.ts).
      ...(!accounts && job.urgent !== undefined ? { urgentSlot: job.urgent } : {}),
    });
  } catch (error) {
    console.error('[whatsapp] photo read again failed', describeError(error));
  }
  return new Response('ok', { status: 200 });
}
