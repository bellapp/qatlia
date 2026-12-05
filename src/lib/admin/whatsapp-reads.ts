import type { SupabaseClient } from '@supabase/supabase-js';
import { formatWhatsappId } from '@/lib/admin/clients';

/**
 * The failed WhatsApp photo reads, for the back office (« je dois savoir
 * pourquoi une fiche n'a pas été lue », 28/11/2026): the reason and the
 * diagnosis stored with each (src/lib/whatsapp/photo-store.ts failPhotoRead).
 * Never the pieces nor the sheet: only what explains the failure, and the
 * WhatsApp media id to see the photo in YCloud.
 */
export interface FailedPhotoRead {
  id: string;
  /** « +212… », or the business-scoped id of a number hidden behind a username. */
  whatsapp: string | null;
  createdAt: string;
  reason: string | null;
  /** Time from the photo to the failure, in ms. */
  ms: number | null;
  attempt: string | null;
  mediaId: string | null;
  category: string | null;
  model: string | null;
  /** Time of the model call alone, in ms. */
  readMs: number | null;
  finishReason: string | null;
  tokens: { prompt?: number; completion?: number; reasoning?: number } | null;
  lines: number | null;
  httpStatus: number | null;
  notAList: string | null;
  media: { reason?: string; status?: number } | null;
}

export type FailedPhotoReadsResult = { status: 'ok'; rows: FailedPhotoRead[] } | { status: 'error' };

export const FAILED_READS_LIMIT = 50;

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : null);
const str = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function toRow(raw: Rec): FailedPhotoRead {
  const summary = rec(raw.summary);
  const details = rec(summary?.details);
  const read = rec(details?.read);
  const tokens = rec(read?.tokens);
  const media = rec(details?.media);
  return {
    id: String(raw.id),
    whatsapp: formatWhatsappId(str(raw.wa_id)),
    createdAt: String(raw.created_at),
    reason: str(summary?.failure),
    ms: num(summary?.ms),
    attempt: str(details?.attempt),
    mediaId: str(details?.mediaId),
    category: str(read?.category),
    model: str(read?.model),
    readMs: num(read?.ms),
    finishReason: str(read?.finishReason),
    tokens: tokens
      ? {
          ...(num(tokens.prompt) !== null ? { prompt: num(tokens.prompt) as number } : {}),
          ...(num(tokens.completion) !== null ? { completion: num(tokens.completion) as number } : {}),
          ...(num(tokens.reasoning) !== null ? { reasoning: num(tokens.reasoning) as number } : {}),
        }
      : null,
    lines: num(read?.lines),
    httpStatus: num(read?.httpStatus),
    notAList: str(details?.notAList),
    media: media
      ? {
          ...(str(media.reason) ? { reason: str(media.reason) as string } : {}),
          ...(num(media.status) !== null ? { status: num(media.status) as number } : {}),
        }
      : null,
  };
}

/**
 * Drawings and photos of the furniture sent instead of a list (the owner,
 * 05/12/2026: computing the pieces from a design is the carpenter's job; count
 * first). Only the photos the bot classified: a number whose free read is used
 * is not read again, so its drawings are not counted.
 */
export const DESIGN_WINDOW_DAYS = 30;
const DESIGN_PAGE_ROWS = 1000;
/** 30 days at the bot's daily cap (300 reads) stay well under this. */
const DESIGN_MAX_PAGES = 20;

export interface DesignPhotoStats {
  drawings: number;
  furniture: number;
  /** Numbers that sent at least one drawing or photo of the furniture. */
  numbers: number;
  /** Of those numbers, the ones with a plan (an ok read, photo or typed) after their first one. */
  laterPlan: number;
}

export interface DesignPhotoRow {
  wa_id: string | null;
  status: string;
  created_at: string;
  notAList: string | null;
}

export type DesignPhotoStatsResult = { status: 'ok'; stats: DesignPhotoStats } | { status: 'error' };

export function summarizeDesignPhotos(rows: DesignPhotoRow[]): DesignPhotoStats {
  let drawings = 0;
  let furniture = 0;
  const firstDesign = new Map<string, number>();
  for (const row of rows) {
    if (row.status !== 'failed' || !row.wa_id) continue;
    if (row.notAList === 'drawing') drawings += 1;
    else if (row.notAList === 'furniture') furniture += 1;
    else continue;
    const at = Date.parse(row.created_at);
    const seen = firstDesign.get(row.wa_id);
    if (seen === undefined || at < seen) firstDesign.set(row.wa_id, at);
  }
  const later = new Set<string>();
  for (const row of rows) {
    if (row.status !== 'ok' || !row.wa_id) continue;
    const first = firstDesign.get(row.wa_id);
    if (first !== undefined && Date.parse(row.created_at) > first) later.add(row.wa_id);
  }
  return { drawings, furniture, numbers: firstDesign.size, laterPlan: later.size };
}

/** The counts over the DESIGN_WINDOW_DAYS last days. */
export async function getDesignPhotoStats(db: SupabaseClient, now: Date = new Date()): Promise<DesignPhotoStatsResult> {
  const since = new Date(now.getTime() - DESIGN_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  try {
    // Supabase returns at most 1000 rows at once: read page after page, in a stable order.
    const raws: Rec[] = [];
    for (let page = 0; page < DESIGN_MAX_PAGES; page += 1) {
      const from = page * DESIGN_PAGE_ROWS;
      const { data, error } = await db
        .from('whatsapp_photo_reads')
        .select('wa_id, status, created_at, notAList:summary->details->>notAList')
        .in('status', ['failed', 'ok'])
        .gte('created_at', since)
        .order('id', { ascending: true })
        .range(from, from + DESIGN_PAGE_ROWS - 1);
      if (error) {
        console.error('admin design photos:', error.message);
        return { status: 'error' };
      }
      const rows = (data ?? []) as Rec[];
      raws.push(...rows);
      if (rows.length < DESIGN_PAGE_ROWS) break;
    }
    const rows = raws.map((raw) => ({
      wa_id: str(raw.wa_id),
      status: String(raw.status),
      created_at: String(raw.created_at),
      notAList: str(raw.notAList),
    }));
    return { status: 'ok', stats: summarizeDesignPhotos(rows) };
  } catch (error) {
    console.error('admin design photos threw:', error instanceof Error ? error.message : 'unknown');
    return { status: 'error' };
  }
}

/** The last FAILED_READS_LIMIT failed reads, newest first. */
export async function listFailedPhotoReads(db: SupabaseClient): Promise<FailedPhotoReadsResult> {
  try {
    const { data, error } = await db
      .from('whatsapp_photo_reads')
      .select('id, wa_id, created_at, summary')
      .eq('status', 'failed')
      .order('created_at', { ascending: false })
      .limit(FAILED_READS_LIMIT);
    if (error) {
      console.error('admin failed photo reads:', error.message);
      return { status: 'error' };
    }
    return { status: 'ok', rows: ((data ?? []) as Rec[]).map(toRow) };
  } catch (error) {
    console.error('admin failed photo reads threw:', error instanceof Error ? error.message : 'unknown');
    return { status: 'error' };
  }
}
