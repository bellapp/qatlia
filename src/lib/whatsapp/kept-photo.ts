/**
 * The photo of a sheet the bot planned, kept with the account's project (owner,
 * 27/12/2026: the back office showed « saisie à la main » for a sheet sent as a
 * photo, and the photo was nowhere but in the chat). Same private bucket, same
 * folder per account and same shape as a sheet scanned on the site
 * (src/lib/projects/scan-image.ts, scan-sheets.ts), so the history, the atelier
 * and the back office show it with nothing more to do.
 *
 * Never in the way of the answer: any failure is logged and the project is
 * saved without its photo. A PDF is not kept (the bucket takes images only).
 */

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SCAN_BUCKET, isOwnScanPath, parseScanImage, scanPathFor, type ParsedScanImage } from '@/lib/projects/scan-image';
import { fitThumb, thumbBudgetFor, type ScanSheet } from '@/lib/projects/scan-sheets';
import { decodeJpeg, encodeJpeg, shrinkPixels, type Pixels } from '@/lib/vision/jpeg-pixels';

/** The size the atelier keeps too. */
const KEPT_SIDE = 1600;
/** Tried in order until the photo fits the bucket's 1 MB. */
const KEPT_QUALITIES = [85, 70] as const;
/** The webhook has 60 s in all, most of them spent on the read. */
export const KEEP_TIMEOUT_MS = 5_000;
/** One page of the bucket's list, as in the admin's account deletion. */
const LIST_LIMIT = 1000;

const describe = (error: unknown) => (error instanceof Error ? error.message : (error as { message?: string } | null)?.message ?? 'unknown error');

/** The photo as it came when the bucket takes it, else a smaller one; null when neither. */
function imageToKeep(dataUrl: string, pixels: Pixels | null): ParsedScanImage | null {
  const asItCame = parseScanImage(dataUrl);
  if (asItCame || !pixels) return asItCame;
  const smaller = shrinkPixels(pixels, KEPT_SIDE);
  for (const quality of KEPT_QUALITIES) {
    const image = parseScanImage(encodeJpeg(smaller, quality));
    if (image) return image;
  }
  return null;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Stores the photo in this account's folder; what its project keeps of it, or null. Never throws. */
export async function keepSheetPhoto(db: SupabaseClient, userId: string, dataUrl: string, timeoutMs = KEEP_TIMEOUT_MS): Promise<ScanSheet | null> {
  try {
    const pixels = decodeJpeg(dataUrl);
    const image = imageToKeep(dataUrl, pixels);
    if (!image) return null;
    // The small picture of the lists; the pixels are decoded once, whatever the size tried.
    const thumb = pixels
      ? await fitThumb(dataUrl, thumbBudgetFor(1), async (_source, side, quality) => encodeJpeg(shrinkPixels(pixels, side), Math.round(quality * 100)))
      : undefined;
    const path = scanPathFor(userId, randomUUID(), image.ext);
    const { error } = await withTimeout(
      db.storage.from(SCAN_BUCKET).upload(path, image.bytes, { contentType: image.mime, upsert: false }),
      timeoutMs,
    );
    if (error) throw error;
    return { path, ...(thumb ? { thumb } : {}) };
  } catch (error) {
    console.error('[whatsapp] sheet photo not kept', describe(error));
    return null;
  }
}

/**
 * Every photo of an account moved to another's folder, before the first is
 * brought into the second (link-account.ts): a photo is only ever shown to the
 * account whose folder holds it. All or none: when one does not move, those
 * already moved go back, and the answer is null. Else the file names moved.
 */
export async function moveScans(db: SupabaseClient, from: string, to: string): Promise<string[] | null> {
  const bucket = db.storage.from(SCAN_BUCKET);
  const moved: string[] = [];
  try {
    const { data, error } = await bucket.list(from, { limit: LIST_LIMIT });
    if (error) throw error;
    for (const { name } of data ?? []) {
      if (!name) continue;
      // eslint-disable-next-line no-await-in-loop
      const { error: refused } = await bucket.move(`${from}/${name}`, `${to}/${name}`);
      if (refused) throw refused;
      moved.push(name);
    }
    return moved;
  } catch (error) {
    console.error('[whatsapp] photos not moved', describe(error));
    await moveScansBack(db, from, to, moved);
    return null;
  }
}

/** Undoes moveScans. Best effort: a photo left behind is logged, by its file name only. */
export async function moveScansBack(db: SupabaseClient, from: string, to: string, names: readonly string[]): Promise<void> {
  const bucket = db.storage.from(SCAN_BUCKET);
  for (const name of names) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const { error } = await bucket.move(`${to}/${name}`, `${from}/${name}`);
      if (error) throw error;
    } catch (error) {
      console.error('[whatsapp] photo not moved back', name, describe(error));
    }
  }
}

/** A saved project's data with its photos' paths in the other folder; null when none is concerned. */
export function withMovedScans(options: unknown, from: string, to: string): Record<string, unknown> | null {
  if (!options || typeof options !== 'object' || Array.isArray(options)) return null;
  const saved = options as Record<string, unknown>;
  let changed = false;
  const follow = (path: unknown): unknown => {
    if (!isOwnScanPath(path, from)) return path;
    changed = true;
    return `${to}/${path.slice(from.length + 1)}`;
  };
  const next: Record<string, unknown> = { ...saved };
  if (Array.isArray(saved.scans)) {
    next.scans = saved.scans.map((scan) =>
      scan && typeof scan === 'object' && 'path' in scan ? { ...scan, path: follow((scan as { path: unknown }).path) } : scan,
    );
  }
  if ('scanPath' in saved) next.scanPath = follow(saved.scanPath);
  return changed ? next : null;
}
