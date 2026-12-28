import { z } from 'zod';
import { MATERIAL_TYPE_VALUES, OPTIMIZATION_PRIORITY_VALUES } from './binpacking';
import { PIECE_DIRECTIONS } from './piece-direction';
import { HALF_CUTS } from './half-panel';

// Reasonable upper bounds on request geometry/cardinality so a malformed or
// abusive payload fails fast at the API boundary (a clear 400) instead of
// making the optimizer allocate unbounded work off attacker-controlled sizes.
export const MAX_GEOMETRY = 100000;
export const MAX_PIECES = 5000;
export const MAX_PIECE_QUANTITY = 10000;
export const MAX_SHEETS = 100;
/** Ceiling on an artisan-set price (MAD per panel or per metre): far above any real one. */
export const MAX_UNIT_PRICE = 1_000_000;

// Budget cap, not a geometry cap: the number of pieces the optimizer actually
// places (sum of the per-row quantities) that we are confident fits inside the
// optimize route's `maxDuration`. MAX_PIECES x MAX_PIECE_QUANTITY is orders of
// magnitude past what binpacking can chew through in 60s, and a run killed by
// a platform timeout cannot refund its own credit — so /api/optimize rejects
// anything above this BEFORE debiting. Enforced in the route (it needs the
// expanded total across rows), not here.
export const MAX_EXPANDED_PIECES = 2000;

// Mirrors src/lib/costing.ts's StockPricing/LaborPricing exactly. Every rate
// must be finite and >= 0 — never a bare `z.number()` that would let NaN,
// Infinity, or a negative price reach the shared cost calculator, which
// throws on those (see costing.ts's `assertFiniteNonNegative`) — better to
// reject at the API boundary with a clear 400 than a 500 from deep inside
// the optimizer.
const StockPricingSchema = z.object({
  mode: z.enum(['per_sheet', 'per_m2']),
  value: z.number().finite().min(0),
});
const LaborPricingSchema = z.object({
  mode: z.enum(['per_meter', 'fixed', 'per_sheet']),
  value: z.number().finite().min(0),
});

// Per-piece edge banding selection. All fields are optional so omitting
// `edges` entirely (today's default) is unaffected.
const EdgeBandingConfigSchema = z.object({
  top: z.boolean().optional(),
  bottom: z.boolean().optional(),
  left: z.boolean().optional(),
  right: z.boolean().optional(),
  color: z.string().max(100).optional(),
  pricePerM: z.number().finite().min(0).max(1e9).optional(),
});

// Shared shape for a single stock sheet, reused by both the legacy `sheet`
// field and the multi-stock `sheets` array so neither surface can drift.
export const SheetSchema = z.object({
  id: z.string().optional(),
  label: z.string().optional(),
  width: z.number().finite().positive().max(MAX_GEOMETRY),
  height: z.number().finite().positive().max(MAX_GEOMETRY),
  kerf: z.number().finite().min(0).max(MAX_GEOMETRY).default(0.3),
  margin: z.number().finite().min(0).max(MAX_GEOMETRY).default(1.0),
  grainDirection: z.boolean().default(true),
  material: z.enum(MATERIAL_TYPE_VALUES).optional(),
  quantity: z.number().int().positive().max(MAX_SHEETS).optional(),
  // The artisan's panel: colour for the price detail, price per panel (MAD).
  // Listed here because z.object drops keys it does not know.
  color: z.string().max(60).optional(),
  pricePerSheet: z.number().finite().min(0).max(MAX_UNIT_PRICE).optional(),
  // The panel's grain (ramage): the pieces left unset keep their first
  // measure along it. Dropped before 2026-11-25, so a grained panel locked nothing.
  hasGrain: z.boolean().optional(),
  grainOrientation: z.enum(['vertical', 'horizontal']).optional(),
  // The panel's integrated J handle on its two sides along the height.
  hasHandleProfile: z.boolean().optional(),
  // Width of each handle profile, cm (from 0.5 to 10). Unusable for the panel's
  // own width (not less than half of it): the optimizer reads it as 3. A null or
  // out-of-range value is dropped (read as 3) rather than refusing the whole request.
  handleProfileWidth: z.number().finite().min(0.5).max(10).optional().catch(undefined),
  // Quantité panneaux: an extra stock row, priced from the main panel by area,
  // and on a J panel the profiles it keeps (see cutting/stock-rows.ts).
  stockRow: z.boolean().optional(),
  handleProfiles: z.enum(['both', 'left']).optional(),
});

