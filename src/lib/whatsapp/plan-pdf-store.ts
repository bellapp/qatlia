/**
 * The plan to print kept as a file for WhatsApp to fetch (the 📄 button,
 * src/lib/whatsapp/plan-pdf.ts).
 *
 * The same model as the plan picture (plan-picture-store.ts): WhatsApp gave up
 * on a picture drawn on the fly (« (#131053) Media upload error », 21/11/2026)
 * while static files go through at once. The webhook builds the PDF once to
 * check it, stores those bytes in a public Supabase Storage bucket made on
 * first use, and sends the document by that file's link. The file goes with
 * the read when it expires or is replaced (photo-store.ts).
 *
 * Never throws: a failure gives null, and the artisan gets the plan's link instead.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export const PLAN_PDF_BUCKET = 'whatsapp-pdfs';

type StorageOwner = Pick<SupabaseClient, 'storage'> | Record<string, unknown>;
type StorageError = { message?: string; statusCode?: string | number } | null;

const fileOf = (code: string) => `${code}.pdf`;

function bucketMissing(error: StorageError): boolean {
  return !!error && (String(error.statusCode) === '404' || /bucket not found/i.test(error.message ?? ''));
}

/** Stores `bytes` (a PDF) as <code>.pdf; its public link, or null. */
export async function storePlanPdf(db: StorageOwner, code: string, bytes: Uint8Array): Promise<string | null> {
  const storage = (db as Partial<SupabaseClient>).storage;
  if (!storage) return null;
  try {
    const bucket = storage.from(PLAN_PDF_BUCKET);
    const upload = () => bucket.upload(fileOf(code), bytes, { contentType: 'application/pdf', upsert: true, cacheControl: '86400' });
    let { error } = await upload();
    if (bucketMissing(error as StorageError)) {
      const created = await storage.createBucket(PLAN_PDF_BUCKET, {
        public: true,
        fileSizeLimit: 10 * 1024 * 1024,
        allowedMimeTypes: ['application/pdf'],
      });
      if (created.error) console.error('[whatsapp] plan pdf bucket not created', created.error.message);
      ({ error } = await upload());
    }
    if (error) {
      console.error('[whatsapp] plan pdf not stored', (error as StorageError)?.message ?? 'unknown error');
      return null;
    }
    return bucket.getPublicUrl(fileOf(code)).data.publicUrl || null;
  } catch (error) {
    console.error('[whatsapp] plan pdf not stored', error instanceof Error ? error.message : 'unknown error');
    return null;
  }
}

/** Removes the stored PDFs of these codes; a failure is only logged. */
export async function removePlanPdfs(db: StorageOwner, codes: string[]): Promise<void> {
  const storage = (db as Partial<SupabaseClient>).storage;
  if (!storage || codes.length === 0) return;
  try {
    const { error } = await storage.from(PLAN_PDF_BUCKET).remove(codes.map(fileOf));
    if (error) console.error('[whatsapp] plan pdfs not removed', error.message);
  } catch (error) {
    console.error('[whatsapp] plan pdfs not removed', error instanceof Error ? error.message : 'unknown error');
  }
}
