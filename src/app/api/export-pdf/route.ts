import { NextResponse } from 'next/server';
import { ExportSchema, refusedFields } from '@/lib/exports/pdf-schema';
import { buildCutPlanPdf } from '@/lib/exports/cut-plan-pdf';
import { atelierForCurrentRequest } from '@/lib/atelier-server';
import { contentDispositionFor } from '@/lib/document-filename';

/**
 * The cut-plan PDF of the atelier (« تصدير تقرير PDF »). The PDF itself is
 * drawn by src/lib/exports/cut-plan-pdf.ts, which the WhatsApp bot uses too;
 * this route validates the request and reads the artisan's business.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = ExportSchema.safeParse(body);

    if (!parsed.success) {
      // Which fields, never their values: a refusal nobody can explain is how a
      // whole class of plans stayed without PDF (the large ones, 23/12/2026).
      console.error('PDF_EXPORT_REFUSED:', refusedFields(parsed.error));
      return NextResponse.json({ error: 'INVALID_DATA', details: parsed.error.format() }, { status: 400 });
    }

    // The artisan's business (« Mon entreprise »), when the account has one
    // saved. Any failure to read it means "no business": the export must
    // never fail, or change, because of it.
    const atelier = await atelierForCurrentRequest().catch(() => null);
    const business = atelier && atelier.name.trim() ? atelier : null;

    const { bytes, fileNames } = await buildCutPlanPdf(parsed.data, business);

    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': contentDispositionFor(fileNames),
      },
    });
  } catch (error: unknown) {
    // Locale isn't reliably known here (a malformed request body can throw
    // before `parsed.data.locale` is ever read), so this stays an internal,
    // English technical message — matching the `error` code above it
    // ('PDF_EXPORT_FAILED'), not customer-facing catalog copy. The detail
    // itself (which can carry a stack trace or other internal information)
    // is logged server-side only; the response body carries nothing but the
    // stable, machine-readable error code, never `error.message` — an
    // unhandled exception here must never leak internals to the caller.
    console.error('PDF_EXPORT_FAILED:', error);
    return NextResponse.json({ error: 'PDF_EXPORT_FAILED' }, { status: 500 });
  }
}
