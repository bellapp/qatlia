import type { Piece, Sheet, OptimizationResult, MaterialType } from '@/lib/cutting/binpacking';
import { DEFAULT_DISPLAY_UNIT, type DisplayUnit } from '@/lib/units';
import { DEFAULT_LOCALE, type Locale } from '@/i18n';
import { DEFAULT_CURRENCY, type AppCurrency } from '@/lib/currency';
import { planSheetSizeOf } from '@/lib/cutting/plan-sheet-size';

export interface PdfPayloadSheet {
  width: number;
  height: number;
  /** Grain (ramage) fields passed through so the PDF can draw the veining as an option. */
  hasGrain?: boolean;
  grainOrientation?: 'vertical' | 'horizontal';
  /** The panel has an integrated J handle (only present when true). */
  hasHandleProfile?: boolean;
  /** Width of each handle profile, cm (only present on a handle panel that sets one). */
  handleProfileWidth?: number;
}

/** The size of a plan sheet, and the handle profiles a J sheet keeps when the plan says it ('left' = one handle). */
export interface PdfSheetSize {
  width: number;
  height: number;
  handleProfiles?: 'both' | 'left';
}

/** The plan as /api/export-pdf receives it: the optimizer's result, and the size of each sheet when the plan mixes panel sizes. */
export type PdfPlanResult = OptimizationResult & { sheetSizes?: PdfSheetSize[] };

/**
 * The size of each sheet of a limited-stock plan (« Quantité panneaux »), index
 * = sheet index: the main panel and the stock rows can differ, and the PDF draws
 * and counts each sheet at its own size. Left out (the PDF then reads every
 * sheet as the panel's, or the half's) for a plan with no stock limits, as
 * before, and for a bar plan, which has no panel sizes.
 */
function pdfSheetSizes(result: OptimizationResult, activeSheet: Sheet): PdfSheetSize[] | undefined {
  if (result.cutMode === '1d' || !result.sheets?.some((sheet) => sheet.stockIndex !== undefined)) return undefined;
  return result.sheets.map((sheet, index) => {
    const size = planSheetSizeOf(result, index, activeSheet);
    return { width: size.width, height: size.height, ...(sheet.handleProfiles ? { handleProfiles: sheet.handleProfiles } : {}) };
  });
}

export interface PdfExportPayload {
  projectName: string;
  /**
   * The material actually selected for the active sheet, falling back to
   * 'mdf' exactly like the atelier's own selector does (see activeSheet.material
   * in src/app/(site)/atelier/page.tsx). This must be top-level, matching
   * ExportSchema's top-level `material` field (see pdf-schema.ts) and what
   * route.ts destructures and renders (`material.toUpperCase()`) — nesting it
   * under `sheet` instead, as an earlier version of this payload did, meant
   * the server-side schema (whose `sheet` object has no `material` field at
   * all) silently ignored it and every export fell back to the schema's own
   * default ('MDF'), regardless of what the artisan had actually selected.
   */
  material: MaterialType | string;
  sheet: PdfPayloadSheet;
  pieces: Piece[];
  /** The account currency the plan is priced in (see ExportSchema.currency). */
  currency: AppCurrency;
  result: PdfPlanResult;
  /**
   * The unit the artisan had selected for display at export time. All
   * geometry above (sheet/pieces/result) stays canonical cm; this field only
   * tells /api/export-pdf which unit to use when labeling dimensions.
   */
  displayUnit: DisplayUnit;
  /**
   * The atelier's current UI locale (see useLocale() in
   * src/components/LocaleProvider.tsx). Independent of `displayUnit`: it only
   * tells /api/export-pdf which catalog to render labels from, never touches
   * geometry, cost or any other computed figure.
   */
  locale: Locale;
  /** The chants are drawn on the plan (src/lib/show-edges.ts); the price counts them either way. */
  showEdges: boolean;
}

/**
 * Builds the exact JSON body sent to /api/export-pdf.
 * Pure function so it can be unit-tested without touching auth/network.
 */
export function buildPdfPayload(
  projectName: string,
  activeSheet: Sheet,
  pieces: Piece[],
  result: OptimizationResult,
  displayUnit: DisplayUnit = DEFAULT_DISPLAY_UNIT,
  locale: Locale = DEFAULT_LOCALE,
  currency: AppCurrency = DEFAULT_CURRENCY,
  showEdges: boolean = true
): PdfExportPayload {
  const sheetSizes = pdfSheetSizes(result, activeSheet);
  return {
    projectName,
    material: activeSheet.material || 'mdf',
    sheet: {
      width: activeSheet.width,
      height: activeSheet.height,
      hasGrain: !!activeSheet.hasGrain,
      grainOrientation: activeSheet.grainOrientation === 'horizontal' ? 'horizontal' : 'vertical',
      ...(activeSheet.hasHandleProfile ? { hasHandleProfile: true } : {}),
      ...(activeSheet.hasHandleProfile && activeSheet.handleProfileWidth != null ? { handleProfileWidth: activeSheet.handleProfileWidth } : {}),
    },
    pieces,
    result: sheetSizes ? { ...result, sheetSizes } : result,
    displayUnit,
    locale,
    currency,
    showEdges,
  };
}