export const OptimizeSchema = z.object({
  // Legacy single-stock callers keep using `sheet`. Multi-material/multi-stock
  // callers use `sheets` instead. At least one of the two is required (see the
  // `.refine` below); when both are present the route prefers `sheets`.
  sheet: SheetSchema.optional(),
  sheets: z.array(SheetSchema).min(1).max(MAX_SHEETS).optional(),
  pieces: z.array(
    z.object({
      id: z.string().optional(),
      name: z.string().optional(),
      width: z.coerce.number().finite().positive().max(MAX_GEOMETRY),
      height: z.coerce.number().finite().positive().max(MAX_GEOMETRY),
      quantity: z.coerce.number().int().positive().max(MAX_PIECE_QUANTITY).default(1),
      material: z.string().optional().nullable(),
      rotatable: z.boolean().optional(),
      // On a handle panel: this piece takes no handle and stays off the profiles.
      noHandle: z.boolean().optional(),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      edges: EdgeBandingConfigSchema.optional(),
    }).passthrough()
  ).min(1).max(MAX_PIECES),
  options: z.object({
    kerfWidth: z.number().min(0).max(10).optional(),
    showLabels: z.boolean().optional(),
    singleSheetOnly: z.boolean().optional(),
    considerMaterial: z.boolean().optional(),
    edgeBanding: z.boolean().optional(),
    grainDirection: z.boolean().optional(),
    optimizationPriority: z.enum(OPTIMIZATION_PRIORITY_VALUES).optional(),
    minReusableOffcutWidth: z.number().finite().min(0).optional(),
    minReusableOffcutHeight: z.number().finite().min(0).optional(),
    // Explicit, typed pricing inputs (see src/lib/costing.ts). Both are
    // strictly opt-in: omitting them preserves today's default behavior
    // (material-library per_m2 stock pricing, MAD 0 fixed labor) — see
    // OPTIONS_DEFAULTS/DEFAULT_LABOR_PRICING in binpacking.ts.
    stockPricingOverrides: z.partialRecord(z.enum(MATERIAL_TYPE_VALUES), StockPricingSchema).optional(),
    laborPricing: LaborPricingSchema.optional(),
    // The artisan's price per metre of edge banding, every colour (MAD/m).
    // A page still open from before carries a price per colour
    // (`edgePricesPerM`): it passes through and is ignored.
    edgeBandPricePerM: z.number().finite().min(0).max(MAX_UNIT_PRICE).optional(),
    // The account currency the catalog prices are converted to (absent: MAD).
    currency: z.enum(['MAD', 'EUR', 'USD']).optional(),
    // End the plan with half a panel, cut this way (see cutting/half-panel.ts).
    halfLastPanel: z.enum(HALF_CUTS).optional(),
    // The stock is a hard limit (see OptimizationOptions.stockLimits).
    stockLimits: z.boolean().optional(),
    // The way the long side of the pieces runs (see OptimizationOptions.pieceDirection).
    pieceDirection: z.enum(PIECE_DIRECTIONS).optional(),
  }).passthrough().optional(),
}).refine((data) => data.sheet !== undefined || (data.sheets !== undefined && data.sheets.length > 0), {
  message: 'Either `sheet` or a non-empty `sheets` array must be provided',
  path: ['sheets'],
});
