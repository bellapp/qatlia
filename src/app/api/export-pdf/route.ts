import { NextResponse } from 'next/server';
import { GState, jsPDF, type TextOptionsLight } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { fromCanonicalCm } from '@/lib/units';
import { EDGE_COLOR, EDGE_DASH_CM, EDGE_INSET_PDF_CM, EDGE_STROKE_CM, edgeLines, edgeSidesOnPlan, hasEdgeLines } from '@/lib/cutting/edge-lines';
import { PDF_MEASURES, scaleMeasures, shortMeasure, sideMeasures } from '@/lib/cutting/side-measures';
import { HANDLE_STRIP_CM, planHandleSides, planProfileWidth } from '@/lib/cutting/handle-panel';
import { ExportSchema } from '@/lib/exports/pdf-schema';
import { computeCostBreakdown } from '@/lib/costing';
import { buildCostDetail, hasLaborCharge } from '@/lib/cost-detail';
import { pdfCatalogFor } from '@/lib/exports/pdf-catalog';
import { buildPieceList, type PieceListRow } from '@/lib/exports/piece-list';
import { formatExportMoney } from '@/lib/exports/currency-labels';
import {
  registerAmiriFont,
  payloadNeedsArabicFont,
  drawContentAwareText,
  arabicSafeCellHooks,
  measureContentAwareText,
  latinTailSegments,
  NOT_REGISTERED,
} from '@/lib/exports/pdf-fonts';
import { validateLogoDataUrl } from '@/lib/exports/quotation-logo';
import { atelierForCurrentRequest } from '@/lib/atelier-server';
import { contentDispositionFor, cutPlanFileNames } from '@/lib/document-filename';
import { formatDateTime, translate } from '@/i18n';
import { edgeBandingLabelKey, materialLabelKey } from '@/i18n/domain';

/** Every direct label/table font in this route: Arabic content switches to
 * the embedded Amiri font for its own draw call only (see
 * drawContentAwareText/arabicSafeCellHooks in pdf-fonts.ts) — the base font
 * for borders, layout and every non-Arabic string stays plain Helvetica in
 * every locale, since it needs no embedding at all. */
const BASE_FONT = 'helvetica';

/**
 * Modèle QatlIA Pro (Débit Industriel avec Cotation Précise des Chutes & Colonnes Traversantes)
 *
 * Every customer-facing label in this route is drawn from `cat` (the
 * fr/en/ar catalog in src/lib/exports/pdf-catalog.ts), selected by the
 * artisan's own atelier locale (see `locale` in pdf-schema.ts). See
 * src/lib/exports/pdf-fonts.ts for how Arabic text gets a real embedded
 * font, correct letter-shaping and correct visual (left-to-right drawing)
 * order instead of tofu or a naively reversed string.
 */
