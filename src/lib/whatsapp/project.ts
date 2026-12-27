/**
 * A sheet the bot planned for an account becomes a project of that account
 * (spec 2026-12-19-whatsapp-comptes): the history the person finds in the app.
 * Its saved data is the atelier's own job (photoDraftToAtelierDraft), so the
 * history page opens it like any saved project, with the plan the bot sent.
 *
 * Saving is never in the way of the answer: it runs after the plan went out,
 * and a failure is only logged.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReadPiece, ReadSheet } from '@/lib/vision/read-cut-list';
import { keepSheetPhoto } from '@/lib/whatsapp/kept-photo';
import { photoDraftToAtelierDraft, previewPlanFor } from '@/lib/whatsapp/photo-summary';

const describe = (error: unknown) => (error instanceof Error ? error.message : 'unknown error');
const dbError = (error: { code?: string; message?: string }) => `${error.code ?? 'no code'}: ${error.message ?? 'unknown error'}`;

/** « WhatsApp 19/12 10:51 »: the day and hour of the sheet, in Morocco. */
export function projectName(now: Date): string {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Casablanca',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `WhatsApp ${part('day')}/${part('month')} ${part('hour')}:${part('minute')}`;
}

/** Where a bot project's list came from: a photo the bot read, or measures typed, said or confirmed from a drawing. */
export type WhatsappOrigin = 'photo' | 'typed';

/**
 * What the project keeps: the atelier's job for these pieces on this panel,
 * with the bot's plan. `photoKept`: its photo is sheet 1 of the project, and
 * every piece was read from it (scanIndex, as on the site).
 */
export function projectOptions(pieces: ReadPiece[], sheet: ReadSheet, code: string, now: Date, photoKept = false): Record<string, unknown> {
  const draft = { pieces, sheet };
  const { photoPreview: _preview, ...project } = photoDraftToAtelierDraft(draft, now.getTime(), 'cm', previewPlanFor(draft)).project as Record<string, unknown>;
  void _preview;
  const sheets = project.sheets as unknown[];
  const lines = project.pieces as Record<string, unknown>[];
  return {
    ...project,
    pieces: photoKept ? lines.map((piece) => ({ ...piece, scanIndex: 1 })) : lines,
    sheet: sheets[0],
    projectName: projectName(now),
    source: 'whatsapp',
    whatsappCode: code,
  };
}

/** The project of a sheet, its pieces, and its id on the read; null when it could not be saved. */
export async function createWhatsappProject(
  db: SupabaseClient,
  input: {
    userId: string;
    readId: string;
    pieces: ReadPiece[];
    sheet: ReadSheet;
    code: string;
    now: Date;
    origin?: WhatsappOrigin;
    /** The sheet's photo as the reader saw it (a data URL): kept with the project. */
    photo?: string;
  },
): Promise<string | null> {
  try {
    // Stored first, so the project is written once, whole: a quick answer to
    // the comma question rewrites its data (updateWhatsappProjectPanel).
    const scan = input.photo ? await keepSheetPhoto(db, input.userId, input.photo) : null;
    const options = {
      ...projectOptions(input.pieces, input.sheet, input.code, input.now, scan !== null),
      ...(input.origin ? { whatsappOrigin: input.origin } : {}),
      ...(scan ? { scans: [scan] } : {}),
    };
    const inserted = await db
      .from('projects')
      .insert({
        user_id: input.userId,
        name: projectName(input.now),
        material: 'mdf',
        sheet_width: input.sheet.width,
        sheet_height: input.sheet.height,
        kerf: 0,
        grain_direction: false,
        status: 'optimized',
        options_json: options,
      })
      .select('id')
      .single();
    if (inserted.error) throw new Error(dbError(inserted.error));
    const projectId = (inserted.data as { id?: unknown } | null)?.id;
    if (typeof projectId !== 'string') throw new Error('no project id');

    const pieces = await db.from('pieces').insert(
      input.pieces.map((p, i) => ({
        project_id: projectId,
        label: p.name || `Pièce ${i + 1}`,
        width: p.width,
        height: p.height,
        quantity: p.quantity || 1,
        rotatable: true,
        sort_order: i,
      })),
    );
    if (pieces.error) console.error('[whatsapp] project pieces not saved', dbError(pieces.error));

    const linked = await db.from('whatsapp_photo_reads').update({ project_id: projectId }).eq('id', input.readId);
    if (linked.error) console.error('[whatsapp] project not linked to its read', dbError(linked.error));
    return projectId;
  } catch (error) {
    console.error('[whatsapp] project not saved', describe(error));
    return null;
  }
}

/** One line's sizes corrected after the plan (comma-question.ts): the project's saved piece follows. Never throws. */
export async function updateWhatsappProjectPiece(db: SupabaseClient, readId: string, line: number, piece: ReadPiece): Promise<void> {
  try {
    const read = await db.from('whatsapp_photo_reads').select('project_id').eq('id', readId).maybeSingle();
    const projectId = (read.data as { project_id?: unknown } | null)?.project_id;
    if (read.error || typeof projectId !== 'string') return;
    const updated = await db.from('pieces').update({ width: piece.width, height: piece.height }).eq('project_id', projectId).eq('sort_order', line);
    if (updated.error) throw new Error(dbError(updated.error));
  } catch (error) {
    console.error('[whatsapp] project piece not updated', describe(error));
  }
}

/** The plan made again, on another panel (panel-change.ts) or with a size corrected (comma-question.ts): the read's project follows. Never throws. */
export async function updateWhatsappProjectPanel(
  db: SupabaseClient,
  readId: string,
  plan: { pieces: ReadPiece[]; sheet: ReadSheet; code: string },
): Promise<void> {
  try {
    const read = await db.from('whatsapp_photo_reads').select('project_id').eq('id', readId).maybeSingle();
    // No such column before 032, or no project: nothing to follow.
    if (read.error) return;
    const projectId = (read.data as { project_id?: unknown } | null)?.project_id;
    if (typeof projectId !== 'string') return;

    const current = await db.from('projects').select('options_json').eq('id', projectId).maybeSingle();
    if (current.error) throw new Error(dbError(current.error));
    const saved = ((current.data as { options_json?: Record<string, unknown> | null } | null)?.options_json ?? {}) as Record<string, unknown>;
    const photoKept = Array.isArray(saved.scans) && saved.scans.length > 0;
    const options = projectOptions(plan.pieces, plan.sheet, plan.code, new Date(), photoKept);
    // The name stays the sheet's (or the one the person gave it in the app).
    const name = typeof saved.projectName === 'string' ? saved.projectName : options.projectName;
    const updated = await db
      .from('projects')
      .update({
        sheet_width: plan.sheet.width,
        sheet_height: plan.sheet.height,
        options_json: { ...saved, ...options, projectName: name },
        updated_at: new Date().toISOString(),
      })
      .eq('id', projectId);
    if (updated.error) throw new Error(dbError(updated.error));
  } catch (error) {
    console.error('[whatsapp] project panel not updated', describe(error));
  }
}
