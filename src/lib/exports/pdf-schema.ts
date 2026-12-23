import { z } from 'zod';
import type { Locale } from '@/i18n';

// `satisfies readonly Locale[]` keeps this tuple checked against the
// app-wide locale set at compile time: adding or renaming a locale in
// src/i18n without updating this literal is a type error, not a silent
// runtime drift (z.enum needs a literal tuple, not LOCALES' widened array type).
const PDF_LOCALES = ['fr', 'en', 'ar'] as const satisfies readonly Locale[];

// ─── Shared numeric bounds ──────────────────────────────────────────────
// This route receives its `result` back over the network from a client that
// already ran the optimizer locally — nothing here can assume the payload is
// well-formed. Every bound below exists to keep a malicious or buggy payload
// (Infinity, NaN, a negative price, an absurdly large array) from reaching
// jsPDF/autoTable or the shared cost calculator, never to model a real plan's
// actual limits — real plans stay far inside them.
const MONEY_MAX = 1e9;
const RATE_MAX = 1e9;
const LENGTH_M_MAX = 1e9;
const GEOMETRY_MAX = 1_000_000; // cm — a generous upper bound for any sheet/piece/offcut dimension or position
const AREA_M2_MAX = 1_000_000;
const MAX_ARRAY_LEN = 5000;
const MAX_QUANTITY = 10000;
const MAX_SHEETS_USED = 100;
// The plan's own totals (OptimizationResult.totalAreaUsed / totalAreaAvailable)
// are cm², not m²: 18 panels of 280 × 207 already make 1 043 280. Bounded as m²
// they refused every plan over 100 m² of panels (an artisan's 96-piece sheet,
// 23/12/2026: no PDF from the bot, a 400 on the site). Their bound is the
// largest total the bounds above allow; the PDF never reads these two fields,
// it measures the sheets and pieces itself.
const AREA_CM2_MAX = GEOMETRY_MAX * GEOMETRY_MAX * MAX_SHEETS_USED;

const money = () => z.number().finite().nonnegative().max(MONEY_MAX);
const rate = () => z.number().finite().nonnegative().max(RATE_MAX);
const lengthM = () => z.number().finite().nonnegative().max(LENGTH_M_MAX);
const geometryValue = () => z.number().finite().nonnegative().max(GEOMETRY_MAX);
const areaM2 = () => z.number().finite().nonnegative().max(AREA_M2_MAX);
const areaCm2 = () => z.number().finite().nonnegative().max(AREA_CM2_MAX);

/**
 * The fields a refused export was refused for (« result.sheetsUsed, … »), for
 * the logs: their paths only, never their values, which are the artisan's.
 */
export function refusedFields(error: z.ZodError, max = 5): string {
  const paths = Array.from(new Set(error.issues.map((issue) => issue.path.join('.') || '(body)')));
  const shown = paths.slice(0, max).join(', ');
  return paths.length > max ? `${shown}, +${paths.length - max}` : shown;
}

const CostBasisSchema = z.enum(['measured', 'estimated']);

// ─── CostBreakdownInput — mirrors src/lib/costing.ts's CostBreakdownInput
// exactly. This is the shape that actually gets trusted: the PDF route feeds
// it straight back into `computeCostBreakdown` and renders that result,
// never a client-submitted `CostBreakdown` (see `CostBreakdownSchema` below
// and src/app/api/export-pdf/route.ts).
const StockPricingSchema = z.object({
  mode: z.enum(['per_sheet', 'per_m2']),
  value: rate(),
});

// Display-only names for the price detail (see src/lib/cost-detail.ts): never
// read by the calculator, and optional because results saved before they
// existed do not carry them. Listed here because z.object drops keys it does
// not know. A name longer than shown is cut, not refused: a long panel name
// must never cost the artisan their PDF.
const displayText = (max: number) =>
  z
    .string()
    .max(2000)
    .transform((value) => value.slice(0, max))
    .optional();

const SheetCostLineSchema = z.object({
  areaM2: areaM2(),
  quantity: z.number().int().nonnegative().max(MAX_QUANTITY),
  pricing: StockPricingSchema,
  material: displayText(40),
  label: displayText(80),
  color: displayText(60),
  widthCm: geometryValue().optional(),
  heightCm: geometryValue().optional(),
  half: z.boolean().optional().catch(undefined),
  // The line of an extra stock row (« Quantité panneaux »): display only, like `half`.
  stockRow: z.boolean().optional().catch(undefined),
});

