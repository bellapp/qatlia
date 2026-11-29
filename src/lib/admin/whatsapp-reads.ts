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
