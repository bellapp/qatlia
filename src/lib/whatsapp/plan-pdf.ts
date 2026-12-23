/**
 * The plan to print, sent by the bot (spec docs/superpowers/specs/2026-12-20-whatsapp-pdf-design.md).
 *
 * Artisans got stuck printing their plan: 🔑, the site, the project, then the
 * PDF button (owner, 20/12/2026). Under each plan of an account, a 📄 button
 * (`pdf:<readId>`, copy.ts pdfButton) sends that read's plan as a WhatsApp
 * document: the site's own cut-plan PDF (src/lib/exports/cut-plan-pdf.ts),
 * built here with `botPlan` (no price, no currency, no material: the bot knows
 * none), for the same pieces and panel as the plan picture.
 *
 * Never a button that answers nothing:
 * - a read gone (expired, or not this number's): « not here any more » and 🔑;
 * - anything that fails on the way (a list too long to plan, the PDF not
 *   built or not stored, the document refused): the plan's link as text.
 * No credit is taken: the sheet is paid for, and exports are free.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import { PDF_COPY, loginOfferButton, type Lang } from '@/lib/whatsapp/copy';
import { deliver, describeError } from '@/lib/whatsapp/deliver';
import { buildCutPlanPdf } from '@/lib/exports/cut-plan-pdf';
import { ExportSchema, refusedFields } from '@/lib/exports/pdf-schema';
import { readForPdf } from '@/lib/whatsapp/photo-store';
import { atelierSheet, photoLink, previewPlanFor } from '@/lib/whatsapp/photo-summary';
import { storePlanPdf } from '@/lib/whatsapp/plan-pdf-store';
import { sendDocument } from '@/lib/whatsapp/send';
import { SEND_FAILED_KIND, recordOutbound } from '@/lib/whatsapp/store';

/** The document sent, in whatsapp_messages. */
export const PLAN_PDF_KIND = 'plan_pdf';

export type PlanPdfOutcome = 'sent' | 'link' | 'expired';

export async function sendPlanPdf(input: {
  db: SupabaseClient;
  config: WhatsAppConfig;
  waId: string;
  readId: string;
  lang: Lang;
  now: Date;
}): Promise<PlanPdfOutcome> {
  const { db, config, waId, readId, lang, now } = input;

  const read = await readForPdf(db, waId, readId, now).catch((error: unknown) => {
    console.error('[whatsapp] plan pdf: read not found', describeError(error));
    return null;
  });
  if (read === null || read === 'expired') {
    await deliver(db, config, waId, PDF_COPY.gone[lang], 'fixed', [loginOfferButton(lang)]);
    return 'expired';
  }

  const fallback = async (reason: string): Promise<PlanPdfOutcome> => {
    console.error(`[whatsapp] plan pdf not sent (${reason}), the link goes`);
    await deliver(db, config, waId, PDF_COPY.fallback(lang, photoLink(read.code)), 'fixed');
    return 'link';
  };

  // The plan made again, checked and drawn: anything that throws on the way
  // gives the link (never silence, final review 20/12).
  let bytes: ArrayBuffer;
  try {
    // The plan the bot drew for this read; a list too long for it is planned on the site.
    const plan = previewPlanFor(read.draft);
    if (!plan) return fallback('list too long');

    const sheet = atelierSheet(read.draft);
    // No costing: the bot's PDF shows no price (botPlan hides it anyway).
    const { costingInput: _costing, ...result } = plan;
    void _costing;
    const data = ExportSchema.safeParse({
      projectName: 'QatliA',
      material: '',
      displayUnit: 'cm',
      locale: lang,
      currency: 'MAD',
      sheet: { width: sheet.width, height: sheet.height, kerf: sheet.kerf, margin: sheet.margin },
      result,
    });
    if (!data.success) return fallback(`plan not exportable: ${refusedFields(data.error)}`);

    ({ bytes } = await buildCutPlanPdf(data.data, null, { botPlan: true }));
  } catch (error) {
    return fallback(`not built: ${describeError(error)}`);
  }

  const link = await storePlanPdf(db, read.code, new Uint8Array(bytes));
  if (!link) return fallback('not stored');

  const caption = PDF_COPY.caption[lang];
  const wamid = await sendDocument(config, waId, { link, filename: `QatliA_plan_${read.code}.pdf`, caption });
  if (wamid === null) {
    try {
      await recordOutbound(db, { waId, wamid: null, direction: 'bot', kind: SEND_FAILED_KIND, body: caption });
    } catch (error) {
      console.error('[whatsapp] could not record a failed send', describeError(error));
    }
    return fallback('document refused');
  }
  await recordOutbound(db, { waId, wamid, direction: 'bot', kind: PLAN_PDF_KIND, body: caption });
  return 'sent';
}