const MaterialCostInputSchema = z.object({
  sheets: z.array(SheetCostLineSchema).max(MAX_ARRAY_LEN),
  basis: CostBasisSchema,
});

const EdgeSegmentCostLineSchema = z.object({
  lengthM: lengthM(),
  pricePerMeter: rate(),
  edgeId: displayText(40),
});

const EdgeCostInputSchema = z.object({
  segments: z.array(EdgeSegmentCostLineSchema).max(MAX_ARRAY_LEN),
  basis: CostBasisSchema,
});

const LaborPricingSchema = z.object({
  mode: z.enum(['per_meter', 'fixed', 'per_sheet']),
  value: rate(),
});

// `cutLengthM`/`sheetCount`/`basis` are only meaningful (and, per
// computeCostBreakdown, only accepted) when `pricing.mode` is 'per_meter' /
// 'per_sheet' — reject the mismatch here with a clean 400 rather than let
// computeCostBreakdown throw a RangeError deep inside PDF rendering.
const LaborCostInputSchema = z
  .object({
    pricing: LaborPricingSchema,
    cutLengthM: lengthM().optional(),
    sheetCount: z.number().int().min(0).max(MAX_ARRAY_LEN).optional(),
    basis: CostBasisSchema.optional(),
  })
  .refine(
    (data) => data.pricing.mode !== 'per_meter' || (data.cutLengthM !== undefined && data.basis !== undefined),
    { message: 'cutLengthM and basis are required when labor pricing.mode is "per_meter"' }
  )
  .refine(
    (data) => data.pricing.mode !== 'per_sheet' || (data.sheetCount !== undefined && data.basis !== undefined),
    { message: 'sheetCount and basis are required when labor pricing.mode is "per_sheet"' }
  );

export const CostBreakdownInputSchema = z.object({
  material: MaterialCostInputSchema,
  edge: EdgeCostInputSchema,
  labor: LaborCostInputSchema,
});

// ─── CostBreakdown — mirrors src/lib/costing.ts's CostBreakdown. Accepted
// here purely so a legacy payload still parses instead of 400ing; the PDF
// route never renders this field directly (see route.ts) — only a
// `costBreakdown` recomputed from `costingInput` above is ever shown.
export const CostBreakdownSchema = z.object({
  currency: z.enum(['MAD', 'EUR', 'USD']),
  materialCost: money(),
  materialCostBasis: CostBasisSchema,
  edgeCost: money(),
  edgeCostBasis: CostBasisSchema,
  laborCost: money(),
  laborCostBasis: CostBasisSchema,
  subtotal: money(),
});

