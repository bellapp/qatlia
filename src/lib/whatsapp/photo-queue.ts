/**
 * A photo waiting for its turn (photo-store.ts photoTurn): PHOTOS_AT_ONCE
 * photos of a number are read at a time, and when those sent together show no
 * sheet the others are never read (22/12/2026, several photos of a mirror:
 * two calls to the model each, and the day's reads are shared by everyone).
 *
 * The webhook's 60 s hold one read, not a wait before it: the photo waits in a
 * request of its own (photo-retry.ts, `together`), of 300 s. A wait that ends
 * reads the photo all the same: only a long album of real sheets gets there,
 * and a sheet is never lost.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { PhotoOutcome } from '@/lib/whatsapp/photo';
import { photoTurn } from '@/lib/whatsapp/photo-store';

/** Then a first read (READ_DEADLINE_MS, photo.ts), its plan and its send, inside the route's 300 s. */
export const QUEUE_WAIT_MS = 180_000;
export const QUEUE_POLL_MS = 2_000;

export async function readQueuedPhoto(input: {
  db: SupabaseClient;
  waId: string;
  /** Since when the photos sent with this one count (photo.ts photoBurst). */
  since: Date;
  /** Reads the photo: 'queued' when another photo took the turn first. `unlimited`: whatever is running. */
  read: (unlimited: boolean) => Promise<PhotoOutcome>;
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<PhotoOutcome> {
  const { db, waId, since, read } = input;
  const clock = input.clock ?? Date.now;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = clock() + QUEUE_WAIT_MS;
  while (clock() < deadline) {
    const turn = await photoTurn(db, waId, since, new Date(clock())).catch((error: unknown) => {
      // Asked again in a moment; the end of the wait reads the photo.
      console.error('[whatsapp] photo turn lookup failed', error instanceof Error ? error.message : 'unknown error');
      return 'wait' as const;
    });
    if (turn === 'stop') {
      console.log('[whatsapp] photo not read: those sent with it showed no sheet');
      return 'silent';
    }
    if (turn === 'read') {
      const outcome = await read(false);
      if (outcome !== 'queued') return outcome;
    }
    // Not all at the same moment: an album's photos began to wait together.
    await sleep(QUEUE_POLL_MS + Math.floor(Math.random() * 500));
  }
  return read(true);
}