/** The measures of the plan, in points: readable at the saw, whatever the panel. */
const MEASURE_MIN_PT = 4.2;
const MEASURE_MAX_PT = 9;
const MM_PER_PT = 25.4 / 72;
/** « Panneaux utilisés » of a plan of several sizes: font of its cells and header (pt), side padding (mm), and slack kept on each cell's text width. */
const MIXED_TABLE_FONT_PT = 6.8;
const MIXED_TABLE_SIDE_MM = 0.5;
const MIXED_TABLE_SLACK_MM = 0.3;
/** How opaque the profile is drawn: the measures over it stay readable in print. */
const HANDLE_PROFILE_OPACITY = 0.45;
/** The vertical « sens du ramage » label: its baseline this far (mm) right of the arrow, so its 6.5 pt letters clear the arrowhead. */
const GRAIN_LABEL_BASELINE_MM = 4;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = ExportSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: 'INVALID_DATA', details: parsed.error.format() }, { status: 400 });
    }

    const { projectName, material, sheet, result, displayUnit, locale, currency } = parsed.data;
    // Amounts and labels in the account currency the atelier priced the plan in.
    const cat = pdfCatalogFor(locale, currency);

    // Input geometry (sheet/pieces/offcuts) is always canonical centimetres —
    // there is no magnitude-based mm/cm guessing here. `fmt` is the only
    // place a value is converted, and only for a human-readable label;
    // every calculation below stays in cm (converted to m² by /10000, to
    // metres by /100), regardless of the artisan's chosen `displayUnit`.
    // Dimension/percentage/money labels are deliberately *not* run through
    // locale-aware number formatting: they must stay visually
    // left-to-right and byte-identical across locales (see pdf-fonts.ts's
    // drawContentAwareText, which leaves any string with no Arabic script in
    // it — every one of these — completely unchanged).
    const fmt = (valueCm: number) => fromCanonicalCm(valueCm, displayUnit).toFixed(1);
    const toM2 = (w: number, h: number) => (w * h) / 10_000;
    const fmtMad = (value: number) => formatExportMoney(value, currency);
    /** A quantity or rate with at most `decimals` decimals, trailing zeros dropped (2,9768 ; 6,3 ; 8). */
    const fmtNumber = (value: number, decimals: number) =>
      String(Number(value.toFixed(decimals))).replace('.', ',');

    // « Sans chants » : a drawing choice. The price comes from costingInput, untouched.
    if (!parsed.data.showEdges) {
      for (const placed of result.placedPieces) placed.edges = undefined;
    }

    // The half panel the plan ends with (see OptimizationResult.halfPanel). One
    // that is not a sheet of this plan reads as absent: a plan of whole panels.
    const halfPanel =
      result.halfPanel && result.halfPanel.sheetIndex < result.sheetsUsed && result.halfPanel.width > 0 && result.halfPanel.height > 0
        ? result.halfPanel
        : undefined;
    // A plan that mixes panel sizes says the size of each sheet (`sheetSizes`, see
    // OptimizationResult in the payload); an older page does not, and every sheet
    // is then the panel's, but for the half.
    const sheetSizes = result.sheetSizes;
    /** Size of the panel sheet `index` is cut from: its own, else the half's, else the stock panel's. */
    const sizeOfSheet = (index: number): { width: number; height: number } => {
      const own = sheetSizes?.[index];
      if (own && own.width > 0 && own.height > 0) return { width: own.width, height: own.height };
      return halfPanel && index === halfPanel.sheetIndex ? { width: halfPanel.width, height: halfPanel.height } : { width: sheet.width, height: sheet.height };
    };
    const sameSize = (a: { width: number; height: number }, b: { width: number; height: number }) =>
      Math.abs(a.width - b.width) < 1e-6 && Math.abs(a.height - b.height) < 1e-6;
    /** The sheets of the plan by size (the half on its own line), in order of first appearance: the main panel first. */
    const sizeGroups: { width: number; height: number; half: boolean; count: number }[] = [];
    for (let s = 0; s < result.sheetsUsed; s++) {
      const size = sizeOfSheet(s);
      const half = halfPanel?.sheetIndex === s;
      const group = sizeGroups.find((g) => g.half === half && sameSize(g, size));
      if (group) group.count += 1;
      else sizeGroups.push({ ...size, half, count: 1 });
    }
    /** The plan holds a panel that is neither the stock panel's size nor the half: several sizes, one line each. */
    const mixedSizes = sizeGroups.some((g) => !g.half && !sameSize(g, sheet));
    /** The plan as the screen reads it for the handle profiles: each sheet says the ones it keeps. */
    const handlePlan = { ...result, sheets: sheetSizes };
    /** Panels the plan takes: « 3,5 » with a half (a dot outside French), the whole count otherwise. */
    const panelsCount: string | number = halfPanel
      ? locale === 'fr'
        ? fmtNumber(result.sheetsUsed - 0.5, 1)
        : String(Number((result.sheetsUsed - 0.5).toFixed(1)))
      : result.sheetsUsed;

    const sheetAreaM2 = toM2(sheet.width, sheet.height);
    // Each sheet at its own size: the half counts for its own area.
    const totalSheetsAreaM2 = sizeGroups.reduce((sum, g) => sum + toM2(g.width, g.height) * g.count, 0);
    const totalPiecesAreaM2 = result.placedPieces.reduce((sum, p) => sum + toM2(p.width, p.height), 0);
    const globalWasteRate = totalSheetsAreaM2 > 0 ? ((totalSheetsAreaM2 - totalPiecesAreaM2) / totalSheetsAreaM2) * 100 : 0;

    // Non-reusable waste is measured directly from the optimizer's own
    // reusable-offcut classification (see Offcut.isReusable in
    // src/lib/cutting/binpacking.ts), not an invented cap/multiplier.
    const nonReusableOffcutAreaM2 = result.offcuts
      .filter((o) => !o.isReusable)
      .reduce((sum, o) => sum + o.areaM2, 0);
    const nonReusableWasteRate = totalSheetsAreaM2 > 0 ? (nonReusableOffcutAreaM2 / totalSheetsAreaM2) * 100 : 0;

    // This route never renders `result.costBreakdown` directly — a client
    // could submit any figure there, forged or stale, independent of the
    // components that are supposed to sum to it. Instead it recomputes the
    // breakdown itself, from `result.costingInput` (the exact input the
    // optimizer passed to computeCostBreakdown — see
    // OptimizationResult.costingInput in src/lib/cutting/binpacking.ts),
    // through the same single shared calculator. When no costingInput is
    // present (e.g. a legacy 1D plan, which never had pricing wired up),
    // the cost is reported unavailable rather than falling back to whatever
    // totals the client happened to submit.
    const costBreakdown = result.costingInput ? computeCostBreakdown(result.costingInput) : undefined;

    interface SheetPattern {
      patternId: string;
      sheetIndices: number[];
      count: number;
      pieces: typeof result.placedPieces;
      offcuts: typeof result.offcuts;
      wasteRate: number;
      /** The size of the panel sheet this drawing is cut from. */
      size: { width: number; height: number };
      /** This drawing is the half panel's. */
      half: boolean;
    }

    const patternsMap = new Map<string, SheetPattern>();
    for (let s = 0; s < result.sheetsUsed; s++) {
      const sPieces = result.placedPieces.filter((p) => p.sheetIndex === s);
      const sOffcuts = result.offcuts ? result.offcuts.filter((o) => o.sheetIndex === s) : [];
      const isHalf = halfPanel?.sheetIndex === s;
      const size = sizeOfSheet(s);

      // Signature precision only needs to distinguish patterns; rounding to
      // the nearest 0.1cm (an mm-equivalent step) is unrelated to `displayUnit`.
      // The half is a drawing of its own, even laid out like a whole sheet. So is a
      // sheet of another size, and a J sheet with one handle only: the same layout
      // on two sizes is two drawings. A plan that says no size per sheet (an older
      // page) keeps the signature it always had.
      const own = sheetSizes?.[s];
      const sizeMark = own ? `${Math.round(size.width * 10)}x${Math.round(size.height * 10)}${own.handleProfiles === 'left' ? 'L' : ''}|` : '';
      const signature = (isHalf ? 'half|' : '') + sizeMark + sPieces
        .map((p) => {
          // The chants count too: two panels cut alike but banded differently are two drawings.
          const sides = edgeSidesOnPlan(p);
          const banded = `${sides.top ? 't' : ''}${sides.right ? 'r' : ''}${sides.bottom ? 'b' : ''}${sides.left ? 'l' : ''}`;
          // On a handle plan the profiled side counts too; a plain plan's signature is unchanged.
          const handle = p.handleSide ? `h${p.handleSide[0]}` : '';
          return `${Math.round(p.width * 10)}x${Math.round(p.height * 10)}@${Math.round(p.x)}_${Math.round(p.y)}${banded}${handle}`;
        })
        .sort()
        .join('|');

      const sArea = sPieces.reduce((sum, p) => sum + toM2(p.width, p.height), 0);
      const ownAreaM2 = toM2(size.width, size.height);
      const sWaste = ownAreaM2 > 0 ? Math.max(0, ((ownAreaM2 - sArea) / ownAreaM2) * 100) : 0;

      if (patternsMap.has(signature)) {
        const existing = patternsMap.get(signature)!;
        existing.count += 1;
        existing.sheetIndices.push(s);
      } else {
        patternsMap.set(signature, {
          patternId: signature,
          sheetIndices: [s],
          count: 1,
          pieces: sPieces,
          offcuts: sOffcuts,
          wasteRate: sWaste,
          size,
          half: isHalf,
        });
      }
    }

    const uniquePatterns = Array.from(patternsMap.values());

    interface AggregatedPiece {
      num: number;
      material: string;
      dim: string;
      quantity: number;
    }
    const aggMap = new Map<string, AggregatedPiece>();
    let pNum = 1;
    for (const p of result.placedPieces) {
      const key = `${fmt(p.height)} × ${fmt(p.width)} ${displayUnit}`;
      if (aggMap.has(key)) {
        aggMap.get(key)!.quantity += 1;
      } else {
        aggMap.set(key, {
          num: pNum++,
          material: material.toUpperCase(),
          dim: key,
          quantity: 1,
        });
      }
    }
    const debitList = Array.from(aggMap.values());
    const totalDebitQty = debitList.reduce((s, p) => s + p.quantity, 0);

    // The piece sheet (no price): the artisan's own lines. Bars (1D) have none.
    const pieceList = result.cutMode === '1d' ? null : buildPieceList(result.placedPieces);
    /** Pages of that sheet: their header leaves the currency out. */
    const pieceListPages = new Set<number>();

    // The artisan's business (« Mon entreprise »), when the account has one
    // saved. Any failure to read it means "no business": the export must
    // never fail, or change, because of it.
    const atelier = await atelierForCurrentRequest().catch(() => null);
    const business = atelier && atelier.name.trim() ? atelier : null;
    // The logo is validated again right here, whatever was validated on save,
    // and is never logged.
    const businessLogoCheck = business?.logoDataUrl ? validateLogoDataUrl(business.logoDataUrl) : null;
    const businessLogo = businessLogoCheck?.ok ? businessLogoCheck : null;

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    // Lazily embeds the Amiri font (see src/lib/exports/pdf-fonts.ts) only
    // when this specific payload can actually need Arabic glyphs: locale
    // 'ar' (every ar-catalog string is Arabic), or an artisan-typed Arabic
    // projectName/material even in a French/English-locale export. A
    // pure-Latin fr/en export never decodes or embeds the font at all.
    // The price detail also prints the artisan's own panel names and colours.
    const panelTexts = (result.costingInput?.material.sheets ?? []).flatMap((line) => [line.label ?? '', line.color ?? '']);
    const fontRegistration = payloadNeedsArabicFont(locale, projectName, material, business?.name ?? '', business?.phone ?? '', ...panelTexts, ...(pieceList?.rows.map((row) => row.name) ?? []))
      ? await registerAmiriFont(doc)
      : NOT_REGISTERED;
    const cellHooks = arabicSafeCellHooks(doc, fontRegistration);

    // Every doc.text(...) call in this route goes through here instead of
    // calling doc.text directly: drawContentAwareText is a no-op (beyond
    // stripping stray bidi control characters) for any string with no
    // Arabic script in it (the overwhelming majority — every plain
    // dimension, percentage and MAD figure), and switches to the embedded
    // Amiri font, shapes and bidi-reorders the rest, restoring the prior
    // font immediately after (see its doc comment in pdf-fonts.ts).
    const drawText = (text: string, x: number, y: number, options?: TextOptionsLight) => {
      drawContentAwareText(doc, fontRegistration, text, x, y, options);
    };

    /** Dark grey fill (51, 65, 85), see-through while `on`; back to the plain opaque state after. */
    const setHandleTint = (on: boolean) => {
      doc.setGState(new GState({ opacity: on ? HANDLE_PROFILE_OPACITY : 1 }));
      if (on) doc.setFillColor(51, 65, 85);
    };

    const today = formatDateTime(locale, new Date(), { day: '2-digit', month: '2-digit', year: 'numeric' });

    /** Width of `text` as drawText would draw it, in the font and size currently set. */
    const drawnTextWidth = (text: string) => measureContentAwareText(doc, fontRegistration, text);

    /**
     * The measures of a piece or an offcut, each along its side
     * (src/lib/cutting/side-measures.ts). `box` is in millimetres on the page,
     * `size` in centimetres. The turned text is placed by hand: jsPDF's own
     * centering ignores the angle.
     */
    const drawMeasures = (box: { x: number; y: number; width: number; height: number }, size: { width: number; height: number }, scale: number) => {
      const { width, height } = sideMeasures(
        box,
        { width: shortMeasure(fmt(size.width)), height: shortMeasure(fmt(size.height)) },
        { ...scaleMeasures(PDF_MEASURES, scale), minFont: MEASURE_MIN_PT * MM_PER_PT, maxFont: MEASURE_MAX_PT * MM_PER_PT }
      );
      if (width) {
        doc.setFontSize(width.font / MM_PER_PT);
        drawText(width.text, width.x - drawnTextWidth(width.text) / 2, width.y + width.thickness / 2);
      }
      if (height) {
        doc.setFontSize(height.font / MM_PER_PT);
        drawText(height.text, height.x + height.thickness / 2, height.y + drawnTextWidth(height.text) / 2, { angle: 90 });
      }
    };

    /** `text` shortened with a trailing ellipsis until it fits `maxWidth` (font and size already set). */
    const fitText = (text: string, maxWidth: number) => {
      if (drawnTextWidth(text) <= maxWidth) return text;
      const chars = Array.from(text);
      while (chars.length > 0 && drawnTextWidth(`${chars.join('').trimEnd()}…`) > maxWidth) chars.pop();
      return `${chars.join('').trimEnd()}…`;
    };

    /** Left of the header frame, in place of the QatliA brand: logo, business name and phone. */
    const drawBusinessIdentity = (pW: number) => {
      let textX = 16;
      if (businessLogo) {
        // Fitted inside a 12 x 12 mm box, aspect ratio kept (same rule as the quotation).
        const box = 12;
        const scale = Math.min(box / businessLogo.width, box / businessLogo.height, 1);
        const w = businessLogo.width * scale;
        const h = businessLogo.height * scale;
        try {
          doc.addImage(
            businessLogo.bytes,
            businessLogo.mime === 'image/png' ? 'PNG' : 'JPEG',
            16 + (box - w) / 2,
            11.5 + (box - h) / 2,
            w,
            h
          );
          textX = 16 + box + 2;
        } catch {
          // A logo that fails to embed must never fail the export (and is never logged).
          console.error('PDF_LOGO_EMBED_FAILED');
        }
      }
      // Stops short of the central project title block.
      const maxWidth = pW / 2 - 40 - textX;
      const phone = business?.phone?.trim() ?? '';

      doc.setFont(BASE_FONT, 'bold');
      doc.setFontSize(9);
      doc.setTextColor(30, 58, 95);
      drawText(fitText(business?.name.trim() ?? '', maxWidth), textX, phone ? 16 : 18);

      if (phone) {
        doc.setFont(BASE_FONT, 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        drawText(fitText(phone, maxWidth), textX, 21);
      }
    };

    /**
     * Footer of the current page of a business PDF: page number and QatliA
     * signature, centred. Uses the page's real size: portrait pages can follow
     * the first one when a table overflows, so the page number says nothing
     * about the orientation.
     */
    const drawBusinessFooter = (pageNum: number, totalPgs: number) => {
      const pW = doc.internal.pageSize.getWidth();
      const pH = doc.internal.pageSize.getHeight();
      doc.setFont(BASE_FONT, 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      // Two segments, each drawn on its own so that Arabic and Latin runs never
      // get mixed into one bidi pass: `page · signature` reads left to right in
      // fr/en, and right to left in ar (page indicator on the right). The whole
      // line stays centred on the page.
      // An Arabic signature carries a Latin tail (`QatliA · qatlia.ma`): it is its
      // own segment too, since an Arabic and a Latin run never lay out correctly together.
      const signature = latinTailSegments(cat.madeWith).flatMap((segment, index) => (index === 0 ? [segment] : [' ', segment]));
      const segments = [cat.pageIndicator(pageNum, totalPgs), ' · ', ...signature];
      const visual = locale === 'ar' ? [...segments].reverse() : segments;
      const widths = visual.map((segment) => drawnTextWidth(segment));
      let x = pW / 2 - widths.reduce((sum, width) => sum + width, 0) / 2;
      visual.forEach((segment, index) => {
        drawText(segment, x, pH - 6);
        x += widths[index];
      });
    };

    const drawQatliaHeader = (pageNum: number, totalPgs: number) => {
      // The page's real size: an overflow page or the piece sheet can be portrait
      // after the first one, so the page number says nothing about the orientation.
      const pW = doc.internal.pageSize.getWidth();
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.rect(14, 10, pW - 28, 15);

      if (business) {
        drawBusinessIdentity(pW);
      } else {
        doc.setFont(BASE_FONT, 'bold');
        doc.setFontSize(9);
        doc.setTextColor(30, 58, 95);
        drawText(cat.brand, 16, 15);

        doc.setFont(BASE_FONT, 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        drawText(cat.tagline, 16, 19);
        drawText(cat.pageIndicator(pageNum, totalPgs), 16, 23);
      }

      doc.setFont(BASE_FONT, 'bold');
      doc.setFontSize(13);
      doc.setTextColor(0, 0, 0);
      drawText(projectName.toUpperCase(), pW / 2, 19, { align: 'center' });

      doc.setFont(BASE_FONT, 'normal');
      doc.setFontSize(8);
      doc.setTextColor(0, 0, 0);
      drawText(today, pW - 16, 15, { align: 'right' });
      if (!pieceListPages.has(pageNum)) {
        doc.setFont(BASE_FONT, 'bold');
        doc.setTextColor(245, 166, 35);
        drawText(cat.currencyLabel, pW - 16, 21, { align: 'right' });
      }
    };

    // PAGE 1
    const pW1 = 210;
    doc.setFillColor(245, 247, 250);
    doc.setDrawColor(30, 58, 95);
    doc.setLineWidth(0.4);
    doc.rect(14, 28, pW1 - 28, 10, 'FD');

    doc.setFont(BASE_FONT, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 58, 95);
    drawText(cat.totalCostLabel, 18, 34.5);

    doc.setFontSize(9.5);
    doc.setTextColor(30, 58, 95);
    drawText(costBreakdown ? fmtMad(costBreakdown.subtotal) : cat.costUnavailable, pW1 - 18, 34.5, { align: 'right' });

    doc.setFont(BASE_FONT, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    drawText(cat.cuttingList.title, 14, 43);

    const debitRows = debitList.map((d) => [d.num, d.material, d.dim, d.quantity]);
    debitRows.push(['', cat.cuttingList.total, '', totalDebitQty]);

    autoTable(doc, {
      startY: 45,
      margin: { left: 14 },
      tableWidth: 88,
      head: [['', cat.cuttingList.columnMaterial, cat.cuttingList.columnDimension(displayUnit), cat.cuttingList.columnQuantity]],
      body: debitRows,
      theme: 'plain',
      headStyles: {
        font: BASE_FONT,
        fontSize: 7.5,
        fontStyle: 'bold',
        textColor: [0, 0, 0],
        cellPadding: 1.2,
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.2, bottom: 0.2, left: 0, right: 0 },
      },
      styles: {
        font: BASE_FONT,
        fontSize: 6.8,
        cellPadding: 1.0,
        textColor: [0, 0, 0],
      },
      columnStyles: {
        0: { halign: 'left', cellWidth: 7 },
        1: { halign: 'left', cellWidth: 20 },
        2: { halign: 'center', cellWidth: 38 },
        3: { halign: 'right', cellWidth: 20 },
      },
      ...cellHooks,
    });

    const debitFinalY = ((doc as unknown) as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

    doc.setFont(BASE_FONT, 'bold');
    doc.setFontSize(9.5);
    drawText(cat.panelsUsed.title, 108, 43);

    // A plan of several sizes: one line per size (size, count, area, price), the
    // main panel first, then the stock rows in the order of the list. The price of
    // a size is what its lines of the recomputed costing come to; without costing
    // it is not calculated, never guessed.
    const priceOfSize = (group: { width: number; height: number; half: boolean }): string => {
      if (!result.costingInput) return cat.costUnavailable;
      // The groups of the price detail (src/lib/cost-detail.ts), each priced through the shared calculator.
      const groups = buildCostDetail(result.costingInput).panels.filter(
        (panel) =>
          panel.widthCm !== undefined &&
          panel.heightCm !== undefined &&
          (panel.half === true) === group.half &&
          sameSize({ width: panel.widthCm, height: panel.heightCm }, group)
      );
      return groups.length > 0 ? fmtMad(groups.reduce((sum, panel) => sum + panel.total, 0)) : cat.costUnavailable;
    };
    const panelsUsedBody = mixedSizes
      ? sizeGroups.map((group) => [
          material.toUpperCase(),
          group.half ? cat.panelsUsed.halfPanelReference : cat.panelsUsed.stockRaw,
          `${fmt(group.height)} × ${fmt(group.width)} ${displayUnit}`,
          group.count,
          `${(toM2(group.width, group.height) * group.count).toFixed(2)} m²`,
          priceOfSize(group),
        ])
      : null;

    // Six columns in 88 mm. The figures (size, count, area, price) take the room
    // they need on one line, measured with the font they are drawn in; what is
    // left goes to the material and the reference, which may wrap on a long word.
    const panelsUsedHead = [
      cat.panelsUsed.columnMaterial,
      cat.panelsUsed.columnReference,
      cat.panelsUsed.columnDimension(displayUnit),
      cat.panelsUsed.columnQuantity,
      cat.panelsUsed.columnArea,
      cat.detail.columnAmount,
    ];
    const mixedColumnWidths = (rows: (string | number)[][]): number[] => {
      const TABLE_WIDTH = 88;
      const sides = 2 * MIXED_TABLE_SIDE_MM;
      const widthOf = (text: string, style: 'normal' | 'bold') => {
        doc.setFont(BASE_FONT, style);
        doc.setFontSize(MIXED_TABLE_FONT_PT);
        return drawnTextWidth(text) + sides + MIXED_TABLE_SLACK_MM;
      };
      const body = (column: number) => Math.max(...rows.map((row) => widthOf(String(row[column]), 'normal')));
      const head = (column: number) => widthOf(panelsUsedHead[column], 'bold');
      // The size's own title may wrap on two lines; the others stay on one.
      const figures = [body(2), Math.max(body(3), head(3)), Math.max(body(4), head(4)), Math.max(body(5), head(5))];
      const needs = [head(0), head(1)];
      const room = TABLE_WIDTH - figures.reduce((sum, width) => sum + width, 0);
      // Never so little left that the two text columns vanish.
      const text = Math.max(room, 16);
      const scale = room < 16 ? (TABLE_WIDTH - 16) / (TABLE_WIDTH - room) : 1;
      const needTotal = needs[0] + needs[1];
      return [(text * needs[0]) / needTotal, (text * needs[1]) / needTotal, ...figures.map((width) => width * scale)];
    };
    const panelsUsedWidths = panelsUsedBody ? mixedColumnWidths(panelsUsedBody) : null;

    autoTable(doc, {
      startY: 45,
      margin: { left: 108 },
      tableWidth: 88,
      head: [panelsUsedBody ? panelsUsedHead : panelsUsedHead.slice(0, 5)],
      body: panelsUsedBody ?? (halfPanel
        ? [
            // The whole panels, then the half on a line of its own.
            ...(result.sheetsUsed > 1
              ? [
                  [
                    material.toUpperCase(),
                    cat.panelsUsed.stockRaw,
                    `${fmt(sheet.height)} × ${fmt(sheet.width)} ${displayUnit}`,
                    result.sheetsUsed - 1,
                    `${(sheetAreaM2 * (result.sheetsUsed - 1)).toFixed(2)} m²`,
                  ],
                ]
              : []),
            [
              material.toUpperCase(),
              cat.panelsUsed.halfPanelReference,
              `${fmt(halfPanel.height)} × ${fmt(halfPanel.width)} ${displayUnit}`,
              1,
              `${toM2(halfPanel.width, halfPanel.height).toFixed(2)} m²`,
            ],
          ]
        : [
            [
              material.toUpperCase(),
              cat.panelsUsed.stockRaw,
              `${fmt(sheet.height)} × ${fmt(sheet.width)} ${displayUnit}`,
              result.sheetsUsed,
              `${totalSheetsAreaM2.toFixed(2)} m²`,
            ],
          ]),
      theme: 'plain',
      headStyles: {
        font: BASE_FONT,
        fontSize: panelsUsedBody ? MIXED_TABLE_FONT_PT : 7.5,
        fontStyle: 'bold',
        textColor: [0, 0, 0],
        cellPadding: panelsUsedBody ? { top: 1.2, bottom: 1.2, left: MIXED_TABLE_SIDE_MM, right: MIXED_TABLE_SIDE_MM } : 1.2,
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.2, bottom: 0.2, left: 0, right: 0 },
      },
      styles: {
        font: BASE_FONT,
        fontSize: 6.8,
        // Six columns in the same 88 mm: tighter sides, so a price stays on one line.
        cellPadding: panelsUsedBody ? { top: 1.0, bottom: 1.0, left: MIXED_TABLE_SIDE_MM, right: MIXED_TABLE_SIDE_MM } : 1.0,
        textColor: [0, 0, 0],
      },
      // With a half, the reference column is wider: « Demi-panneau » on one line.
      columnStyles: panelsUsedWidths
        ? {
            0: { halign: 'left', cellWidth: panelsUsedWidths[0] },
            1: { halign: 'center', cellWidth: panelsUsedWidths[1] },
            2: { halign: 'center', cellWidth: panelsUsedWidths[2] },
            3: { halign: 'right', cellWidth: panelsUsedWidths[3] },
            4: { halign: 'right', cellWidth: panelsUsedWidths[4] },
            5: { halign: 'right', cellWidth: panelsUsedWidths[5] },
          }
        : halfPanel
        ? {
            0: { halign: 'left', cellWidth: 14 },
            1: { halign: 'center', cellWidth: 20 },
            2: { halign: 'center', cellWidth: 26 },
            3: { halign: 'right', cellWidth: 12 },
            4: { halign: 'right', cellWidth: 16 },
          }
        : {
            0: { halign: 'left', cellWidth: 16 },
            1: { halign: 'center', cellWidth: 16 },
            2: { halign: 'center', cellWidth: 28 },
            3: { halign: 'right', cellWidth: 12 },
            4: { halign: 'right', cellWidth: 14 },
          },
      ...cellHooks,
    });

    const panelsFinalY = ((doc as unknown) as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

    const planCutStartY = Math.max(debitFinalY, panelsFinalY) + 8;
    doc.setFont(BASE_FONT, 'bold');
    doc.setFontSize(9.5);
    drawText(cat.cutPlans.title, 14, planCutStartY - 2);

    const planCutRows = uniquePatterns.map((pat, idx) => [
      idx + 1,
      material.toUpperCase(),
      cat.cutPlans.stockReference,
      `${fmt(pat.size.height)} × ${fmt(pat.size.width)} ${displayUnit}`,
      pat.count,
      pat.pieces.length,
      `${pat.wasteRate.toFixed(2)} %`,
    ]);
    planCutRows.push(['', cat.cutPlans.total, '', '', panelsCount, totalDebitQty, `${globalWasteRate.toFixed(2)} %`]);

    autoTable(doc, {
      startY: planCutStartY,
      margin: { left: 14, right: 14 },
      head: [
        [
          '',
          cat.cutPlans.columnMaterial,
          cat.cutPlans.columnReference,
          cat.cutPlans.columnDimension(displayUnit),
          cat.cutPlans.columnQuantity,
          cat.cutPlans.columnPieces,
          cat.cutPlans.columnWasteRate,
        ],
      ],
      body: planCutRows,
      theme: 'plain',
      headStyles: {
        font: BASE_FONT,
        fontSize: 7.5,
        fontStyle: 'bold',
        textColor: [0, 0, 0],
        cellPadding: 1.2,
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.2, bottom: 0.2, left: 0, right: 0 },
      },
      styles: {
        font: BASE_FONT,
        fontSize: 6.8,
        cellPadding: 1.2,
        textColor: [0, 0, 0],
      },
      columnStyles: {
        0: { halign: 'left', cellWidth: 6 },
        1: { halign: 'left', cellWidth: 22 },
        2: { halign: 'center', cellWidth: 24 },
        3: { halign: 'center', cellWidth: 32 },
        4: { halign: 'right', cellWidth: 16 },
        5: { halign: 'right', cellWidth: 16 },
        6: { halign: 'right', cellWidth: 28 },
      },
      ...cellHooks,
    });

    const plansFinalY = ((doc as unknown) as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

    const recapStartY = plansFinalY + 8;
    doc.setFont(BASE_FONT, 'bold');
    doc.setFontSize(9.5);
    drawText(cat.recap.title, 14, recapStartY - 2);

    // Technical (left) and financial (right) columns are independent lists —
    // the financial figures come from the `costBreakdown` recomputed above
    // from `result.costingInput` (see src/lib/costing.ts), never from
    // `result.costBreakdown` as submitted.
    const technicalRows: [string, string | number][] = [
      [cat.recap.sheetsUsedLabel, panelsCount],
      [cat.recap.cutPlansCountLabel, uniquePatterns.length],
      [cat.recap.totalSheetAreaLabel, `${totalSheetsAreaM2.toFixed(2)} m²`],
      [cat.recap.totalPiecesAreaLabel, `${totalPiecesAreaM2.toFixed(2)} m²`],
      [cat.recap.wasteRateLabel, `${globalWasteRate.toFixed(2)} %`],
      [cat.recap.nonReusableWasteRateLabel, `${nonReusableWasteRate.toFixed(2)} %`],
      [cat.recap.linearCutLabel, `${result.totalLinearCutMeters.toFixed(2)} m`],
      [cat.recap.materialYieldLabel, `${(100 - globalWasteRate).toFixed(1)} %`],
    ];
    const financialRows: [string, string][] = costBreakdown
      ? [
          [cat.recap.materialCostLabel, fmtMad(costBreakdown.materialCost)],
          [cat.recap.edgeCostLabel, fmtMad(costBreakdown.edgeCost)],
          [cat.recap.laborCostLabel, fmtMad(costBreakdown.laborCost)],
          [cat.recap.subtotalLabel, fmtMad(costBreakdown.subtotal)],
        ]
      : [[cat.recap.costingLabel, cat.recap.costingUnavailable]];

    const recapRowCount = Math.max(technicalRows.length, financialRows.length);
    const recapRows = Array.from({ length: recapRowCount }, (_, i) => [
      ...(technicalRows[i] ?? ['', '']),
      ...(financialRows[i] ?? ['', '']),
    ]);

    autoTable(doc, {
      startY: recapStartY,
      margin: { left: 14, right: 14 },
      head: [[cat.recap.technicalHeader, '', cat.recap.financialHeader, '']],
      body: recapRows,
      theme: 'plain',
      headStyles: {
        font: BASE_FONT,
        fontSize: 7.5,
        fontStyle: 'bold',
        textColor: [0, 0, 0],
        cellPadding: 1.2,
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.2, bottom: 0.2, left: 0, right: 0 },
      },
      styles: {
        font: BASE_FONT,
        fontSize: 6.8,
        cellPadding: 1.1,
        textColor: [0, 0, 0],
      },
      columnStyles: {
        0: { halign: 'left', cellWidth: 58 },
        1: { halign: 'right', cellWidth: 30 },
        2: { halign: 'left', cellWidth: 58 },
        3: { halign: 'right', cellWidth: 32 },
      },
      ...cellHooks,
    });

    // DÉTAIL DU CHIFFRAGE — what each total is made of: panels × unit price,
    // linear metres of each edge banding × rate, labour. Regrouped from the
    // same `costingInput` the totals above were recomputed from (see
    // src/lib/cost-detail.ts); the subtotal row is the breakdown's own.
    if (costBreakdown && result.costingInput) {
      const detail = buildCostDetail(result.costingInput);
      const detailRows: string[][] = [];

      for (const panel of detail.panels) {
        const widthCm = panel.widthCm ?? sheet.width;
        const heightCm = panel.heightCm ?? sheet.height;
        const name = [
          panel.half ? cat.panelsUsed.halfPanelReference : cat.detail.panel,
          panel.label,
          panel.material ? translate(locale, materialLabelKey(panel.material)) : material.toUpperCase(),
          panel.color,
          `${fmt(heightCm)} × ${fmt(widthCm)} ${displayUnit}`,
        ]
          .filter(Boolean)
          .join(' · ');
        detailRows.push(
          panel.pricing.mode === 'per_sheet'
            ? [name, String(panel.count), `${fmtMad(panel.pricing.value)} ${cat.detail.perPanel}`, fmtMad(panel.total)]
            : [
                name,
                `${panel.count} × ${fmtNumber(panel.areaM2, 4)} m²`,
                `${fmtNumber(panel.pricing.value, 2)} ${currency}/m²`,
                fmtMad(panel.total),
              ]
        );
      }

      for (const edge of detail.edges) {
        const name = edge.edgeId && edge.edgeId !== 'none' ? `${cat.detail.edge} · ${translate(locale, edgeBandingLabelKey(edge.edgeId))}` : cat.detail.edge;
        detailRows.push([name, `${fmtNumber(edge.lengthM, 2)} m`, `${fmtNumber(edge.pricePerMeter, 2)} ${currency}/m`, fmtMad(edge.total)]);
      }

      if (hasLaborCharge(detail.labor)) {
        detailRows.push(
          detail.labor.pricing.mode === 'per_meter'
            ? [
                cat.detail.laborPerMeter,
                `${fmtNumber(detail.labor.cutLengthM ?? 0, 2)} m`,
                `${fmtNumber(detail.labor.pricing.value, 2)} ${currency}/m`,
                fmtMad(detail.labor.total),
              ]
            : detail.labor.pricing.mode === 'per_sheet'
              ? [
                  cat.detail.laborPerSheet,
                  String(detail.labor.sheetCount ?? 0),
                  `${fmtMad(detail.labor.pricing.value)} ${cat.detail.perPanel}`,
                  fmtMad(detail.labor.total),
                ]
              : [cat.detail.laborFixed, '1', fmtMad(detail.labor.pricing.value), fmtMad(detail.labor.total)]
        );
      }

      const recapFinalY = ((doc as unknown) as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
      // Below the recap, or on a fresh page when the title and a few rows
      // would not fit; the page header is drawn later on every page (y 10–25).
      let detailStartY = recapFinalY + 10;
      if (detailStartY > 297 - 45) {
        doc.addPage('a4', 'portrait');
        detailStartY = 36;
      }
      doc.setFont(BASE_FONT, 'bold');
      doc.setFontSize(9.5);
      drawText(cat.detail.title, 14, detailStartY - 2);

      autoTable(doc, {
        startY: detailStartY,
        margin: { left: 14, right: 14, top: 30 },
        head: [[cat.detail.columnItem, cat.detail.columnQuantity, cat.detail.columnUnitPrice, cat.detail.columnAmount]],
        body: detailRows,
        foot: [[cat.detail.subtotal, '', '', fmtMad(costBreakdown.subtotal)]],
        theme: 'plain',
        headStyles: {
          font: BASE_FONT,
          fontSize: 7.5,
          fontStyle: 'bold',
          textColor: [0, 0, 0],
          cellPadding: 1.2,
          lineColor: [0, 0, 0],
          lineWidth: { top: 0.2, bottom: 0.2, left: 0, right: 0 },
        },
        footStyles: {
          font: BASE_FONT,
          fontSize: 7.5,
          fontStyle: 'bold',
          textColor: [0, 0, 0],
          cellPadding: 1.2,
          lineColor: [0, 0, 0],
          lineWidth: { top: 0.2, bottom: 0.2, left: 0, right: 0 },
        },
        styles: {
          font: BASE_FONT,
          fontSize: 6.8,
          cellPadding: 1.1,
          textColor: [0, 0, 0],
        },
        columnStyles: {
          0: { halign: 'left', cellWidth: 82 },
          1: { halign: 'right', cellWidth: 34 },
          2: { halign: 'right', cellWidth: 34 },
          3: { halign: 'right', cellWidth: 32 },
        },
        showFoot: 'lastPage',
        // Figures read right-aligned, their column titles and the subtotal too.
        didParseCell: (data) => {
          if (data.column.index > 0) data.cell.styles.halign = 'right';
        },
        ...cellHooks,
      });
    }

    // LISTE DES PIÈCES — a sheet of its own, with no price: for the client who
    // checks the sizes and for the worker at the edge-banding machine. The
    // strokes under a size say how many of its two sides take a chant.
    if (pieceList && pieceList.rows.length > 0) {
      const hasChants = pieceList.edgeMetres > 0;
      doc.addPage('a4', 'portrait');
      const firstListPage = doc.getNumberOfPages();
      const listRows = pieceList.rows;
      const size = (valueCm: number) => String(Number(fmt(valueCm)));
      const strokes = (x: number, y: number, width: number, howMany: number) => {
        if (howMany === 0) return;
        doc.setDrawColor(EDGE_COLOR);
        doc.setLineWidth(0.5);
        for (let i = 0; i < howMany; i++) doc.line(x, y + i * 1.2, x + width, y + i * 1.2);
      };
      const total = (label: string, value: string, x: number) => {
        doc.setFont(BASE_FONT, 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        drawText(label, x, 31, { align: 'right' });
        doc.setFont(BASE_FONT, 'bold');
        doc.setFontSize(11);
        doc.setTextColor(0, 0, 0);
        drawText(value, x, 36, { align: 'right' });
      };

      autoTable(doc, {
        startY: 49,
        margin: { left: 14, right: 14, top: 49, bottom: 16 },
        head: [
          [
            '#',
            cat.pieceList.columnHeight(displayUnit),
            cat.pieceList.columnWidth(displayUnit),
            cat.pieceList.columnQuantity,
            cat.pieceList.columnName,
            cat.pieceList.columnDone,
          ],
        ],
        body: listRows.map((row) => [String(row.number), size(row.height), size(row.width), String(row.quantity), row.name, '']),
        theme: 'grid',
        rowPageBreak: 'avoid',
        headStyles: {
          font: BASE_FONT,
          fontSize: 9,
          fontStyle: 'bold',
          fillColor: [241, 245, 249],
          textColor: [0, 0, 0],
          halign: 'center',
          lineColor: [0, 0, 0],
          lineWidth: 0.2,
        },
        styles: {
          font: BASE_FONT,
          fontSize: 11,
          cellPadding: 1.2,
          minCellHeight: 10,
          valign: 'middle',
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.2,
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 12 },
          1: { halign: 'center', cellWidth: 32 },
          2: { halign: 'center', cellWidth: 32 },
          3: { halign: 'center', cellWidth: 24 },
          4: { halign: 'left', cellWidth: 64, fontSize: 9 },
          5: { halign: 'center', cellWidth: 18 },
        },
        willDrawCell: cellHooks.willDrawCell,
        didDrawCell: (data) => {
          cellHooks.didDrawCell?.(data);
          if (data.section !== 'body') return;
          const row: PieceListRow | undefined = listRows[data.row.index];
          if (!row) return;
          const { x, y, width, height } = data.cell;
          const middle = y + height / 2;
          if (data.column.index === 1) strokes(x + width / 2 - 8, middle + 2.6, 16, row.edgesHeight);
          if (data.column.index === 2) strokes(x + width / 2 - 8, middle + 2.6, 16, row.edgesWidth);
          if (data.column.index === 5) {
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(0.3);
            doc.rect(x + width / 2 - 2.5, middle - 2.5, 5, 5);
          }
        },
        // On every page of the list: it can be torn off and handed over alone.
        didDrawPage: () => {
          doc.setFont(BASE_FONT, 'bold');
          doc.setFontSize(14);
          doc.setTextColor(0, 0, 0);
          drawText(cat.pieceList.title, 14, 36);
          total(cat.pieceList.totalPieces, String(pieceList.quantity), hasChants ? 160 : 196);
          if (!hasChants) return;
          total(cat.pieceList.totalEdges, `${pieceList.edgeMetres.toFixed(2)} m`, 196);
          doc.setFont(BASE_FONT, 'normal');
          doc.setFontSize(9);
          doc.setTextColor(0, 0, 0);
          strokes(14, 43, 12, 1);
          drawText(cat.pieceList.legendOne, 29, 44);
          strokes(110, 42.4, 12, 2);
          drawText(cat.pieceList.legendTwo, 125, 44);
        },
      });
      for (let i = firstListPage; i <= doc.getNumberOfPages(); i++) pieceListPages.add(i);
    }

    // PAGES SCHÉMAS GRAPHIQUES (A4 Paysage)
    uniquePatterns.forEach((pat, pIndex) => {
      doc.addPage('a4', 'landscape');
      const pW = 297;
      const pH = 210;

      doc.setFont(BASE_FONT, 'bold');
      doc.setFontSize(9);
      doc.setTextColor(0, 0, 0);
      const exemplairesText = pat.count === 1 ? cat.schema.uniqueSample : cat.schema.multipleSamples(pat.count);
      drawText(
        cat.schema.header(
          pIndex + 1,
          uniquePatterns.length,
          material.toUpperCase(),
          `${fmt(pat.size.width)} × ${fmt(pat.size.height)} ${displayUnit}`,
          exemplairesText
        ),
        14,
        32
      );

      // What the blue dashes are, at the end of the header line.
      if (hasEdgeLines(pat.pieces)) {
        doc.setDrawColor(EDGE_COLOR);
        doc.setLineWidth(0.5);
        doc.setLineDashPattern([1.6, 1], 0);
        doc.line(pW - 48, 31, pW - 36, 31);
        doc.setLineDashPattern([], 0);
        doc.setFont(BASE_FONT, 'normal');
        doc.setFontSize(8);
        doc.setTextColor(0, 0, 0);
        drawText(cat.schema.edgeLegend, pW - 34, 32);
      }

      // The handle panel (J) mention, on the same line, right of the sheet title
      // and ending before the chant legend's dash. The ramage label is beside or
      // under the drawing, never on this line. Read from the computed plan, never
      // from the panel card (see isHandlePlanSheet): the saw needs the plan.
      // The half panel's drawing carries « Demi-panneau » in the same place; the
      // half of a handle panel carries both, « <mention J> · <Demi-panneau> ».
      // The profile sides this sheet keeps (none, left only, or both) come from
      // the plan: a vertical half keeps only the left profile.
      const handleSides = planHandleSides(handlePlan, pat.sheetIndices[0]);
      const handlePlanSheet = handleSides.length > 0;
      const sheetMention = handlePlanSheet && pat.half
        ? `${cat.schema.handleProfileLabel} · ${cat.schema.halfPanelLabel}`
        : handlePlanSheet ? cat.schema.handleProfileLabel : pat.half ? cat.schema.halfPanelLabel : null;
      if (sheetMention) {
        doc.setFont(BASE_FONT, 'bold');
        doc.setFontSize(8);
        doc.setTextColor(0, 0, 0);
        const mentionEnd = hasEdgeLines(pat.pieces) ? pW - 52 : pW - 14;
        // The Arabic mention ends in the Latin « J »: each run is drawn on its own
        // (see latinTailSegments), laid out right to left. fr/en are one segment.
        // On the half of a handle panel the Arabic mention is drawn as
        // [mention head, J, « · », half name]: the dot and the half name are runs
        // of their own too, so an Arabic and a Latin run never share a bidi pass.
        const handleSegments = latinTailSegments(cat.schema.handleProfileLabel);
        const logical = handlePlanSheet && pat.half && handleSegments.length > 1
          ? [handleSegments[0], ' ', handleSegments[1], ' · ', cat.schema.halfPanelLabel]
          : latinTailSegments(sheetMention).flatMap((segment, index) => (index === 0 ? [segment] : [' ', segment]));
        const visual = logical.length > 1 ? [...logical].reverse() : logical;
        const widths = visual.map((segment) => drawnTextWidth(segment));
        let mentionX = mentionEnd - widths.reduce((sum, width) => sum + width, 0);
        visual.forEach((segment, index) => {
          drawText(segment, mentionX, 32);
          mentionX += widths[index];
        });
      }

      const drawX = 14;
      const drawY = 36;
      const maxDrawW = pW - 28;
      // With a business, the footer sits at the bottom of the page: the drawing
      // (and its dimension labels) must stop above it.
      // A horizontal grain label sits 9.5 mm under the drawing, so it needs more room.
      const grainLabelBelow = sheet.hasGrain && sheet.grainOrientation !== 'vertical';
      const maxDrawH = business ? pH - 46 - (grainLabelBelow ? 12 : 6) : pH - 46;

      // The sheet of this drawing at its own size: the half is drawn as a half.
      const scale = Math.min(maxDrawW / pat.size.width, maxDrawH / pat.size.height);
      const canvasW = pat.size.width * scale;
      const canvasH = pat.size.height * scale;

      // 1. Fond Panneau Brut (Blanc avec Contour Noir Épais)
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.5);
      doc.rect(drawX, drawY, canvasW, canvasH, 'FD');

      // 1b. Ramage du panneau (option): soft wood-vein strokes over the panel
      // background, UNDER the pieces and offcuts. The veining direction comes
      // from the artisan's own choice in the atelier.
      if (sheet.hasGrain) {
        doc.setDrawColor(180, 148, 96); // soft wood-tone, light enough not to fight the pieces
        doc.setLineWidth(0.12);
        if (sheet.grainOrientation === 'vertical') {
          // Wavy strokes running along the panel height
          const spacing = Math.max(1.2, Math.min(4, canvasW / 60));
          for (let gx = drawX + spacing; gx < drawX + canvasW - spacing / 2; gx += spacing) {
            for (let gy = drawY; gy < drawY + canvasH - 2; gy += 4) {
              doc.line(gx, gy, gx + 0.35, gy + 2);
              doc.line(gx + 0.35, gy + 2, gx, gy + 4);
            }
          }
        } else {
          const spacing = Math.max(1.2, Math.min(4, canvasH / 60));
          for (let gy = drawY + spacing; gy < drawY + canvasH - spacing / 2; gy += spacing) {
            for (let gx = drawX; gx < drawX + canvasW - 2; gx += 4) {
              doc.line(gx, gy, gx + 2, gy + 0.35);
              doc.line(gx + 2, gy + 0.35, gx + 4, gy);
            }
          }
        }
        // Grain direction arrow alongside the panel, with a localized label.
        const arrowLen = Math.min(30, (sheet.grainOrientation === 'vertical' ? canvasH : canvasW) * 0.5);
        const arrowX = drawX + canvasW + 4;
        const arrowY = drawY + (sheet.grainOrientation === 'vertical' ? canvasH * 0.25 : canvasH + 6);
        doc.setDrawColor(60, 60, 60);
        doc.setLineWidth(0.4);
        doc.line(arrowX, arrowY, arrowX + (sheet.grainOrientation === 'vertical' ? 0 : arrowLen), arrowY + (sheet.grainOrientation === 'vertical' ? arrowLen : 0));
        // Arrowhead
        if (sheet.grainOrientation === 'vertical') {
          doc.line(arrowX, arrowY, arrowX - 1.2, arrowY + 2.2);
          doc.line(arrowX, arrowY, arrowX + 1.2, arrowY + 2.2);
        } else {
          doc.line(arrowX, arrowY, arrowX + 2.2, arrowY - 1.2);
          doc.line(arrowX, arrowY, arrowX + 2.2, arrowY + 1.2);
        }
        doc.setFont(BASE_FONT, 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(60, 60, 60);
        if (sheet.grainOrientation === 'vertical') {
          // Read bottom to top, to the right of the arrow and centred on it. No
          // `align`: jsPDF moves a rotated text sideways by half its width,
          // which put the label over the panel's edge. Placed by its own width
          // instead, like the measures; the letters rise to the left of the
          // baseline, so the baseline sits a letter height past the arrow.
          const label = cat.schema.grainDirectionLabel;
          drawText(label, arrowX + GRAIN_LABEL_BASELINE_MM, arrowY + arrowLen / 2 + drawnTextWidth(label) / 2, { angle: 90 });
        } else {
          drawText(cat.schema.grainDirectionLabel, arrowX + arrowLen / 2, arrowY + 3.5, { align: 'center' });
        }
      }

      // 2. Dessin des Chutes (Fond Gris #C8CCD1 avec Bordures Noires Nettes)
      pat.offcuts.forEach((off) => {
        const ox = drawX + off.x * scale;
        const oy = drawY + off.y * scale;
        const ow = off.width * scale;
        const oh = off.height * scale;

        // Rectangle de chute avec fond gris et contour noir bien marqué
        doc.setFillColor(200, 204, 209);
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.4);
        doc.rect(ox, oy, ow, oh, 'FD');

        // Cotation de la chute, chaque mesure le long de son côté, dans l'unité choisie
        if (ow > 5 && oh > 5) {
          doc.setFont(BASE_FONT, 'normal');
          doc.setTextColor(30, 41, 59);
          drawMeasures({ x: ox, y: oy, width: ow, height: oh }, off, scale);
        }
      });

      // 2b. Panneau à poignée J: the profiled edges of the sheet (both, or the
      // left one only on a vertical half), over the background, the ramage and the
      // offcuts, UNDER the pieces (like the atelier plan). The right one sits on
      // this drawing's own right edge (the half's, on the half page). See-through,
      // so a measure over it stays readable in print.
      if (handlePlanSheet) {
        const bandW = planProfileWidth(result) * scale;
        setHandleTint(true);
        for (const side of handleSides) {
          doc.rect(side === 'left' ? drawX : drawX + canvasW - bandW, drawY, bandW, canvasH, 'F');
        }
        setHandleTint(false);
      }

      // 3. Dessin des pièces utiles (Fond Blanc Pur + Bordure Noire Épaisse 0.4mm)
      pat.pieces.forEach((p) => {
        const px = drawX + p.x * scale;
        const py = drawY + p.y * scale;
        const pw = p.width * scale;
        const ph = p.height * scale;

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.4);
        doc.rect(px, py, pw, ph, 'FD');

        // Les chants : pointillés bleus le long des côtés à plaquer (src/lib/cutting/edge-lines.ts).
        const chants = edgeLines(p, EDGE_INSET_PDF_CM);
        if (chants.length > 0) {
          doc.setDrawColor(EDGE_COLOR);
          doc.setLineWidth(Math.max(0.3, EDGE_STROKE_CM * scale));
          doc.setLineDashPattern([Math.max(0.9, EDGE_DASH_CM[0] * scale), Math.max(0.6, EDGE_DASH_CM[1] * scale)], 0);
          for (const l of chants) {
            doc.line(drawX + l.x1 * scale, drawY + l.y1 * scale, drawX + l.x2 * scale, drawY + l.y2 * scale);
          }
          doc.setLineDashPattern([], 0);
        }

        // Panneau à poignée J: the piece's own handle edge, over its rectangle and
        // chants, under its measures. Solid and grey, never the blue dashes.
        if (p.handleSide) {
          const stripW = HANDLE_STRIP_CM * scale;
          setHandleTint(true);
          doc.rect(p.handleSide === 'left' ? px : px + pw - stripW, py, stripW, ph, 'F');
          setHandleTint(false);
        }

        doc.setFont(BASE_FONT, 'normal');
        doc.setTextColor(0, 0, 0);
        drawMeasures({ x: px, y: py, width: pw, height: ph }, p, scale);
      });
    });

    const totalPgs = doc.getNumberOfPages();
    for (let i = 1; i <= totalPgs; i++) {
      doc.setPage(i);
      drawQatliaHeader(i, totalPgs);
      if (business) drawBusinessFooter(i, totalPgs);
    }

    const pdfBuffer = doc.output('arraybuffer');

    // The file names (an ASCII-only `filename` for older clients, the exact
    // UTF-8 name in `filename*`) are built by src/lib/document-filename.ts: a
    // free-typed project or business name can be Arabic or any other non-Latin-1
    // text, which would otherwise throw constructing the Response.
    const fileNames = cutPlanFileNames(projectName, business?.name);

    return new Response(pdfBuffer, {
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