export const ExportSchema = z.object({
  projectName: z.string().default('PROJET DÉBIT'),
  material: z.string().default('MDF'),
  /**
   * The unit the artisan had selected for display at export time. All
   * geometry below (sheet/pieces/offcuts) is always canonical centimetres —
   * the optimizer never emits millimetres. `displayUnit` only controls how
   * dimensions are *labeled* in the PDF (via `fromCanonicalCm`); it never
   * feeds back into any area/cost/linear-cut calculation.
   */
  displayUnit: z.enum(['cm', 'mm']).default('cm'),
  /**
   * The atelier's current UI locale. Independent of `displayUnit`: it only
   * selects which catalog (src/i18n) the PDF's labels are rendered from.
   * Legacy clients that never send it get a French PDF, matching the app's
   * default locale (see DEFAULT_LOCALE in src/i18n).
   */
  locale: z.enum(PDF_LOCALES).default('fr'),
  /**
   * The account currency the plan's amounts are in (they are computed by the
   * atelier in it). Older clients that never send it get dirhams.
   */
  currency: z.enum(['MAD', 'EUR', 'USD']).default('MAD'),
  /** Whether the plan's drawings show the chants; older clients that never send it get them. */
  showEdges: z.boolean().default(true),
  sheet: z.object({
    width: geometryValue(),
    height: geometryValue(),
    kerf: geometryValue().default(0.3),
    margin: geometryValue().default(0.0),
    grainDirection: z.boolean().default(false),
    /** The stock panel shows wood grain (ramage); the PDF may draw it as an option. */
    hasGrain: z.boolean().default(false),
    /** Panel veining direction: along height ('vertical') or width ('horizontal'). */
    grainOrientation: z.enum(['vertical', 'horizontal']).default('vertical'),
    /** The stock panel is a handle panel (J): both sides along its height carry the profile. */
    hasHandleProfile: z.boolean().optional(),
    /** Width of each handle profile, cm; anything unusable reads as absent (the default, 3). */
    handleProfileWidth: z.number().finite().min(0.5).max(10).optional().catch(undefined),
  }),
  result: z.object({
    /** A bar job (1D) has no piece sheet; anything unknown reads as panels. */
    cutMode: z.enum(['1d', '2d']).optional().catch(undefined),
    sheetsUsed: z.number().int().min(0).max(MAX_SHEETS_USED),
    wastePercentage: z.number().finite(),
    totalAreaUsed: areaCm2(),
    totalAreaAvailable: areaCm2(),
    totalLinearCutMeters: lengthM().optional().default(0),
    /**
     * Width of each handle profile (cm) the plan was laid out with: present on a
     * plan computed on a handle panel (J), absent on an ordinary one and on a plan
     * saved before it existed. Only a drawing: a damaged value reads as absent.
     */
    handleProfileWidth: z.number().finite().min(0.5).max(10).optional().catch(undefined),
    /**
     * The half panel the plan ends with (see OptimizationResult.halfPanel): its
     * sheet and its size. Absent on a plan of whole panels. Only a drawing and a
     * count: a damaged value reads as absent, never a 400.
     */
    halfPanel: z
      .object({
        sheetIndex: z.number().int().nonnegative().max(MAX_SHEETS_USED),
        width: geometryValue(),
        height: geometryValue(),
        cut: z.enum(['horizontal', 'vertical']),
      })
      .optional()
      .catch(undefined),
    /**
     * The size of each sheet of a plan that mixes panel sizes (the main panel and
     * the stock rows of « Quantité panneaux »), index = sheet index, and the handle
     * profiles a J sheet keeps ('left' = one handle). Absent on a plan of one size
     * and on an older page: every sheet then reads as the panel's (or the half's).
     * Only a drawing and a count: a damaged value reads as absent, never a 400.
     */
    sheetSizes: z
      .array(
        z.object({
          width: geometryValue(),
          height: geometryValue(),
          handleProfiles: z.enum(['both', 'left']).optional().catch(undefined),
        })
      )
      .max(MAX_SHEETS_USED)
      .optional()
      .catch(undefined),
    /** Computed once by src/lib/costing.ts. Never rendered directly — see route.ts. */
    costBreakdown: CostBreakdownSchema.optional(),
    /** The exact input `costBreakdown` was computed from. Present iff `costBreakdown` is — see OptimizationResult.costingInput. */
    costingInput: CostBreakdownInputSchema.optional(),
    offcuts: z
      .array(
        z.object({
          sheetIndex: z.number().int().nonnegative().max(MAX_SHEETS_USED),
          width: geometryValue(),
          height: geometryValue(),
          x: geometryValue(),
          y: geometryValue(),
          areaM2: areaM2(),
          isReusable: z.boolean(),
        })
      )
      .max(MAX_ARRAY_LEN)
      .optional()
      .default([]),
    placedPieces: z
      .array(
        z.object({
          pieceNumber: z.number().int().nonnegative(),
          name: z.string(),
          sheetIndex: z.number().int().nonnegative().max(MAX_SHEETS_USED),
          width: geometryValue(),
          height: geometryValue(),
          rotated: z.boolean(),
          x: geometryValue(),
          y: geometryValue(),
          // The chants drawn on the plan (src/lib/cutting/edge-lines.ts). Only a
          // drawing: a damaged value in an old save reads as none, never a 400.
          originalWidth: geometryValue().optional().catch(undefined),
          originalHeight: geometryValue().optional().catch(undefined),
          // The artisan's line and its name, for the piece sheet (src/lib/exports/piece-list.ts).
          originalIndex: z.number().int().nonnegative().optional().catch(undefined),
          baseName: displayText(120).catch(undefined),
          edges: z
            .object({
              top: z.boolean().optional(),
              right: z.boolean().optional(),
              bottom: z.boolean().optional(),
              left: z.boolean().optional(),
            })
            .optional()
            .catch(undefined),
          // On a handle panel, the profiled sheet edge this piece lies against. Only a
          // drawing: a damaged value reads as none, never a 400.
          handleSide: z.enum(['left', 'right']).optional().catch(undefined),
        })
      )
      .max(MAX_ARRAY_LEN),
  }),
});
