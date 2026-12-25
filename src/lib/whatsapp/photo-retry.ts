/**
 * The read of a photo again, in a request of its own.
 *
 * A read that stops on our side (out of time, download, provider) has no time
 * left in the webhook's 60 s (N, 28/11/2026: out of time 48 s after the photo,
 * then asked to send the same photo again). The webhook frees the number and
 * posts the photo's id to /api/whatsapp/photo-retry, which reads it once more
 * with nearly 60 s of its own and answers the prospect (src/lib/whatsapp/photo.ts,
 * `retry`).
 *
 * The webhook waits only for the request to go out (START_WAIT_MS): a Vercel
 * function keeps running when its caller stops waiting (cancellation is
 * opt-in, `supportsCancellation`, not set here).
 *
 * The request is signed with the app secret, over a prefix of its own, so a
 * signed Meta delivery can never be replayed here, and a job is refused once
 * older than RETRY_MAX_AGE_MS.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Lang } from '@/lib/whatsapp/copy';

export const PHOTO_RETRY_PATH = '/api/whatsapp/photo-retry';
export const RETRY_HEADER = 'x-qatlia-photo-retry';
export const RETRY_MAX_AGE_MS = 2 * 60 * 1000;
/** Long enough for the request to reach the route; the read itself is not waited for. */
export const START_WAIT_MS = 3_000;

export interface PhotoRetryJob {
  waId: string;
  wamid: string;
  mediaId: string;
  lang: Lang;
  /** When the job was posted, in ms: an old one is refused. */
  at: number;
  /**
   * When the photo came, in ms: the read again says, after its plan, that
   * photos sent with it from then were not read (abdellah, 08/12/2026: marked
   * during the first read, before the read again began, never mentioned).
   */
  photoAt?: number;
  /**
   * A photo sent soon after the plan (src/lib/whatsapp/follow-up.ts): the slot
   * of the plan it took, from 1, so the read again takes no other.
   */
  followUp?: number;
  /** One more sheet for someone in a hurry (src/lib/whatsapp/urgent.ts): the try it took, from 1. */
  urgent?: number;
  /**
   * Not a read again: a photo waiting for its turn (photo-queue.ts), with the
   * photos it came with: the wamid of the first (null when unknown), and since
   * when, in ms, a photo is one of them.
   */
  together?: { first: string | null; since: number };
  /**
   * Not a read at all: the plan of this photo waits for an answer about its
   * sizes (comma-question.ts), and goes from here when none comes. `code`: the
   * plan as it was when asked.
   */
  held?: { readId: string; code: string };
}

/** No plan takes this many lists after it (MAX_FOLLOW_UPS): an odd slot is left out. */
const MAX_SLOT = 9;

export function signRetry(body: string, secret: string): string {
  return createHmac('sha256', secret).update(`photo-retry:${body}`, 'utf8').digest('hex');
}

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** The job, when the signature matches and it is recent; null otherwise. */
export function readRetryJob(body: string, signature: string | null, secret: string, now: number): PhotoRetryJob | null {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return null;
  const expected = Buffer.from(signRetry(body, secret), 'utf8');
  const received = Buffer.from(signature.toLowerCase(), 'utf8');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  let job: Partial<PhotoRetryJob>;
  try {
    job = JSON.parse(body) as Partial<PhotoRetryJob>;
  } catch {
    return null;
  }
  if (!job || !nonEmpty(job.waId) || !nonEmpty(job.wamid) || !nonEmpty(job.mediaId)) return null;
  if (job.lang !== 'fr' && job.lang !== 'ar') return null;
  if (typeof job.at !== 'number' || !Number.isFinite(job.at)) return null;
  if (now - job.at > RETRY_MAX_AGE_MS || job.at - now > RETRY_MAX_AGE_MS) return null;
  const read: PhotoRetryJob = { waId: job.waId, wamid: job.wamid, mediaId: job.mediaId, lang: job.lang, at: job.at };
  // The photo came before the job, and not long before: anything else is left out, never refused.
  const { photoAt } = job;
  if (typeof photoAt === 'number' && Number.isFinite(photoAt) && photoAt <= job.at && job.at - photoAt <= RETRY_MAX_AGE_MS) {
    read.photoAt = photoAt;
  }
  const { followUp } = job;
  if (typeof followUp === 'number' && Number.isInteger(followUp) && followUp >= 1 && followUp <= MAX_SLOT) {
    read.followUp = followUp;
  }
  const { urgent } = job;
  if (typeof urgent === 'number' && Number.isInteger(urgent) && urgent >= 1 && urgent <= MAX_SLOT) {
    read.urgent = urgent;
  }
  const { together } = job;
  if (together !== undefined) {
    // Odd: the photo is refused, never taken for a read again (« je la relis » never went out).
    if (!together || typeof together !== 'object') return null;
    const { first, since } = together;
    if (first !== null && !nonEmpty(first)) return null;
    if (typeof since !== 'number' || !Number.isFinite(since) || since > job.at || job.at - since > RETRY_MAX_AGE_MS) return null;
    read.together = { first, since };
  }
  const { held } = job;
  if (held !== undefined) {
    // Odd: refused, never taken for a read again of a photo already read.
    if (!held || typeof held !== 'object' || !nonEmpty(held.readId) || !nonEmpty(held.code)) return null;
    read.held = { readId: held.readId, code: held.code };
  }
  return read;
}

/**
 * Posts the job: true when the route took it (answered 2xx) or was still
 * reading when the wait ended; false when it refused it or could not be reached.
 */
export async function startPhotoRetry(
  origin: string,
  secret: string,
  job: PhotoRetryJob,
  options: { fetchImpl?: typeof fetch; waitMs?: number } = {},
): Promise<boolean> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const body = JSON.stringify(job);
  try {
    const response = await fetchImpl(`${origin}${PHOTO_RETRY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [RETRY_HEADER]: signRetry(body, secret) },
      body,
      signal: AbortSignal.timeout(options.waitMs ?? START_WAIT_MS),
    });
    if (!response.ok) console.error(`[whatsapp] photo read again refused (${response.status})`);
    return response.ok;
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') return true;
    console.error('[whatsapp] photo read again could not start', name || 'unknown error');
    return false;
  }
}
