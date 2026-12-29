import {
  computeCostBreakdown,
  resolveEdgeRatePerMeter,
  roundCurrency,
  type CostBreakdown,
  type CostBreakdownInput,
  type LaborPricing,
  type StockPricing,
  type SheetCostLine,
  type EdgeSegmentCostLine,
} from '@/lib/costing';
import { catalogPriceIn, type AppCurrency } from '@/lib/currency';
import { clipToProfileZone, handleHalfProfiles, handleProfileWidthOf, handleSideEdges, layoutHandleSheets, type HandleLayout, type HandleProfiles, type HandleSide } from '@/lib/cutting/handle-panel';
import { HALF_CUTS, halfPanelPrice, halfPanelSize, isHalfCut, type HalfCut } from '@/lib/cutting/half-panel';
import { isPieceDirection, type PieceDirection } from '@/lib/cutting/piece-direction';
import { stockRowPrice } from '@/lib/cutting/stock-rows';
import type { DoubtField } from '@/lib/vision/doubts';

// Single source of truth for supported material types, shared by the API
// schema (enum validation) and the material library below, so neither can
// silently drift from the other.
export const MATERIAL_TYPE_VALUES = ['mdf', 'aluminium', 'verre', 'contreplaques', 'melamine', 'chene', 'stratifié', 'medium'] as const;
export type MaterialType = (typeof MATERIAL_TYPE_VALUES)[number];
export type CutMode = '2d' | '1d';

export interface MaterialDef {
  type: MaterialType; label: string; color: string;
  bgClass: string; borderClass: string; pricePerM2: number;
}

export const MATERIAL_LIBRARY: MaterialDef[] = [
  { type: 'mdf', label: 'MDF / Bois', color: 'text-emerald-400', bgClass: 'bg-emerald-500/10', borderClass: 'border-emerald-500/20', pricePerM2: 120 },
  { type: 'melamine', label: 'Mélaminé', color: 'text-slate-300', bgClass: 'bg-slate-400/10', borderClass: 'border-slate-500/20', pricePerM2: 150 },
  { type: 'chene', label: 'Chêne Massif', color: 'text-amber-600', bgClass: 'bg-amber-600/10', borderClass: 'border-amber-600/20', pricePerM2: 350 },
  { type: 'contreplaques', label: 'Contreplaqué', color: 'text-yellow-500', bgClass: 'bg-yellow-500/10', borderClass: 'border-yellow-500/20', pricePerM2: 180 },
  { type: 'stratifié', label: 'Stratifié', color: 'text-cyan-400', bgClass: 'bg-cyan-500/10', borderClass: 'border-cyan-500/20', pricePerM2: 200 },
  { type: 'medium', label: 'Médium (MDF Sup.)', color: 'text-purple-400', bgClass: 'bg-purple-500/10', borderClass: 'border-purple-500/20', pricePerM2: 160 },
  { type: 'aluminium', label: 'Aluminium', color: 'text-slate-400', bgClass: 'bg-slate-500/10', borderClass: 'border-slate-500/20', pricePerM2: 400 },
  { type: 'verre', label: 'Verre', color: 'text-sky-400', bgClass: 'bg-sky-500/10', borderClass: 'border-sky-500/20', pricePerM2: 500 },
];
export function getMaterialDef(t?: MaterialType | string | null): MaterialDef { return MATERIAL_LIBRARY.find(m => m.type === t) || MATERIAL_LIBRARY[0]; }

export interface EdgeBandingConfig { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean; color?: string; pricePerM?: number; }
export interface EdgeBandingPreset { id: string; label: string; color: string; pricePerM: number; }
export const EDGEBANDING_PRESETS: EdgeBandingPreset[] = [
  { id: 'none', label: 'Aucun', color: '', pricePerM: 0 },
  { id: 'white', label: 'Blanc', color: '#FFFFFF', pricePerM: 8 },
  { id: 'beech', label: 'Hêtre', color: '#D4A574', pricePerM: 10 },
  { id: 'oak', label: 'Chêne', color: '#B8860B', pricePerM: 12 },
  { id: 'grey', label: 'Gris', color: '#A0A0A0', pricePerM: 9 },
  { id: 'black', label: 'Noir', color: '#333333', pricePerM: 8 },
  { id: 'walnut', label: 'Noyer', color: '#5C4033', pricePerM: 14 },
];

// ─── The artisan's own prices (user request, 2026-11-13) ──────────────────
// Panel and edge-banding prices vary from one supplier to the next, so the
// artisan can set them: a price per panel on the stock panel itself, and one
// price per metre of edge banding. Without one, the catalog price applies.

function isPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Price per metre for an edge-banding colour, in the account currency. The
 * artisan sets one price for every colour (user request, 2026-11-13: a price
 * per colour was too much detail); without it each colour keeps its catalog
 * price — a dirham figure, converted for a euro or dollar account. A ticked
 * side without a colour (read from a photo, ticked by hand) has the artisan's
 * price too (owner report, 2026-11-25); it has no catalog price.
 */
export function edgePricePerM(edgeId: string, ownPricePerM?: number, currency?: AppCurrency): number {
  const preset = EDGEBANDING_PRESETS.find((e) => e.id === edgeId) || EDGEBANDING_PRESETS[0];
  if (isPrice(ownPricePerM)) return ownPricePerM;
  return preset.id === 'none' ? 0 : catalogPriceIn(preset.pricePerM, currency);
}

/**
 * Metres of edge banding on a placed piece, or null when a saved piece does
 * not say its own size. The flags are the piece's own sides, never its
 * as-placed (possibly rotated) ones: always originalWidth/originalHeight. Only
 * the sides actually ticked count; no full-perimeter fallback.
 */
export function bandedLengthM(placed: Pick<PlacedPiece, 'edges' | 'originalWidth' | 'originalHeight'>): number | null {
  const { edges, originalWidth, originalHeight } = placed;
  if (!edges) return 0;
  const along = (edges.top === true ? 1 : 0) + (edges.bottom === true ? 1 : 0);
  const up = (edges.left === true ? 1 : 0) + (edges.right === true ? 1 : 0);
  if (along + up === 0) return 0;
  const lengthM = (along * originalWidth + up * originalHeight) / 100;
  return Number.isFinite(lengthM) && lengthM >= 0 ? lengthM : null;
}

/** The edge banding of a placed piece, priced; null when there is none to count. */
export function edgeSegmentOf(placed: PlacedPiece, ownPricePerM?: number, currency?: AppCurrency): EdgeSegmentCostLine | null {
  if (!placed.edges) return null;
  const presetId = placed.edges.color || 'none';
  const preset = EDGEBANDING_PRESETS.find((e) => e.id === presetId) || EDGEBANDING_PRESETS[0];
  const pricePerMeter = resolveEdgeRatePerMeter(
    placed.edges.pricePerM !== undefined
      ? { kind: 'explicit', pricePerMeter: placed.edges.pricePerM }
      : { kind: 'preset', preset: { id: preset.id, pricePerMeter: edgePricePerM(preset.id, ownPricePerM, currency) } }
  );
  if (pricePerMeter <= 0) return null;
  const lengthM = bandedLengthM(placed);
  return lengthM ? { lengthM, pricePerMeter, edgeId: preset.id } : null;
}

/**
 * The catalog price of one whole panel: its material's price per m² times
 * its area, to the cent. Artisans buy and price panels by the panel, so the
 * catalog default is a price per panel too (user request, 2026-11-13).
 */
export function catalogPanelPrice(
  material: MaterialType | null | undefined,
  widthCm: number,
  heightCm: number,
  currency?: AppCurrency
): number {
  const priceMad = roundCurrency(getMaterialDef((material || 'mdf') as MaterialType).pricePerM2 * ((widthCm * heightCm) / 10000));
  return catalogPriceIn(priceMad, currency);
}

/**
 * How one stock panel is priced, always per panel from the atelier: the
 * artisan's price when set, else the catalog price of that panel. A
 * per-material override still applies for callers of the API that send one
 * (the atelier no longer does; see `withLegacyStockPrice`).
 */
export function sheetPricing(
  sheet: { material?: MaterialType | null; pricePerSheet?: number; width: number; height: number },
  overrides?: Partial<Record<MaterialType, StockPricing>>,
  currency?: AppCurrency
): StockPricing {
  if (isPrice(sheet.pricePerSheet)) return { mode: 'per_sheet', value: sheet.pricePerSheet };
  const material = (sheet.material || 'mdf') as MaterialType;
  return overrides?.[material] ?? { mode: 'per_sheet', value: catalogPanelPrice(material, sheet.width, sheet.height, currency) };
}

/**
 * Work saved while the cut settings still had their own panel price
 * (« Remplacer le prix catalogue du panneau ») gets that price back as the
 * panel's own price, so reopening it keeps the same amount and shows it in
 * the panel price field.
 */
export function withLegacyStockPrice<T extends { material?: MaterialType | null; pricePerSheet?: number; width: number; height: number }>(
  sheet: T,
  overrides: unknown
): T {
  if (isPrice(sheet.pricePerSheet) || !overrides || typeof overrides !== 'object') return sheet;
  const override = (overrides as Record<string, unknown>)[sheet.material || 'mdf'] as Partial<StockPricing> | undefined;
  if (!override || !isPrice(override.value)) return sheet;
  if (override.mode === 'per_sheet') return { ...sheet, pricePerSheet: roundCurrency(override.value) };
  if (override.mode === 'per_m2') return { ...sheet, pricePerSheet: roundCurrency(override.value * ((sheet.width * sheet.height) / 10000)) };
  return sheet;
}

export interface Piece {
  id?: string; name?: string; height: number; width: number; quantity: number;
  material?: MaterialType | null; grainDirection?: boolean; edges?: EdgeBandingConfig;
  preCut?: { height?: number; width?: number }; rotatable?: boolean; color?: string;
  /**
   * Wood grain (ramage) handling for this piece:
   * - 'none'  — no grain constraint (may rotate freely)
   * - 'vertical'   — grain lines run along the piece's height axis
   * - 'horizontal' — grain lines run along the piece's width axis
   * A constrained piece may only be placed with its grain axis parallel to the
   * sheet's grain direction (sheet.grainOrientation; vertical = along height).
   * Left unset on a grained panel, a piece takes 'vertical': its first
   * measure along the grain. 'none' frees it.
   */
  grain?: 'none' | 'vertical' | 'horizontal';
  /** The cut-list sheet (from 1) this piece was read from; absent for a piece added by hand. */
  scanIndex?: number;
  /** Read from a photo, and not yet checked by the artisan: shown in yellow (src/lib/vision/doubts.ts). Never read by the calculation. */
  doubts?: DoubtField[];
  /**
   * On a handle panel (`Sheet.hasHandleProfile`): this piece takes no handle, so
   * it stays out of both profiles. Absent or false: it lies against one, as before.
   */
  noHandle?: boolean;
}
export interface Sheet {
  id?: string; height: number; width: number; kerf: number; margin?: number;
  grainDirection?: boolean; material?: MaterialType; quantity?: number; label?: string;
  /** True when this stock panel has visible grain (ramage) the placed pieces must respect. */
  hasGrain?: boolean;
  /** Direction of the panel's grain: 'vertical' = along height, 'horizontal' = along width. */
  grainOrientation?: 'vertical' | 'horizontal';
  /** True when the two sides along the height carry a moulded J handle (panneau à poignée intégrée). */
  hasHandleProfile?: boolean;
  /** Width of each handle profile, cm. Absent or unusable: 3 (see `handleProfileWidthOf`). */
  handleProfileWidth?: number;
  /** Colour or décor of the panel (« Blanc », « Noyer »), shown in the price detail. */
  color?: string;
  /** What the artisan pays for one such panel, MAD. Absent: the catalog price per m² applies. */
  pricePerSheet?: number;
  /** Set by the optimizer only: this sheet is half of the stock panel, cut this way (see `withHalfLastPanel`). */
  half?: HalfCut;
  /** Set by `stockForRun`: this sheet is an extra stock row of the plan, priced from the main panel. */
  stockRow?: boolean;
  /** Set by `stockForRun` on a J stock row: which sides keep a handle profile ('left' = the row was cut from the panel's side). */
  handleProfiles?: 'both' | 'left';
}
// Single source of truth for supported optimization goals, shared by the API
// schema (enum validation) and the options UI (rendered choices), so neither
// can silently drift from what the optimizer actually implements.
export const OPTIMIZATION_PRIORITY_VALUES = ['linear_guillotine', 'min_waste', 'min_sheets', 'balanced'] as const;
export type OptimizationPriority = (typeof OPTIMIZATION_PRIORITY_VALUES)[number];

export interface OptimizationOptions {
  kerfWidth: number; showLabels: boolean; singleSheetOnly: boolean;
  considerMaterial: boolean; edgeBanding: boolean; grainDirection: boolean;
  optimizationPriority: OptimizationPriority;
  defaultMaterial?: MaterialType;
  /** Minimum offcut width in cm below which a remnant is not classified as reusable. */
  minReusableOffcutWidth?: number;
  /** Minimum offcut height in cm below which a remnant is not classified as reusable. */
  minReusableOffcutHeight?: number;
  /**
   * Cut/labor pricing fed into the shared cost calculator (see
   * `src/lib/costing.ts`). Defaults to a $0 fixed charge so a caller that
   * never configures labor pricing sees no fabricated cost, rather than an
   * invented per-meter estimate.
   */
  laborPricing?: LaborPricing;
  /** The artisan's price per metre of edge banding, every colour (see `edgePricePerM`). */
  edgeBandPricePerM?: number;
  /**
   * The account currency the plan is priced in: the catalog prices (dirham
   * figures) are converted to it. Absent: dirhams, as before.
   */
  currency?: AppCurrency;
  /**
   * Per-material stock price override fed into the shared cost calculator.
   * A material absent from this map keeps using the material library's
   * `pricePerM2` (today's default behavior) — this is strictly an opt-in
   * override, never a required input, so existing callers see no change.
   */
  stockPricingOverrides?: Partial<Record<MaterialType, StockPricing>>;
  /**
   * « Débitage avec demi-panneau »: the last sheet of the plan is half a
   * panel, cut this way. Ignored with more than one stock entry. On a handle
   * panel (J) the way is read against the profiles (see `halfPanelSize`).
   * Absent: every sheet is a whole panel, as before.
   */
  halfLastPanel?: HalfCut;
  /**
   * Quantité panneaux: the stock is a hard limit. An entry with a `quantity`
   * is used at most that many times, one without is unlimited; the engine
   * chooses which panel to open, and what the stock cannot hold is unplaced
   * `no_stock_left`. `halfLastPanel` is ignored. Absent: the last stock entry
   * repeats as needed, as before.
   */
  stockLimits?: boolean;
  /**
   * « Sens des pièces »: the long side of every free piece runs up the panel
   * ('vertical') or across it ('horizontal'), see `alignPieces`. Ignored on a
   * handle panel (J), whose handles already say which way a piece lies.
   * Absent: the engine turns pieces as it needs, as before.
   */
  pieceDirection?: PieceDirection;
}
const DEFAULT_LABOR_PRICING: LaborPricing = { mode: 'fixed', value: 0 };
// The saw kerf and the edge margin both start at zero (user request,
// 2026-11-13): a new job is laid out on the whole panel, and the artisan sets
// the blade thickness and the edge trim to match the workshop. Three
// millimetres of kerf and a centimetre of margin on every edge, applied
// without being asked for, made plans look worse than a competing one that
// counted neither.
export const DEFAULT_STOCK_SHEET: Sheet = {
  id: 's0', height: 278, width: 208, kerf: 0, margin: 0, grainDirection: false, material: 'mdf', quantity: 1,
};
/** Largest edge margin the atelier lets an artisan set, in mm. */
export const MAX_EDGE_MARGIN_MM = 30;
export const OPTIONS_DEFAULTS: OptimizationOptions = {
  kerfWidth: 0, showLabels: true, singleSheetOnly: false, considerMaterial: false,
  edgeBanding: false, grainDirection: false, optimizationPriority: 'linear_guillotine', defaultMaterial: 'mdf',
  minReusableOffcutWidth: 15, minReusableOffcutHeight: 15, laborPricing: DEFAULT_LABOR_PRICING,
};

export interface PlacedPiece {
  pieceId?: string; pieceNumber: number;
  /**
   * The internal *display* name used for on-plan labels (SVG, cut list):
   * the artisan's own name when given, a numbered fallback ("Pièce N"/
   * "Barre N") when not, and — for a 2D piece requested with quantity > 1 —
   * a "× qty" suffix appended to every one of that piece's placed copies.
   * Never the right field for a commercial document: use `baseName`/
   * `isUnnamed` instead (see `deriveQuotationPieces` in
   * src/lib/quotation-items.ts), which keep the artisan's clean, unsuffixed
   * name (or its absence) separate from this display-only string.
   */
  name?: string;
  /**
   * The artisan's own typed name, trimmed — never a fallback and never the
   * "× qty" suffix `name` above may carry. Absent when the piece was left
   * unnamed (see `isUnnamed`).
   *
   * Optional at the type level (rather than required alongside `isUnnamed`)
   * because a `PlacedPiece[]` restored from a project saved before this
   * field existed (a "legacy result") carries neither this nor `isUnnamed`
   * at all — `deriveQuotationPieces` falls back to stripping the known "×
   * qty" suffix from `name` itself in that case.
   */
  baseName?: string;
  /**
   * True when the artisan left this piece's name blank. Absent (never
   * `false`) only for a legacy result predating this field — see `baseName`.
   */
  isUnnamed?: boolean;
  originalHeight: number; originalWidth: number; height: number; width: number;
  x: number; y: number; rotated: boolean; sheetIndex: number; material?: MaterialType | null; color?: string;
  /** Which original request-level `pieces[]` entry this placed unit expands from (see `ExpandedPiece.originalIndex`). */
  originalIndex?: number;
  /** Copied verbatim from the source piece — see `computeCostBreakdown`'s edge cost, which sums this per *placed* unit rather than per requested quantity. */
  edges?: EdgeBandingConfig;
  /**
   * Wood grain (ramage) of this placed unit, carried from the source piece.
   * 'vertical' means grain runs along the as-placed height; the SVG renderer
   * draws parallel grain lines along that axis. Undefined = no grain shown.
   */
  grain?: 'vertical' | 'horizontal';
  /** On a handle panel (`Sheet.hasHandleProfile`), the profiled edge this piece lies against. Absent on a plain panel. */
  handleSide?: HandleSide;
}
export interface Offcut { id: string; x: number; y: number; width: number; height: number; sheetIndex: number; areaM2: number; isReusable: boolean; }
/**
 * One straight guillotine saw pass, produced exactly when `splitFreeRect`
 * divides a free rectangle to free up a placed piece. `lengthCm` is the
 * literal span of that cut (never a perimeter or area-derived estimate) —
 * see `splitFreeRect` for where each instruction comes from.
 */
export interface CutInstruction { id: string; sheetIndex: number; axis: 'horizontal' | 'vertical'; lengthCm: number; }
export interface SheetResult {
  index: number; material: MaterialType; width: number; height: number; pieces: PlacedPiece[]; offcuts: Offcut[]; cuts: CutInstruction[]; usedArea: number; wasteRate: number;
  /** The artisan's name for the stock panel this sheet was cut from, when given. */
  label?: string;
  /** Colour and price of that stock panel, carried for the price (see `sheetPricing`). */
  color?: string;
  pricePerSheet?: number;
  /** Present when this sheet is a half panel: the way the stock panel was cut. */
  half?: HalfCut;
  /** Limited stock only (`OptimizationOptions.stockLimits`): position in the `sheets` given of the stock entry this sheet came from. */
  stockIndex?: number;
  /** Limited stock only: this sheet is an extra stock row (see `Sheet.stockRow`). */
  stockRow?: boolean;
  /**
   * Limited stock on a handle panel (J) only: the handle profiles of the stock
   * entry this sheet was cut from, both on a main panel (see
   * `Sheet.handleProfiles`), also when the entry was opened for pieces without
   * a handle only (they lie clear of its profiles).
   */
  handleProfiles?: 'both' | 'left';
}
export interface MaterialStats { material: MaterialType; sheetsUsed: number; totalPieces: number; usedArea: number; wasteRate: number; }

// Customer-safe summary of how a plan was chosen: what goal was pursued, which
// optional constraints were active, and how many candidate layouts were
// evaluated. Deliberately excludes strategy names/ids or any other
// implementation detail of the packing algorithm.
export interface OptimizationExplanation {
  chosenGoal: OptimizationPriority;
  activeConstraints: string[];
  candidatesEvaluated: number;
}

export interface OptimizationResult {
  success?: boolean; cutMode?: CutMode;
  sheetsUsed: number; sheets: SheetResult[];
  placedPieces: PlacedPiece[]; offcuts: Offcut[]; unplacedPieces: ExpandedPiece[];
  totalAreaAvailable: number; totalAreaUsed: number; wastePercentage: number;
  totalLinearCutMeters: number;
  /** Computed once by the shared calculator (src/lib/costing.ts). Absent when no pricing input is available (e.g. 1D mode today). */
  costBreakdown?: CostBreakdown;
  /**
   * The exact `CostBreakdownInput` passed to `computeCostBreakdown` to
   * produce `costBreakdown` above. Callers that render cost figures from an
   * untrusted copy of this result (e.g. the PDF export route, which receives
   * it back over the network) must recompute `costBreakdown` from this field
   * themselves rather than trust the `costBreakdown` a client sent — see
   * src/app/api/export-pdf/route.ts. Absent exactly when `costBreakdown` is.
   */
  costingInput?: CostBreakdownInput;
  materialStats?: MaterialStats[];
  explanation?: OptimizationExplanation;
  /** Width (cm) of the handle profiles this plan was laid out with. Present on a handle-panel plan only. */
  handleProfileWidth?: number;
  /** The half panel the plan ends with (see `OptimizationOptions.halfLastPanel`). Absent when every sheet is whole. */
  halfPanel?: { sheetIndex: number; width: number; height: number; cut: HalfCut };
  /** « Modifier à la main »: pieces were moved on this plan after it was computed (src/lib/cutting/manual-plan.ts). Same plan key as the computed one: only this tells them apart. */
  handEdited?: true;
}

/**
 * The same plan, priced again with new prices: a changed edge rate or panel
 * price updates the cost without a new optimization (which may cost a
 * credit). Only lines that say what they are can be repriced — an edge
 * segment with its colour, a panel line with the stock panel's material and
 * size (src/lib/cost-detail.ts) — so a result saved before they existed keeps
 * its prices. With the placed pieces at hand, the edge banding is counted
 * again from them: a side without a colour has no segment until a price is
 * set. Otherwise the segments are repriced from their colour, which also
 * replaces a per-piece rate; the atelier never sets one.
 */
export function repriceCostingInput(
  input: CostBreakdownInput,
  prices: {
    edgeBandPricePerM?: number;
    sheet?: Pick<Sheet, 'material' | 'width' | 'height' | 'color' | 'pricePerSheet'> & { kerf?: number };
    /** The account currency, for the catalog prices (see `catalogPriceIn`). */
    currency?: AppCurrency;
    /** The pieces of the plan. */
    placedPieces?: readonly PlacedPiece[];
  }
): CostBreakdownInput {
  const { sheet } = prices;
  // A half panel line has the half's size, not the panel's: it is half of this
  // panel when its size is what halving this panel gives, whichever way it was
  // cut. Another panel of the same material leaves it alone, like the whole lines.
  const isHalfOfThisSheet = (line: SheetCostLine) =>
    !!sheet &&
    HALF_CUTS.some((cut) => {
      const size = halfPanelSize(sheet, cut);
      return line.widthCm === size.width && line.heightCm === size.height;
    });
  const isThisSheet = (line: SheetCostLine) =>
    !!sheet &&
    line.material === (sheet.material || 'mdf') &&
    (line.half === true ? isHalfOfThisSheet(line) : line.widthCm === sheet.width && line.heightCm === sheet.height);
  // An older save may not say a piece's own size, or which colour a segment is.
  const recount = prices.placedPieces
    && input.edge.segments.every((segment) => segment.edgeId !== undefined)
    && prices.placedPieces.every((placed) => bandedLengthM(placed) !== null)
    ? prices.placedPieces.flatMap((placed) => edgeSegmentOf(placed, prices.edgeBandPricePerM, prices.currency) ?? [])
    : null;
  return {
    ...input,
    material: {
      ...input.material,
      sheets: input.material.sheets.map((line) => {
        const isRowOfThisSheet = !!sheet && line.stockRow === true && line.widthCm !== undefined && line.heightCm !== undefined
          && line.material === (sheet.material || 'mdf');
        if (!sheet || !(isRowOfThisSheet || isThisSheet(line))) return line;
        const { color: _previousColor, ...rest } = line;
        void _previousColor;
        const color = sheet.color?.trim().slice(0, 60);
        // A stock row of the list is priced by area from the main panel's price.
        if (isRowOfThisSheet) {
          const mainPrice = sheetPricing(sheet, undefined, prices.currency).value;
          const price = stockRowPrice(mainPrice, sheet, { width: line.widthCm!, height: line.heightCm! });
          return { ...rest, pricing: { mode: 'per_sheet', value: price }, ...(color ? { color } : {}) };
        }
        const wholePricing = sheetPricing(sheet, undefined, prices.currency);
        const pricing: StockPricing = line.half === true
          ? { mode: 'per_sheet', value: halfPanelPrice(wholePricing.value) }
          : wholePricing;
        return { ...rest, pricing, ...(color ? { color } : {}) };
      }),
    },
    edge: {
      ...input.edge,
      segments: recount ?? input.edge.segments.map((segment) =>
        segment.edgeId ? { ...segment, pricePerMeter: edgePricePerM(segment.edgeId, prices.edgeBandPricePerM, prices.currency) } : segment
      ),
    },
  };
}

/** Reason code for a piece left unplaced for a structural (non-geometric) reason. */
export type UnplacedReasonCode = 'no_matching_stock' | 'single_sheet_material_limit' | 'oversize' | 'handle_both_sides' | 'half_panel' | 'no_stock_left';

// Fixed, translated-safe sentences for each `UnplacedReasonCode`. These are
// deliberately static strings — never built by interpolating the piece's raw
// `material` (or any other user-controlled value) — so a malicious or very
// long material string can never be reflected back in API output. The
// material itself remains available, untouched, as the separate typed
// `material` field on `ExpandedPiece`.
const UNPLACED_REASON_TEXT: Record<UnplacedReasonCode, string> = {
  no_matching_stock: 'Aucun panneau en stock ne correspond au matériau de cette pièce.',
  single_sheet_material_limit: 'Cette pièce n\'a pas pu être incluse car une seule plaque est utilisée pour l\'ensemble de la commande, réservée à un autre matériau.',
  oversize: 'Cette pièce est plus grande que le panneau en stock, même pivotée. Augmentez les dimensions du panneau.',
  handle_both_sides: 'Sa hauteur est aussi grande ou plus grande que la largeur du panneau : elle toucherait les deux poignées. Si la poignée est sur le grand côté, écrivez cette mesure en second.',
  half_panel: 'Cette pièce ne tient pas sur le demi-panneau. Décochez « Débitage avec demi-panneau » pour un dernier panneau entier.',
  no_stock_left: 'Pas assez de panneaux en stock',
};

// Oversize on a handle panel: a piece with a handle lies one way only, its
// width (second measure) along the handle, so the shared sentence (« même
// pivotée ») would be wrong. Static like the others.
const HANDLE_OVERSIZE_TEXT = 'Sa largeur, qui longe la poignée, est plus longue que le panneau en stock. Augmentez les dimensions du panneau.';

export interface ExpandedPiece extends Required<Pick<Piece, 'height' | 'width' | 'quantity' | 'material'>> {
  originalIndex: number; id?: string; name?: string;
  /** See `PlacedPiece.baseName` — the artisan's own trimmed name, never a fallback/suffix. Undefined when `isUnnamed`. */
  baseName?: string;
  /** See `PlacedPiece.isUnnamed` — always a definite boolean here (never absent), since this is only ever produced fresh, never restored from a legacy record. */
  isUnnamed: boolean;
  originalHeight: number; originalWidth: number;
  rotatable: boolean; edges?: EdgeBandingConfig; color?: string;
  /** Wood grain constraint carried from the source piece (undefined = none). */
  grain?: 'vertical' | 'horizontal';
  /** True for a piece without a handle laid out on a handle panel (see `Piece.noHandle`). Absent otherwise. */
  noHandle?: boolean;
  /** Set by `alignPieces`: the piece is fixed in the direction chosen, as it came or turned for it. */
  directed?: 'kept' | 'turned';
  /** Set when a piece was never attempted for packing (e.g. no compatible stock). */
  unplacedReasonCode?: UnplacedReasonCode;
  /** Customer-safe, human-readable explanation of `unplacedReasonCode`. */
  unplacedReason?: string;
}

/**
 * The grain of the panels a piece may be cut from: 'vertical' (along the
 * panel's height) or 'horizontal' (along its width). Null when none of them
 * has grain, or when grained panels disagree (each piece then keeps its own
 * setting, laid as for a vertical grain). A handle panel's grain always runs
 * along its height, the only way compatible with the handle.
 */
export function panelGrainOf(sheets: Sheet[]): 'vertical' | 'horizontal' | null {
  const directions = new Set(
    sheets.filter((s) => s.hasGrain).map((s) => (s.grainOrientation === 'horizontal' && !s.hasHandleProfile ? 'horizontal' : 'vertical')),
  );
  return directions.size === 1 ? Array.from(directions)[0] : null;
}

/**
 * The grain a piece is cut with. The artisan's own setting wins: 'none' frees
 * the piece. A piece nobody set follows a grained panel with its first
 * measure (its height) along the grain, the carpenters' rule (customer voice
 * note, 2026-11-25: « the first measure is always the ramage »).
 */
function effectivePieceGrain(p: Piece, panelGrain: 'vertical' | 'horizontal' | null): 'vertical' | 'horizontal' | null {
  if (p.grain === 'vertical' || p.grain === 'horizontal') return p.grain;
  if (p.grain === 'none') return null;
  return panelGrain ? 'vertical' : null;
}

/** Whether the plan may turn this piece on a plain panel: no setting and no grain fixes it. */
export function pieceMayTurn(p: Piece, panelGrain: 'vertical' | 'horizontal' | null, globalGrain: boolean): boolean {
  return p.rotatable !== false && !(p.grainDirection || globalGrain) && effectivePieceGrain(p, panelGrain) === null;
}

function expandPieces(
  pieces: Piece[],
  defaultMaterial: MaterialType,
  globalGrain: boolean,
  panelGrainFor: (material: MaterialType) => 'vertical' | 'horizontal' | null = () => null,
  handleSheet?: Sheet,
): ExpandedPiece[] {
  const result: ExpandedPiece[] = [];
  pieces.forEach((p, i) => {
    const qty = Math.max(1, p.quantity || 1);
    // Grain (ramage) alignment: the packer places a piece unturned with its
    // height along the panel's height. A piece's grain axis must lie along
    // the panel's grain, so it is swapped here when the two differ (a
    // 'horizontal' piece on a vertical-grain panel, a 'vertical' one on a
    // horizontal-grain panel). Either way rotation stays locked.
    // On a handle panel the second measure (width) of a piece with a handle
    // always runs along the handle (owner, 2026-12-03: a client's sheet draws
    // the handle on a width side): its dims are swapped here, once, so the
    // band layout reads its width as the length along the profile, and the
    // placed piece says it is turned. Its own grain setting is ignored. A
    // piece without a handle follows the plain-panel rules (the handle panel's
    // grain is read along its height, see `panelGrainOf`), except that its
    // 'horizontal' setting reads as 'vertical': fixed along the height, like
    // the panel's forced grain.
    const handleLocked = !!handleSheet && !p.noHandle;
    const panelGrain = panelGrainFor((p.material || defaultMaterial) as MaterialType);
    const pieceGrain = handleLocked ? null
      : effectivePieceGrain(handleSheet && p.grain === 'horizontal' ? { ...p, grain: 'vertical' } : p, panelGrain);
    const grainConstrained = pieceGrain !== null;
    const dimsSwappedForGrain = grainConstrained && (pieceGrain === 'horizontal') !== (panelGrain === 'horizontal');
    const baseName = p.name && p.name.trim() ? p.name.trim() : undefined;
    const isUnnamed = baseName === undefined;
    for (let j = 0; j < qty; j++) {
      result.push({
        originalIndex: i, id: p.id ? `${p.id}_${j}` : `p${i}_${j}`,
        // Internal *display* name only (see PlacedPiece.name's doc comment)
        // — the artisan's own clean name lives in `baseName` below.
        name: qty > 1 ? `${baseName ?? `Pièce ${i + 1}`} ×${qty}` : baseName ?? `Pièce ${i + 1}`,
        baseName,
        isUnnamed,
        // Grain (ramage) alignment: a piece whose grain axis differs from the
        // panel's is pre-rotated HERE (dims swapped) and rotation-locked, so
        // its veining always lands parallel to the panel grain. A piece with
        // a handle on a handle panel is swapped too: width along the handle.
        height: dimsSwappedForGrain || handleLocked ? p.width : p.height,
        width: dimsSwappedForGrain || handleLocked ? p.height : p.width,
        quantity: 1,
        material: (p.material || defaultMaterial) as MaterialType,
        originalHeight: p.height, originalWidth: p.width,
        // A grain-constrained piece may never rotate: its grain axis must stay
        // parallel to the sheet's grain, so orientation is fixed at expansion.
        rotatable: !handleLocked && pieceMayTurn(p, panelGrain, globalGrain),
        edges: p.edges,
        color: p.color,
        // As placed, the piece's grain runs along the panel's.
        grain: handleLocked
          ? handleSheet?.hasGrain ? 'vertical' : undefined
          : grainConstrained ? panelGrain ?? 'vertical' : undefined,
        // Only on a handle panel: a plain panel ignores the flag.
        ...(handleSheet && p.noHandle ? { noHandle: true } : {}),
      });
    }
  });
  return result;
}

// ─── 1D Linear Bar Optimization ───────────────────────────────────
export interface BarResult {
  barIndex: number; length: number;
  pieces: { name: string; baseName?: string; isUnnamed: boolean; length: number; x: number; color?: string }[];
  usedLength: number; wasteRate: number;
}

function optimize1D(pieces: Piece[], stockLength: number, kerf: number): BarResult[] {
  const items: { name: string; baseName?: string; isUnnamed: boolean; length: number; color?: string }[] = [];
  pieces.forEach(p => {
    const baseName = p.name && p.name.trim() ? p.name.trim() : undefined;
    const isUnnamed = baseName === undefined;
    for (let j = 0; j < Math.max(1, p.quantity || 1); j++) {
      // Internal *display* name only (see PlacedPiece.name's doc comment) —
      // the artisan's own clean name lives in `baseName` below.
      items.push({ name: baseName ?? `Barre ${items.length + 1}`, baseName, isUnnamed, length: Math.max(p.width, p.height), color: p.color });
    }
  });
  items.sort((a, b) => b.length - a.length); // Largest-first fit
  const bars: BarResult[] = [];
  for (const item of items) {
    let placed = false;
    for (const bar of bars) {
      const usedSoFar = bar.pieces.reduce((s, p) => s + p.length + kerf, 0);
      if (usedSoFar + item.length <= bar.length) {
        const x = bar.pieces.length === 0 ? 0 : usedSoFar;
        bar.pieces.push({ ...item, x });
        bar.usedLength = usedSoFar + item.length;
        placed = true; break;
      }
    }
    if (!placed) {
      bars.push({
        barIndex: bars.length, length: stockLength, pieces: [{ ...item, x: 0 }],
        usedLength: item.length, wasteRate: 0,
      });
    }
  }
  for (const b of bars) { b.wasteRate = Math.round((1 - b.usedLength / b.length) * 1000) / 10; }
  return bars;
}

export function optimizeCutting1D(pieces: Piece[], stockLength: number, kerf: number): OptimizationResult {
  const bars = optimize1D(pieces, stockLength, kerf / 10);
  const sheets: SheetResult[] = bars.map((b, i) => ({
    index: i, material: 'mdf' as MaterialType, width: stockLength, height: 1,
    pieces: b.pieces.map((p, j) => ({
      pieceNumber: j + 1, name: p.name, baseName: p.baseName, isUnnamed: p.isUnnamed,
      originalHeight: 1, originalWidth: p.length,
      height: 1, width: p.length, x: p.x, y: 0, rotated: false,
      sheetIndex: i, material: 'mdf' as MaterialType,
      color: p.color,
    })),
    offcuts: [{ id: `sheet${i}_offcut_bar`, x: b.usedLength, y: 0, width: stockLength - b.usedLength, height: 1, sheetIndex: i, areaM2: 0, isReusable: (stockLength - b.usedLength) > 1 }],
    // 1D mode does not (yet) model individual guillotine cuts per bar — see
    // optimizeCutting2D's `cuts`/`totalLinearCutMeters` for the 2D model.
    cuts: [],
    usedArea: b.usedLength, wasteRate: b.wasteRate,
  }));
  const totalAvail = bars.length * stockLength;
  const totalUsed = bars.reduce((s, b) => s + b.usedLength, 0);
  return {
    cutMode: '1d', sheetsUsed: bars.length, sheets,
    placedPieces: sheets.flatMap(s => s.pieces), offcuts: sheets.flatMap(s => s.offcuts),
    unplacedPieces: [], totalAreaAvailable: totalAvail, totalAreaUsed: totalUsed,
    wastePercentage: totalAvail > 0 ? Math.round((1 - totalUsed / totalAvail) * 1000) / 10 : 0,
    totalLinearCutMeters: bars.reduce((s, b) => s + b.pieces.length, 0) * kerf / 10000,
    // No pricing input flows into 1D mode today (no per-bar stock price is
    // configured anywhere upstream), so costBreakdown is left undefined
    // rather than fabricated — see src/lib/costing.ts's module doc.
  };
}

// ─── 2D Guillotine Packer ─────────────────────────────────────────
type StripAxis = 'rows' | 'columns';
type PieceOrdering = 'area_desc' | 'height_desc' | 'width_desc' | 'long_side_desc' | 'perimeter_desc';
type LevelSelection = 'first_fit' | 'tight_primary' | 'tight_secondary';

interface PackingStrategy {
  id: string;
  axis: StripAxis;
  order: PieceOrdering;
  levelSelection: LevelSelection;
  /**
   * Which per-sheet packer this strategy drives:
   * - 'free_rect' (default) — the maximal-free-rectangle guillotine packer
   *   (`packSheetWithFreeRects`), which places pieces one at a time wherever
   *   they score best.
   * - 'band' — the shared-width band packer (`packSheetWithSharedWidthBands`),
   *   which first groups pieces that share a common dimension and cuts each
   *   group from one full-width band, so pieces of the same width come off the
   *   SAME rip instead of being scattered across leftover rectangles.
   * - 'filled_band' — the filled band packer (`packSheetWithFilledBands`),
   *   whose bands run along `axis` and each take the combination of pieces
   *   that fills their length best.
   */
  mode?: 'free_rect' | 'band' | 'filled_band';
}

interface PlacementCandidate {
  freeRectIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotated: boolean;
  score: [number, number, number, number];
}

interface FreeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SheetPackingCandidate {
  pieces: PlacedPiece[];
  remaining: ExpandedPiece[];
  usedArea: number;
  freeRects: FreeRect[];
  cuts: CutInstruction[];
}

interface PlanCandidate {
  sheets: SheetResult[];
  placedPieces: PlacedPiece[];
  unplacedPieces: ExpandedPiece[];
  totalAreaUsed: number;
  totalAreaAvailable: number;
}

interface PartialPlanCandidate extends PlanCandidate {
  remaining: ExpandedPiece[];
  nextPieceNumber: number;
  /** Limited stock only (`PlanSearchControls.finiteStock`): position of the next stock panel to open. */
  stockCursor?: number;
}

const PACKING_STRATEGIES: PackingStrategy[] = [
  { id: 'row-area-first', axis: 'rows', order: 'area_desc', levelSelection: 'first_fit' },
  { id: 'row-height-tight-primary', axis: 'rows', order: 'height_desc', levelSelection: 'tight_primary' },
  { id: 'row-width-tight-secondary', axis: 'rows', order: 'width_desc', levelSelection: 'tight_secondary' },
  { id: 'row-long-side-tight-primary', axis: 'rows', order: 'long_side_desc', levelSelection: 'tight_primary' },
  { id: 'column-area-first', axis: 'columns', order: 'area_desc', levelSelection: 'first_fit' },
  { id: 'column-width-tight-primary', axis: 'columns', order: 'width_desc', levelSelection: 'tight_primary' },
  { id: 'column-height-tight-secondary', axis: 'columns', order: 'height_desc', levelSelection: 'tight_secondary' },
  { id: 'column-perimeter-tight-primary', axis: 'columns', order: 'perimeter_desc', levelSelection: 'tight_primary' },
  // Workshop practice: pieces that share a width belong on the same saw line —
  // one long rip frees the band, then crosscuts inside it. See
  // `packSheetWithSharedWidthBands`.
  { id: 'band-width-shared', axis: 'rows', order: 'long_side_desc', levelSelection: 'tight_primary', mode: 'band' },
];

// Bands filled at their best, across the panel and along its height (see
// `packSheetWithFilledBands`). They are kept out of the table above on
// purpose: a plan search keeps only a handful of partial plans per panel, so
// two more strategies in the same search change which ones survive, and with
// them plans customers have already checked at the saw. These run in a search
// of their own, whose plan is taken only when it saves a panel or places more
// pieces (see `runStrategySearch`).
const FILLED_BAND_STRATEGIES: PackingStrategy[] = [
  { id: 'band-filled-rows', axis: 'rows', order: 'long_side_desc', levelSelection: 'tight_primary', mode: 'filled_band' },
  { id: 'band-filled-columns', axis: 'columns', order: 'long_side_desc', levelSelection: 'tight_primary', mode: 'filled_band' },
];

function compareNumbersDesc(a: number, b: number): number {
  return b - a;
}

function compareTuples(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function getPieceSortComparator(order: PieceOrdering): (a: ExpandedPiece, b: ExpandedPiece) => number {
  return (a, b) => {
    const areaDiff = compareNumbersDesc(a.width * a.height, b.width * b.height);
    const longSideDiff = compareNumbersDesc(Math.max(a.width, a.height), Math.max(b.width, b.height));
    const heightDiff = compareNumbersDesc(a.height, b.height);
    const widthDiff = compareNumbersDesc(a.width, b.width);
    const perimeterDiff = compareNumbersDesc((a.width + a.height), (b.width + b.height));
    const idDiff = String(a.id || '').localeCompare(String(b.id || ''));

    switch (order) {
      case 'height_desc':
        return heightDiff || widthDiff || areaDiff || idDiff;
      case 'width_desc':
        return widthDiff || heightDiff || areaDiff || idDiff;
      case 'long_side_desc':
        return longSideDiff || areaDiff || heightDiff || widthDiff || idDiff;
      case 'perimeter_desc':
        return perimeterDiff || areaDiff || longSideDiff || idDiff;
      case 'area_desc':
      default:
        return areaDiff || longSideDiff || heightDiff || widthDiff || idDiff;
    }
  };
}

function getStockSequence(sheets: Sheet[]): Sheet[] {
  const expanded: Sheet[] = [];
  for (const sheet of sheets) {
    const qty = Math.max(1, Math.floor(sheet.quantity || 1));
    for (let i = 0; i < qty; i += 1) expanded.push(sheet);
  }
  return expanded.length > 0 ? expanded : [{ width: 0, height: 0, kerf: 0 }];
}

function getSheetForIndex(stockSequence: Sheet[], originalSheets: Sheet[], sheetIndex: number): Sheet {
  if (sheetIndex < stockSequence.length) return stockSequence[sheetIndex];
  return stockSequence[stockSequence.length - 1] || originalSheets[originalSheets.length - 1];
}

function buildPlacementScore(
  strategy: PackingStrategy,
  primarySlack: number,
  secondarySlack: number,
  areaSlack: number,
  origin: number
): [number, number, number, number] {
  if (strategy.levelSelection === 'first_fit') {
    return [
      origin,
      primarySlack,
      secondarySlack,
      areaSlack,
    ];
  }

  if (strategy.levelSelection === 'tight_secondary') {
    return [
      secondarySlack,
      primarySlack,
      areaSlack,
      origin,
    ];
  }

  return [
    primarySlack,
    secondarySlack,
    areaSlack,
    origin,
  ];
}

function tryPlaceOnSheet(
  item: ExpandedPiece,
  sheet: Sheet,
  strategy: PackingStrategy,
  freeRects: FreeRect[]
): PlacementCandidate | null {
  const allowRotation = item.rotatable;
  const candidates: PlacementCandidate[] = [];

  for (let rotationIndex = 0; rotationIndex <= (allowRotation ? 1 : 0); rotationIndex += 1) {
    const rotated = rotationIndex === 1;
    const width = rotated ? item.height : item.width;
    const height = rotated ? item.width : item.height;
    if (width <= 0 || height <= 0) continue;

    for (let freeRectIndex = 0; freeRectIndex < freeRects.length; freeRectIndex += 1) {
      const freeRect = freeRects[freeRectIndex];
      if (width > freeRect.width + 1e-9 || height > freeRect.height + 1e-9) continue;

      const primarySlack = strategy.axis === 'rows' ? freeRect.width - width : freeRect.height - height;
      const secondarySlack = strategy.axis === 'rows' ? freeRect.height - height : freeRect.width - width;
      const areaSlack = (freeRect.width * freeRect.height) - (width * height);
      const origin = strategy.axis === 'rows'
        ? (freeRect.y * Math.max(1, sheet.width)) + freeRect.x
        : (freeRect.x * Math.max(1, sheet.height)) + freeRect.y;

      candidates.push({
        freeRectIndex,
        x: freeRect.x,
        y: freeRect.y,
        width,
        height,
        rotated,
        score: buildPlacementScore(strategy, primarySlack, secondarySlack, areaSlack, origin),
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const scoreDiff = compareTuples(a.score, b.score);
    if (scoreDiff !== 0) return scoreDiff;
    return a.rotated === b.rotated ? 0 : (a.rotated ? 1 : -1);
  });

  return candidates[0];
}

interface SplitCut { axis: 'horizontal' | 'vertical'; lengthCm: number; }
interface SplitOutcome { rects: FreeRect[]; cuts: SplitCut[]; }

// Every branch below both (a) carves the leftover free area and (b) records
// the exact saw pass that carving represents — the two are the same
// geometric fact, so `lengthCm` is never anything but the literal span
// `splitFreeRect` itself computes (no perimeter/area-derived estimate).
function splitFreeRect(rect: FreeRect, width: number, height: number, kerf: number, axis: StripAxis): SplitOutcome {
  const rightWidth = rect.width - width - kerf;
  const bottomHeight = rect.height - height - kerf;
  const rects: FreeRect[] = [];
  const cuts: SplitCut[] = [];

  if (axis === 'rows') {
    if (rightWidth > 1e-9 && height > 1e-9) {
      rects.push({ x: rect.x + width + kerf, y: rect.y, width: rightWidth, height });
      // Vertical cut trimming the placed piece from the rest of its shelf.
      cuts.push({ axis: 'vertical', lengthCm: height });
    }
    if (bottomHeight > 1e-9) {
      rects.push({ x: rect.x, y: rect.y + height + kerf, width: rect.width, height: bottomHeight });
      // Horizontal cut separating this shelf from the remainder below it.
      cuts.push({ axis: 'horizontal', lengthCm: rect.width });
    }
  } else {
    if (rightWidth > 1e-9) {
      rects.push({ x: rect.x + width + kerf, y: rect.y, width: rightWidth, height: rect.height });
      // Vertical cut separating this column from the remainder to its right.
      cuts.push({ axis: 'vertical', lengthCm: rect.height });
    }
    if (bottomHeight > 1e-9 && width > 1e-9) {
      rects.push({ x: rect.x, y: rect.y + height + kerf, width, height: bottomHeight });
      // Horizontal cut trimming the placed piece from the rest of its column.
      cuts.push({ axis: 'horizontal', lengthCm: width });
    }
  }

  return { rects, cuts };
}

function pruneFreeRects(freeRects: FreeRect[]): FreeRect[] {
  return freeRects.filter((rect, rectIndex) => !freeRects.some((other, otherIndex) => {
    if (rectIndex === otherIndex) return false;
    const contained = (
      rect.x >= other.x - 1e-9 &&
      rect.y >= other.y - 1e-9 &&
      rect.x + rect.width <= other.x + other.width + 1e-9 &&
      rect.y + rect.height <= other.y + other.height + 1e-9
    );
    if (!contained) return false;
    // Exact duplicates are mutually "contained" in each other; without a tiebreaker
    // every copy would drop itself, leaving zero survivors instead of one. Keep the
    // lowest-indexed copy so exact duplicates dedupe to a single rectangle.
    const isExactDuplicate = (
      Math.abs(rect.x - other.x) <= 1e-9 &&
      Math.abs(rect.y - other.y) <= 1e-9 &&
      Math.abs(rect.width - other.width) <= 1e-9 &&
      Math.abs(rect.height - other.height) <= 1e-9
    );
    return isExactDuplicate ? otherIndex < rectIndex : true;
  }));
}

function sortFreeRects(freeRects: FreeRect[], axis: StripAxis): FreeRect[] {
  return [...freeRects].sort((a, b) => {
    if (axis === 'rows') return a.y - b.y || a.x - b.x || a.width - b.width || a.height - b.height;
    return a.x - b.x || a.y - b.y || a.height - b.height || a.width - b.width;
  });
}

function packSheetWithFreeRects(
  items: ExpandedPiece[],
  sheet: Sheet,
  strategy: PackingStrategy,
  sheetIndex: number,
  nextPieceNumber: number,
  /** Where pieces may go; absent, the whole sheet inside its margin. */
  initialFreeRects?: FreeRect[]
): SheetPackingCandidate {
  const margin = Math.max(0, sheet.margin || 0);
  const usableWidth = Math.max(0, sheet.width - (margin * 2));
  const usableHeight = Math.max(0, sheet.height - (margin * 2));
  const kerf = Math.max(0, sheet.kerf || 0);
  let freeRects: FreeRect[] = initialFreeRects
    ? sortFreeRects(initialFreeRects.map((rect) => ({ ...rect })), strategy.axis)
    : usableWidth > 0 && usableHeight > 0
      ? [{ x: margin, y: margin, width: usableWidth, height: usableHeight }]
      : [];
  const orderedItems = [...items].sort(getPieceSortComparator(strategy.order));
  const placedIds = new Set<string>();
  const pieces: PlacedPiece[] = [];
  const cuts: CutInstruction[] = [];
  let usedArea = 0;

  for (const item of orderedItems) {
    const placement = tryPlaceOnSheet(item, sheet, strategy, freeRects);
    if (!placement) continue;

    const targetRect = freeRects[placement.freeRectIndex];
    freeRects = freeRects.filter((_, index) => index !== placement.freeRectIndex);
    const split = splitFreeRect(targetRect, placement.width, placement.height, kerf, strategy.axis);
    freeRects.push(...split.rects);
    freeRects = sortFreeRects(pruneFreeRects(freeRects), strategy.axis);
    for (const cut of split.cuts) {
      cuts.push({ id: `sheet${sheetIndex}_cut_${cuts.length}`, sheetIndex, axis: cut.axis, lengthCm: cut.lengthCm });
    }

    placedIds.add(item.id || '');
    pieces.push({
      pieceId: item.id,
      pieceNumber: nextPieceNumber + pieces.length,
      name: item.name,
      baseName: item.baseName,
      isUnnamed: item.isUnnamed,
      originalHeight: item.originalHeight,
      originalWidth: item.originalWidth,
      height: placement.height,
      width: placement.width,
      x: placement.x,
      y: placement.y,
      rotated: placement.rotated || item.directed === 'turned',
      sheetIndex,
      material: item.material,
      color: item.color,
      originalIndex: item.originalIndex,
      edges: item.edges,
      // As-placed grain axis: a 'vertical' grain piece stays vertical (never
      // rotated), a 'horizontal' one stays horizontal. Rotation is blocked at
      // expandPieces, so the source axis always equals the placed axis.
      grain: item.grain,
    });
    usedArea += placement.width * placement.height;
  }

  return {
    pieces,
    remaining: orderedItems.filter((item) => !placedIds.has(item.id || '')),
    usedArea,
    freeRects,
    cuts,
  };
}

// ─── Shared-width band packing ────────────────────────────────────
//
// Classic workshop practice for a guillotine saw: every piece that shares a
// width is cut from ONE band — a single long rip frees a full-width strip of
// that width, then short crosscuts inside the strip release the individual
// pieces. The free-rectangle packer above optimizes area and will happily
// scatter same-width pieces into unrelated leftover rectangles, which costs
// the operator extra saw passes and a messy floor plan; this packer optimizes
// for the shared saw line instead. Both compete in the same plan search (see
// `runStrategySearch`), so the band layout only wins when it actually scores
// better under the active goal.

// Two band dimensions count as "the same width" when they agree to this many
// cm decimals, so floating-point noise never splits one band in two.
const BAND_DIMENSION_DECIMALS = 6;
function bandDimensionKey(value: number): string {
  return roundTo(value, BAND_DIMENSION_DECIMALS).toFixed(BAND_DIMENSION_DECIMALS);
}

/** One way a piece can sit inside a band: its band dimension becomes the band's height, the other its length along the rip. */
interface BandOrientation { bandHeight: number; length: number; rotated: boolean; }

// Rotation-aware candidate band dimensions for one piece. A piece that may
// rotate can join a band matching EITHER of its dimensions; a rotation-locked
// piece (rotatable=false — which is exactly how `expandPieces` encodes an
// active grain/ramage constraint) keeps its stored h×w, so it can only ever
// join a band whose height equals its fixed height. A grain-locked piece is
// therefore never rotated to fit a band; if no band matches it, it simply
// forms its own.
function getBandOrientations(item: ExpandedPiece): BandOrientation[] {
  const natural: BandOrientation = { bandHeight: item.height, length: item.width, rotated: false };
  if (!item.rotatable) return [natural];
  const rotated: BandOrientation = { bandHeight: item.width, length: item.height, rotated: true };
  if (bandDimensionKey(natural.bandHeight) === bandDimensionKey(rotated.bandHeight)) return [natural];
  return [natural, rotated];
}

interface BandMember { item: ExpandedPiece; length: number; rotated: boolean; }
interface BandGroup { bandHeight: number; members: BandMember[] }

// Greedy shared-width grouping: repeatedly take the band dimension that gathers
// the most piece AREA among the pieces still ungrouped, assign every piece that
// can join it, and continue with what is left. Maximizing area (rather than
// piece count) keeps the big shared rip — the one that dominates cut length —
// as the first band. Pieces that fit no band at all on this sheet (too long for
// the usable width, or thicker than the usable height in every orientation) are
// left ungrouped for the caller to carry over to the next sheet.
function buildSharedWidthBandGroups(items: ExpandedPiece[], usableWidth: number, usableHeight: number): BandGroup[] {
  const groups: BandGroup[] = [];
  let ungrouped = [...items];

  while (ungrouped.length > 0) {
    const byBandKey = new Map<string, BandGroup>();

    for (const item of ungrouped) {
      for (const orientation of getBandOrientations(item)) {
        if (orientation.bandHeight > usableHeight + 1e-9) continue;
        if (orientation.length > usableWidth + 1e-9) continue;
        const key = bandDimensionKey(orientation.bandHeight);
        const group = byBandKey.get(key);
        const member: BandMember = { item, length: orientation.length, rotated: orientation.rotated };
        if (group) group.members.push(member);
        else byBandKey.set(key, { bandHeight: orientation.bandHeight, members: [member] });
      }
    }

    if (byBandKey.size === 0) break;

    const groupArea = (group: BandGroup) => group.members.reduce((sum, m) => sum + (m.length * group.bandHeight), 0);
    // Deterministic pick: most grouped area, then the taller band (band heights
    // are the map keys, so no two candidates can tie on both) — never map
    // insertion order.
    const best = Array.from(byBandKey.values())
      .sort((a, b) => (groupArea(b) - groupArea(a)) || (b.bandHeight - a.bandHeight))[0];

    groups.push(best);
    const claimed = new Set(best.members.map((m) => m.item));
    ungrouped = ungrouped.filter((item) => !claimed.has(item));
  }

  return groups;
}

// Packs one sheet band by band, bottom-up. Every band is a full-usable-width
// horizontal level whose height IS the shared band dimension, filled best-fit
// (longest piece that still fits the remaining run) so the crosscuts inside a
// band stay as few as possible. Kerf and margins are consumed exactly as
// `splitFreeRect` does for the free-rectangle packer — a band's rip is the
// horizontal cut across the usable width, a crosscut is a vertical cut the
// height of the band — so the two packers' `totalLinearCutMeters` are directly
// comparable.
function packSheetWithSharedWidthBands(
  items: ExpandedPiece[],
  sheet: Sheet,
  sheetIndex: number,
  nextPieceNumber: number
): SheetPackingCandidate {
  const margin = Math.max(0, sheet.margin || 0);
  const usableWidth = Math.max(0, sheet.width - (margin * 2));
  const usableHeight = Math.max(0, sheet.height - (margin * 2));
  const kerf = Math.max(0, sheet.kerf || 0);
  const pieces: PlacedPiece[] = [];
  const cuts: CutInstruction[] = [];
  const freeRects: FreeRect[] = [];
  const placedItems = new Set<ExpandedPiece>();
  let usedArea = 0;

  if (usableWidth <= 0 || usableHeight <= 0) {
    return { pieces, remaining: [...items], usedArea, freeRects, cuts };
  }

  const bottomEdge = margin + usableHeight;
  const rightEdge = margin + usableWidth;
  const groups = buildSharedWidthBandGroups(items, usableWidth, usableHeight);
  let cursorY = margin;

  for (const group of groups) {
    // Longest run first: the piece ordering inside a band decides how many
    // bands the group needs, and longest-first is the classic decreasing fill.
    const pending = [...group.members].sort((a, b) => (b.length - a.length) || String(a.item.id || '').localeCompare(String(b.item.id || '')));

    while (pending.length > 0 && cursorY + group.bandHeight <= bottomEdge + 1e-9) {
      let cursorX = margin;
      let placedInBand = 0;

      while (pending.length > 0) {
        // Best fit = the longest remaining member that still fits the run left
        // in this band, which leaves the smallest end-of-band offcut.
        const nextIndex = pending.findIndex((member) => member.length <= (rightEdge - cursorX) + 1e-9);
        if (nextIndex === -1) break;
        const [member] = pending.splice(nextIndex, 1);

        pieces.push({
          pieceId: member.item.id,
          pieceNumber: nextPieceNumber + pieces.length,
          name: member.item.name,
          baseName: member.item.baseName,
          isUnnamed: member.item.isUnnamed,
          originalHeight: member.item.originalHeight,
          originalWidth: member.item.originalWidth,
          height: group.bandHeight,
          width: member.length,
          x: cursorX,
          y: cursorY,
          rotated: member.rotated || member.item.directed === 'turned',
          sheetIndex,
          material: member.item.material,
          color: member.item.color,
          originalIndex: member.item.originalIndex,
          edges: member.item.edges,
          // Rotation is blocked at expandPieces for any grain-constrained
          // piece, so a placed unit's grain axis always equals its source axis.
          grain: member.item.grain,
        });
        placedItems.add(member.item);
        usedArea += member.length * group.bandHeight;
        placedInBand += 1;

        const runLeft = rightEdge - (cursorX + member.length) - kerf;
        if (runLeft > 1e-9) {
          // Crosscut releasing this piece from the rest of its band.
          cuts.push({ id: `sheet${sheetIndex}_cut_${cuts.length}`, sheetIndex, axis: 'vertical', lengthCm: group.bandHeight });
        }
        cursorX += member.length + kerf;
      }

      if (placedInBand === 0) break;

      const bandLeftover = rightEdge - cursorX;
      if (bandLeftover > 1e-9) freeRects.push({ x: cursorX, y: cursorY, width: bandLeftover, height: group.bandHeight });

      const heightLeft = bottomEdge - (cursorY + group.bandHeight) - kerf;
      if (heightLeft > 1e-9) {
        // The long rip separating this band from the material below it.
        cuts.push({ id: `sheet${sheetIndex}_cut_${cuts.length}`, sheetIndex, axis: 'horizontal', lengthCm: usableWidth });
      }
      cursorY += group.bandHeight + kerf;
    }
  }

  const tailHeight = bottomEdge - cursorY;
  if (tailHeight > 1e-9) freeRects.push({ x: margin, y: cursorY, width: usableWidth, height: tailHeight });

  return {
    pieces,
    remaining: items.filter((item) => !placedItems.has(item)),
    usedArea,
    freeRects: sortFreeRects(pruneFreeRects(freeRects), 'rows'),
    cuts,
  };
}

// ─── Filled band packing ──────────────────────────────────────────
//
// The shared-width packer above lays its bands across the panel only, gives
// every piece to one band dimension up front and fills a band longest piece
// first. That misses plans a carpenter finds by hand (customer report,
// 2026-11-15: 19 pieces sharing the dimensions 70 and 33 came out on two
// 206 × 279 panels; as four bands running the panel's height, 70 + 70 + 33 +
// 33, they fill one). This packer differs on the three points:
//
// - bands run either way: across the panel ('rows') or along its height
//   ('columns'), one strategy each;
// - each band takes the combination of pieces that fills its length best,
//   found exactly rather than longest first;
// - a piece is not tied to one dimension: a 70 × 33 piece lies in a 70 band or
//   a 33 band, whichever band is being filled when it is taken.
//
// Kerf, margins and saw passes are counted exactly as in the shared-width
// packer, so the plans of both compare on the same `totalLinearCutMeters`.

// Band lengths are filled in whole millimetres, the precision pieces are
// entered at. A length that is not a whole millimetre counts as the next one
// up, so a band is never overfilled.
const BAND_FILL_UNITS_PER_CM = 10;

interface BandFillMember { item: ExpandedPiece; length: number; rotated: boolean; }
interface FilledBand { size: number; members: BandFillMember[]; filled: number; }

// Which band to lay next among the candidates, each already filled at its
// best: the one filled closest to its full length, or the one that places the
// most area. Neither is always right, so a panel is banded under each rule and
// the banding that places more area is kept.
type BandChoiceRule = 'fullest' | 'largest';
const BAND_CHOICE_RULES: BandChoiceRule[] = ['fullest', 'largest'];

/** The ways a piece can lie in a band along `axis`: `size` across the band, `length` along it. */
function getBandFillOrientations(item: ExpandedPiece, axis: StripAxis): { size: number; length: number; rotated: boolean }[] {
  return getBandOrientations(item).map((orientation) => (axis === 'rows'
    ? { size: orientation.bandHeight, length: orientation.length, rotated: orientation.rotated }
    : { size: orientation.length, length: orientation.bandHeight, rotated: orientation.rotated }));
}

// The best fill of a run depends only on the run, the kerf and the lengths on
// offer, and one job asks for the same ones over and over: every plan the
// search tries bands the pieces it has left, and most dimensions are untouched
// from one try to the next. Answers are kept by those three, as positions in
// the list of lengths, so they hold for any job. The limit only bounds memory.
const BAND_FILL_MEMO_LIMIT = 20_000;
const bandFillMemo = new Map<string, number[]>();

// The members whose lengths, a kerf apart, fill the most of `run`: a subset
// sum over lengths in whole millimetres. `members` come longest first, and
// among equal fills the one found first is kept, which favours long pieces and
// so fewer crosscuts.
function fillBandRun(members: BandFillMember[], run: number, kerf: number): BandFillMember[] {
  // Each piece takes its length and one kerf; the last needs no kerf after
  // it, which is the same as a run one kerf longer.
  const spanOf = (chosen: BandFillMember[]) => chosen.reduce((sum, member) => sum + member.length + kerf, 0) - kerf;
  if (spanOf(members) <= run + 1e-9) return members;

  const memoKey = `${run}|${kerf}|${members.map((member) => member.length).join(',')}`;
  const remembered = bandFillMemo.get(memoKey);
  if (remembered) return remembered.map((index) => members[index]);

  const capacity = Math.floor(((run + kerf) * BAND_FILL_UNITS_PER_CM) + 1e-6);
  const weights = members.map((member) => Math.max(1, Math.ceil(((member.length + kerf) * BAND_FILL_UNITS_PER_CM) - 1e-6)));
  // takenBy[s] is the member that first brought the total to s, -1 while s is
  // out of reach. Members are offered one at a time and totals walked
  // downwards, so a member is never counted twice in one total.
  const takenBy = new Int32Array(capacity + 1).fill(-1);
  let reach = 0;
  for (let index = 0; index < members.length && reach < capacity; index += 1) {
    const weight = weights[index];
    for (let total = Math.min(capacity, reach + weight); total >= weight; total -= 1) {
      if (takenBy[total] !== -1) continue;
      if (total === weight || takenBy[total - weight] !== -1) {
        takenBy[total] = index;
        if (total > reach) reach = total;
      }
    }
  }

  const picked: number[] = [];
  for (let total = reach; total > 0; total -= weights[takenBy[total]]) picked.push(takenBy[total]);
  picked.reverse();
  // Whole millimetres round a length to within a millionth; the real lengths
  // decide, and the shortest piece goes if they run over.
  while (picked.length > 0 && spanOf(picked.map((index) => members[index])) > run + 1e-9) picked.pop();

  if (bandFillMemo.size >= BAND_FILL_MEMO_LIMIT) bandFillMemo.clear();
  bandFillMemo.set(memoKey, picked);
  return picked.map((index) => members[index]);
}

// Bands for one panel, chosen one at a time: every dimension still present
// among the unplaced pieces is filled at its best, `rule` picks one, its
// pieces leave the list, and so on until no band fits what is left of the
// panel.
function chooseFilledBands(
  items: ExpandedPiece[],
  axis: StripAxis,
  run: number,
  stack: number,
  kerf: number,
  rule: BandChoiceRule
): FilledBand[] {
  const bands: FilledBand[] = [];
  let unplaced = items;
  let stackLeft = stack;

  while (unplaced.length > 0) {
    const bySize = new Map<string, { size: number; members: BandFillMember[] }>();
    for (const item of unplaced) {
      for (const orientation of getBandFillOrientations(item, axis)) {
        if (orientation.size > stackLeft + 1e-9 || orientation.length > run + 1e-9) continue;
        const key = bandDimensionKey(orientation.size);
        const member: BandFillMember = { item, length: orientation.length, rotated: orientation.rotated };
        const group = bySize.get(key);
        if (group) group.members.push(member);
        else bySize.set(key, { size: orientation.size, members: [member] });
      }
    }

    let best: FilledBand | null = null;
    let bestScore: number[] = [];
    for (const group of Array.from(bySize.values())) {
      group.members.sort((a, b) => (b.length - a.length) || String(a.item.id || '').localeCompare(String(b.item.id || '')));
      const members = fillBandRun(group.members, run, kerf);
      if (members.length === 0) continue;

      const filled = members.reduce((sum, member) => sum + member.length, 0);
      const score = rule === 'fullest' ? [filled / run, group.size] : [filled * group.size, filled / run];
      if (!best || compareTuples(score, bestScore) > 0) {
        best = { size: group.size, members, filled };
        bestScore = score;
      }
    }

    if (!best) break;
    bands.push(best);
    const taken = new Set(best.members.map((member) => member.item));
    unplaced = unplaced.filter((item) => !taken.has(item));
    stackLeft -= best.size + kerf;
  }

  return bands;
}

function packSheetWithFilledBands(
  items: ExpandedPiece[],
  sheet: Sheet,
  axis: StripAxis,
  sheetIndex: number,
  nextPieceNumber: number
): SheetPackingCandidate {
  const { margin, kerf, width: usableWidth, height: usableHeight } = usableSpan(sheet);
  const pieces: PlacedPiece[] = [];
  const cuts: CutInstruction[] = [];
  const freeRects: FreeRect[] = [];
  let usedArea = 0;

  if (usableWidth <= 0 || usableHeight <= 0) {
    return { pieces, remaining: [...items], usedArea, freeRects, cuts };
  }

  const alongWidth = axis === 'rows';
  const run = alongWidth ? usableWidth : usableHeight;
  const stack = alongWidth ? usableHeight : usableWidth;
  // The same pieces always band the same way, whatever order they come in.
  const ordered = [...items].sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));

  let bands: FilledBand[] = [];
  let bandedArea = -1;
  for (const rule of BAND_CHOICE_RULES) {
    const candidate = chooseFilledBands(ordered, axis, run, stack, kerf, rule);
    const area = candidate.reduce((sum, band) => sum + (band.filled * band.size), 0);
    if (area > bandedArea + 1e-9) {
      bands = candidate;
      bandedArea = area;
    }
  }

  // Widest band first, bands of one size side by side: the fence is set once
  // per size. Which band sits where changes neither the fit nor the cuts.
  bands = [...bands].sort((a, b) => (b.size - a.size) || (b.filled - a.filled));

  const runEnd = margin + run;
  const stackEnd = margin + stack;
  const placedItems = new Set<ExpandedPiece>();
  let stackCursor = margin;

  for (const band of bands) {
    let runCursor = margin;

    for (const member of band.members) {
      pieces.push({
        pieceId: member.item.id,
        pieceNumber: nextPieceNumber + pieces.length,
        name: member.item.name,
        baseName: member.item.baseName,
        isUnnamed: member.item.isUnnamed,
        originalHeight: member.item.originalHeight,
        originalWidth: member.item.originalWidth,
        height: alongWidth ? band.size : member.length,
        width: alongWidth ? member.length : band.size,
        x: alongWidth ? runCursor : stackCursor,
        y: alongWidth ? stackCursor : runCursor,
        rotated: member.rotated || member.item.directed === 'turned',
        sheetIndex,
        material: member.item.material,
        color: member.item.color,
        originalIndex: member.item.originalIndex,
        edges: member.item.edges,
        // Rotation is blocked at expandPieces for any grain-constrained
        // piece, so a placed unit's grain axis always equals its source axis.
        grain: member.item.grain,
      });
      placedItems.add(member.item);
      usedArea += member.length * band.size;

      const runLeft = runEnd - (runCursor + member.length) - kerf;
      if (runLeft > 1e-9) {
        // Crosscut releasing this piece from the rest of its band.
        cuts.push({ id: `sheet${sheetIndex}_cut_${cuts.length}`, sheetIndex, axis: alongWidth ? 'vertical' : 'horizontal', lengthCm: band.size });
      }
      runCursor += member.length + kerf;
    }

    const bandLeftover = runEnd - runCursor;
    if (bandLeftover > 1e-9) {
      freeRects.push(alongWidth
        ? { x: runCursor, y: stackCursor, width: bandLeftover, height: band.size }
        : { x: stackCursor, y: runCursor, width: band.size, height: bandLeftover });
    }

    const stackLeft = stackEnd - (stackCursor + band.size) - kerf;
    if (stackLeft > 1e-9) {
      // The long rip separating this band from the rest of the panel.
      cuts.push({ id: `sheet${sheetIndex}_cut_${cuts.length}`, sheetIndex, axis: alongWidth ? 'horizontal' : 'vertical', lengthCm: run });
    }
    stackCursor += band.size + kerf;
  }

  const tail = stackEnd - stackCursor;
  if (tail > 1e-9) {
    freeRects.push(alongWidth
      ? { x: margin, y: stackCursor, width: run, height: tail }
      : { x: stackCursor, y: margin, width: tail, height: run });
  }

  return {
    pieces,
    remaining: items.filter((item) => !placedItems.has(item)),
    usedArea,
    freeRects: sortFreeRects(pruneFreeRects(freeRects), axis),
    cuts,
  };
}

function packSheetWithStrategy(
  items: ExpandedPiece[],
  sheet: Sheet,
  strategy: PackingStrategy,
  sheetIndex: number,
  nextPieceNumber: number
): SheetPackingCandidate {
  if (strategy.mode === 'band') {
    return packSheetWithSharedWidthBands(items, sheet, sheetIndex, nextPieceNumber);
  }
  if (strategy.mode === 'filled_band') {
    return packSheetWithFilledBands(items, sheet, strategy.axis, sheetIndex, nextPieceNumber);
  }
  return packSheetWithFreeRects(items, sheet, strategy, sheetIndex, nextPieceNumber);
}

// ─── Keeping the rest of a panel whole ─────────────────────────────
//
// A job rarely fills its last panel. What is left of it is worth far more as
// one piece running the panel's full length than as the same area in scattered
// rectangles: the workshop can put it back on the rack and cut long parts from
// it later (customer report, 2026-11-13: a competing plan used a 91 cm strip of
// the fourth panel and left the rest whole, ours spread four pieces across it).
//
// A strip limit keeps every piece of one panel within `extent` cm of its
// origin edge along one axis; the rest of the panel, one saw pass further, is
// left untouched.
interface StripLimit {
  /** Position of the limited panel in the plan. */
  sheetIndex: number;
  /** 'width': pieces stay within `extent` of the left edge; 'height': of the top edge. */
  axis: 'width' | 'height';
  /** Usable extent of the strip in cm, margins excluded. */
  extent: number;
  /** How many panels the plan may use in all. */
  sheetCount: number;
}

function packSheetWithinStrip(
  items: ExpandedPiece[],
  sheet: Sheet,
  strip: StripLimit,
  strategy: PackingStrategy,
  sheetIndex: number,
  nextPieceNumber: number
): SheetPackingCandidate {
  const margin = Math.max(0, sheet.margin || 0);
  const kerf = Math.max(0, sheet.kerf || 0);
  const usableWidth = Math.max(0, sheet.width - (margin * 2));
  const usableHeight = Math.max(0, sheet.height - (margin * 2));
  const narrowed: Sheet = strip.axis === 'width'
    ? { ...sheet, width: Math.min(sheet.width, strip.extent + (margin * 2)) }
    : { ...sheet, height: Math.min(sheet.height, strip.extent + (margin * 2)) };
  const candidate = packSheetWithStrategy(items, narrowed, strategy, sheetIndex, nextPieceNumber);
  if (candidate.pieces.length === 0) return candidate;

  const rest: FreeRect = strip.axis === 'width'
    ? { x: margin + strip.extent + kerf, y: margin, width: usableWidth - strip.extent - kerf, height: usableHeight }
    : { x: margin, y: margin + strip.extent + kerf, width: usableWidth, height: usableHeight - strip.extent - kerf };
  if (rest.width <= 1e-9 || rest.height <= 1e-9) return candidate;

  // The pass that frees the strip from the rest of the panel comes first at
  // the saw, so it is first in the list; it runs the panel's full usable span.
  const separation: SplitCut = strip.axis === 'width'
    ? { axis: 'vertical', lengthCm: usableHeight }
    : { axis: 'horizontal', lengthCm: usableWidth };
  const cuts = [separation, ...candidate.cuts].map((cut, position) => ({
    id: `sheet${sheetIndex}_cut_${position}`, sheetIndex, axis: cut.axis, lengthCm: cut.lengthCm,
  }));

  return { ...candidate, freeRects: [...candidate.freeRects, rest], cuts };
}

// Round to a fixed cm precision so IDs/areas are stable across floating-point noise.
function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function buildOffcutId(sheetIndex: number, x: number, y: number, width: number, height: number): string {
  return `sheet${sheetIndex}_offcut_${roundTo(x, 2)}x${roundTo(y, 2)}_${roundTo(width, 2)}x${roundTo(height, 2)}`;
}

export function buildOffcutsForSheet(freeRects: FreeRect[], sheet: Sheet, sheetIndex: number, options: OptimizationOptions): Offcut[] {
  const margin = Math.max(0, sheet.margin || 0);
  const minX = margin;
  const minY = margin;
  const maxX = sheet.width - margin;
  const maxY = sheet.height - margin;
  const minWidth = options.minReusableOffcutWidth ?? OPTIONS_DEFAULTS.minReusableOffcutWidth ?? 0;
  const minHeight = options.minReusableOffcutHeight ?? OPTIONS_DEFAULTS.minReusableOffcutHeight ?? 0;

  // Keep only geometrically valid, in-bounds terminal free rectangles, then drop any
  // that are fully contained within another (defensive: packSheetWithStrategy already
  // prunes contained rectangles after every placement, but this guards the final set too).
  const valid = freeRects.filter((rect) => (
    rect.width > 1e-9 && rect.height > 1e-9 &&
    rect.x >= minX - 1e-9 && rect.y >= minY - 1e-9 &&
    rect.x + rect.width <= maxX + 1e-9 && rect.y + rect.height <= maxY + 1e-9
  ));
  const deduped = pruneFreeRects(valid);
  const ordered = [...deduped].sort((a, b) => a.y - b.y || a.x - b.x || a.width - b.width || a.height - b.height);

  return ordered.map((rect) => {
    const areaM2 = roundTo((rect.width * rect.height) / 10000, 4);
    return {
      id: buildOffcutId(sheetIndex, rect.x, rect.y, rect.width, rect.height),
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      sheetIndex,
      areaM2,
      isReusable: rect.width >= minWidth && rect.height >= minHeight,
    };
  });
}

export function buildSheetResult(sheet: Sheet, sheetIndex: number, defaultMaterial: MaterialType, pieces: PlacedPiece[], usedArea: number, freeRects: FreeRect[], options: OptimizationOptions, cuts: CutInstruction[]): SheetResult {
  const sheetArea = sheet.width * sheet.height;
  return {
    index: sheetIndex,
    material: (sheet.material || defaultMaterial) as MaterialType,
    width: sheet.width,
    height: sheet.height,
    ...(sheet.label ? { label: sheet.label } : {}),
    ...(sheet.color ? { color: sheet.color } : {}),
    ...(isPrice(sheet.pricePerSheet) ? { pricePerSheet: sheet.pricePerSheet } : {}),
    ...(sheet.half ? { half: sheet.half } : {}),
    pieces,
    offcuts: buildOffcutsForSheet(freeRects, sheet, sheetIndex, options),
    cuts,
    usedArea,
    wasteRate: sheetArea > 0 ? Math.round((1 - usedArea / sheetArea) * 1000) / 10 : 0,
  };
}

/** A sheet of a limited stock plan says which stock entry it came from (see `reorderByStock`). */
function withStockEntry(result: SheetResult, panel: FiniteStockPanel): SheetResult {
  return {
    ...result,
    stockIndex: panel.stockIndex,
    ...(panel.sheet.stockRow ? { stockRow: true } : {}),
    ...(panel.sheet.hasHandleProfile ? { handleProfiles: profilesOf(panel.sheet) } : {}),
  };
}

/** Where one plan search stood before packing the panel at a given position. */
interface PlanSearchCheckpoint { frontier: PartialPlanCandidate[]; completed: PartialPlanCandidate[]; }

interface PlanSearchControls {
  /** Keeps one panel's pieces within a strip (see `StripLimit`). */
  strip?: StripLimit;
  /**
   * Indexed by panel position. A search without a strip fills it in; a strip
   * search of the same strategy reads it to skip the panels before its strip.
   */
  checkpoints?: PlanSearchCheckpoint[];
  /** Counts the packing work done, one unit per piece offered to a panel. */
  meter?: { work: number };
  /** The strategies tried on every panel; `PACKING_STRATEGIES` unless given. */
  strategies?: PackingStrategy[];
  /**
   * Limited stock (see `runLimitedStockSearch`): the panels that may be opened,
   * in this order, one copy each. Without it the stock repeats its last panel.
   */
  finiteStock?: FiniteStockPanel[];
}

/** One copy of a stock entry in a limited stock sequence, with the entry's position in the `sheets` given. */
interface FiniteStockPanel { sheet: Sheet; stockIndex: number }

/**
 * The position in a limited stock sequence of the first panel after
 * `position` that is another stock entry. A panel that took no piece is
 * skipped with its copies after it, which would take none either (the packers
 * are deterministic).
 */
function afterCopiesOf(finiteStock: FiniteStockPanel[], position: number): number {
  let next = position + 1;
  while (next < finiteStock.length && finiteStock[next].stockIndex === finiteStock[position].stockIndex) next += 1;
  return next;
}

function simulatePlanForStrategy(
  items: ExpandedPiece[],
  sheets: Sheet[],
  strategy: PackingStrategy,
  mergedOptions: OptimizationOptions,
  defaultMaterial: MaterialType,
  search: PlanSearchControls = {}
): PlanCandidate {
  const { strip, checkpoints, meter, strategies = PACKING_STRATEGIES, finiteStock } = search;
  const stockSequence = getStockSequence(sheets);
  // With limited stock, the plans compared also weigh what their panels cost.
  const pickBetter = (current: PlanCandidate | null, next: PlanCandidate): PlanCandidate => finiteStock
    ? chooseBetterLimitedPlan(current, next, mergedOptions)
    : chooseBetterPlan(current, next, mergedOptions.optimizationPriority);
  const candidateStrategies = [
    strategy,
    ...strategies.filter((candidate) => candidate.id !== strategy.id),
  ];
  // A strip search already knows how many panels the job takes: a plan that
  // needs one more is of no use to it, so it stops there instead of opening
  // panel after panel.
  const maxSheets = strip ? strip.sheetCount : Number.POSITIVE_INFINITY;
  const maxSheetArea = sheets.reduce((max, sheet) => Math.max(max, sheet.width * sheet.height), 0);
  const beamWidth = 6;
  // Every panel before the strip is packed exactly as in the search that left
  // the checkpoints, so a strip search picks up from the one at its panel.
  const resumeFrom = strip && checkpoints ? checkpoints[strip.sheetIndex] : undefined;
  let frontier: PartialPlanCandidate[] = resumeFrom ? resumeFrom.frontier : [{
    sheets: [],
    placedPieces: [],
    unplacedPieces: items,
    totalAreaUsed: 0,
    totalAreaAvailable: 0,
    remaining: items,
    nextPieceNumber: 1,
  }];
  const completed: PartialPlanCandidate[] = resumeFrom ? [...resumeFrom.completed] : [];

  const rankPartialPlan = (plan: PartialPlanCandidate): [number, number, number, number] => {
    const remainingArea = plan.remaining.reduce((sum, piece) => sum + (piece.width * piece.height), 0);
    const lowerBoundSheets = maxSheetArea > 0 ? Math.ceil((remainingArea - 1e-9) / maxSheetArea) : Number.MAX_SAFE_INTEGER;
    return [
      plan.sheets.length + lowerBoundSheets,
      plan.remaining.length,
      -(plan.placedPieces.length),
      plan.totalAreaAvailable - plan.totalAreaUsed,
    ];
  };

  while (frontier.length > 0) {
    const nextFrontier: PartialPlanCandidate[] = [];
    if (checkpoints && !strip) checkpoints[frontier[0].sheets.length] = { frontier, completed: [...completed] };

    for (const plan of frontier) {
      if (plan.remaining.length === 0 || (mergedOptions.singleSheetOnly && plan.sheets.length >= 1) || plan.sheets.length >= maxSheets) {
        completed.push(plan);
        continue;
      }

      const sheetIndex = plan.sheets.length;
      const stockCursor = plan.stockCursor ?? 0;
      // Limited stock: the plan ends with the stock sequence.
      if (finiteStock && stockCursor >= finiteStock.length) {
        completed.push(plan);
        continue;
      }
      const stockPanel = finiteStock ? finiteStock[stockCursor] : null;
      const sheet = stockPanel ? stockPanel.sheet : getSheetForIndex(stockSequence, sheets, sheetIndex);
      let producedCandidate = false;

      for (const candidateStrategy of candidateStrategies) {
        if (meter) meter.work += plan.remaining.length;
        const candidate = strip && strip.sheetIndex === sheetIndex
          ? packSheetWithinStrip(plan.remaining, sheet, strip, candidateStrategy, sheetIndex, plan.nextPieceNumber)
          : packSheetWithStrategy(plan.remaining, sheet, candidateStrategy, sheetIndex, plan.nextPieceNumber);
        if (candidate.pieces.length === 0) continue;

        producedCandidate = true;
        const built = buildSheetResult(sheet, sheetIndex, defaultMaterial, candidate.pieces, candidate.usedArea, candidate.freeRects, mergedOptions, candidate.cuts);
        nextFrontier.push({
          sheets: [...plan.sheets, stockPanel ? withStockEntry(built, stockPanel) : built],
          placedPieces: [...plan.placedPieces, ...candidate.pieces],
          unplacedPieces: candidate.remaining,
          totalAreaUsed: plan.totalAreaUsed + candidate.usedArea,
          totalAreaAvailable: plan.totalAreaAvailable + (sheet.width * sheet.height),
          remaining: candidate.remaining,
          nextPieceNumber: plan.nextPieceNumber + candidate.pieces.length,
          ...(finiteStock ? { stockCursor: stockCursor + 1 } : {}),
        });
      }

      if (!producedCandidate && finiteStock) {
        // A panel that takes no piece is skipped, not the end of the plan.
        const next = afterCopiesOf(finiteStock, stockCursor);
        if (next < finiteStock.length) nextFrontier.push({ ...plan, stockCursor: next });
        else completed.push(plan);
      } else if (!producedCandidate) {
        completed.push(plan);
      }
    }

    if (nextFrontier.length === 0) break;

    const deduped = new Map<string, PartialPlanCandidate>();
    for (const plan of nextFrontier) {
      const key = `${plan.sheets.length}|${plan.remaining.map((piece) => piece.id).join(',')}${finiteStock ? `|${plan.stockCursor}` : ''}`;
      const current = deduped.get(key);
      if (!current) {
        deduped.set(key, plan);
        continue;
      }

      const better = pickBetter(current, plan);
      deduped.set(key, better === current ? current : plan);
    }

    frontier = Array.from(deduped.values())
      .sort((a, b) => compareTuples(rankPartialPlan(a), rankPartialPlan(b)))
      .slice(0, beamWidth);

    if (mergedOptions.singleSheetOnly) {
      completed.push(...frontier);
      break;
    }
  }

  let best: PlanCandidate | null = null;
  for (const plan of [...completed, ...frontier]) {
    best = pickBetter(best, {
      sheets: plan.sheets,
      placedPieces: plan.placedPieces,
      unplacedPieces: plan.remaining,
      totalAreaUsed: plan.totalAreaUsed,
      totalAreaAvailable: plan.totalAreaAvailable,
    });
  }

  if (best) {
    // Pieces still unplaced after the stock ran out get a structural reason:
    // an item that cannot fit a single sheet in EITHER orientation is oversize
    // (the artisan must resize stock or the piece); anything else simply ran
    // out of stock. This drives the workshop's oversize alert.
    const maxUsable = sheets.reduce((max, sheet) => {
      const margin = Math.max(0, sheet.margin || 0);
      return Math.max(max, Math.max(sheet.width - margin * 2, sheet.height - margin * 2));
    }, 0);
    for (const item of best.unplacedPieces) {
      const fitsEitherWay = Math.min(item.width, item.height) <= maxUsable;
      if (!fitsEitherWay) {
        item.unplacedReasonCode = 'oversize';
        item.unplacedReason = UNPLACED_REASON_TEXT.oversize;
      }
    }
  }

  return best || {
    sheets: [],
    placedPieces: [],
    unplacedPieces: items,
    totalAreaUsed: 0,
    totalAreaAvailable: 0,
  };
}

// Deterministic scoring tuples per `optimizationPriority`. Lower is better in
// every position (compared left-to-right via `compareTuples`); feasibility
// (fewest unplaced pieces) always gates every policy first, since no
// optimization goal should be allowed to sacrifice placement.
//
// Waste is expressed as a 0..1 fraction of available sheet area so it can
// never outweigh a whole extra sheet when summed with a sheet count.
//
// Sawing effort is appended LAST wherever the policy already had a tiebreak, so
// it can never outrank sheet count or waste — it only decides between layouts
// that the material-level criteria leave indistinguishable. Two plans that
// place the same pieces on the same sheets with the same waste cost the shop
// the same material but not the same labor, and before this term the winner was
// simply whichever strategy the table happened to list first.
//
// Effort is modeled as the real cut length plus a fixed handling allowance per
// saw pass, because a pass is never free: the operator re-squares and re-feeds
// a full panel against the fence for each one. The allowance is expressed in
// the same unit as the cut itself (cm of travel) so the two terms are
// commensurable; 50 cm is a deliberately conservative stand-in for handling a
// panel, well under the ~2 m of travel a full rip costs. Both packers record
// cuts by the same rule (see `splitFreeRect` and
// `packSheetWithSharedWidthBands`), so the figure is comparable across
// strategies. Measured from the real `CutInstruction`s, never estimated.
const SAW_PASS_HANDLING_EQUIVALENT_CM = 50;

function planCutEffortCm(plan: PlanCandidate): number {
  return plan.sheets.reduce((sum, sheet) => {
    const cuts = sheet.cuts || [];
    const length = cuts.reduce((sheetSum, cut) => sheetSum + cut.lengthCm, 0);
    return sum + length + (cuts.length * SAW_PASS_HANDLING_EQUIVALENT_CM);
  }, 0);
}

function planScoreTuple(plan: PlanCandidate, priority: OptimizationPriority): number[] {
  const waste = plan.totalAreaAvailable > 0
    ? (plan.totalAreaAvailable - plan.totalAreaUsed) / plan.totalAreaAvailable
    : 0;

  switch (priority) {
    case 'min_sheets':
      // Sheet count is the sole objective beyond feasibility: this policy
      // deliberately does not compare waste, so a tie in sheet count is left
      // to the caller's stable placed-count/first-seen fallback rather than
      // being resolved by which candidate happens to waste less material.
      return [plan.unplacedPieces.length, plan.sheets.length];
    case 'min_waste':
      // Sheet count still gates first: using more sheets than necessary is
      // never "less wasteful" for the same piece set. Among equal feasible
      // sheet counts, the lower waste percentage wins.
      return [plan.unplacedPieces.length, plan.sheets.length, waste, -plan.totalAreaUsed, planCutEffortCm(plan)];
    case 'balanced':
      // Deterministic composite: sheets stay dominant (waste is always < 1)
      // while still tie-breaking on waste when sheet counts are equal.
      return [plan.unplacedPieces.length, plan.sheets.length + waste, planCutEffortCm(plan)];
    case 'linear_guillotine':
    default:
      // Every layout produced by this packer is guillotine/through-cut valid
      // by construction (see splitFreeRect), so no additional geometric
      // preference is needed for validity. This matches the historical
      // fewest-sheets/lowest-waste ordering that the locked benchmark
      // fixtures were verified against — cut length only breaks ties that
      // ordering leaves open, which is where the shared-width band layout
      // earns its place.
      return [plan.unplacedPieces.length, plan.sheets.length, waste, -plan.totalAreaUsed, planCutEffortCm(plan)];
  }
}

function chooseBetterPlan(current: PlanCandidate | null, next: PlanCandidate, priority: OptimizationPriority): PlanCandidate {
  if (!current) return next;
  const comparison = compareTuples(planScoreTuple(next, priority), planScoreTuple(current, priority));
  if (comparison !== 0) return comparison < 0 ? next : current;
  return next.placedPieces.length > current.placedPieces.length ? next : current;
}

/** What the stock panels of a plan cost, each priced per panel (a price per m² on its own area), to the cent. */
function planStockCost(plan: PlanCandidate, options: OptimizationOptions): number {
  return roundCurrency(plan.sheets.reduce((sum, sheet) => {
    const pricing = sheetPricing(sheet, options.stockPricingOverrides, options.currency);
    return sum + (pricing.mode === 'per_m2' ? pricing.value * ((sheet.width * sheet.height) / 10000) : pricing.value);
  }, 0));
}

// Limited stock (spec 2026-12-08, « Quel panneau ouvrir »): the fewest pieces
// unplaced, then the cheapest stock used (small rows, cheaper, go first when
// they are enough), then the usual `optimizationPriority` order.
function limitedStockScoreTuple(plan: PlanCandidate, options: OptimizationOptions): number[] {
  return [plan.unplacedPieces.length, planStockCost(plan, options), ...planScoreTuple(plan, options.optimizationPriority)];
}

function chooseBetterLimitedPlan(current: PlanCandidate | null, next: PlanCandidate, options: OptimizationOptions): PlanCandidate {
  if (!current) return next;
  const comparison = compareTuples(limitedStockScoreTuple(next, options), limitedStockScoreTuple(current, options));
  if (comparison !== 0) return comparison < 0 ? next : current;
  return next.placedPieces.length > current.placedPieces.length ? next : current;
}

export function buildMaterialStats(sheets: SheetResult[]): MaterialStats[] {
  const byMaterial = new Map<MaterialType, { sheetsUsed: number; totalPieces: number; usedArea: number; totalArea: number }>();

  for (const sheet of sheets) {
    const current = byMaterial.get(sheet.material) || { sheetsUsed: 0, totalPieces: 0, usedArea: 0, totalArea: 0 };
    current.sheetsUsed += 1;
    current.totalPieces += sheet.pieces.length;
    current.usedArea += sheet.usedArea;
    current.totalArea += sheet.width * sheet.height;
    byMaterial.set(sheet.material, current);
  }

  return Array.from(byMaterial.entries()).map(([material, stats]) => ({
    material,
    sheetsUsed: stats.sheetsUsed,
    totalPieces: stats.totalPieces,
    usedArea: stats.usedArea,
    wasteRate: stats.totalArea > 0 ? Math.round((1 - stats.usedArea / stats.totalArea) * 1000) / 10 : 0,
  }));
}

// Defensive trim/lowercase comparison key. `Piece.material` is typed as a
// closed `MaterialType` union, but this keeps material matching robust
// against incidental whitespace/case coming from imports rather than relying
// on values always being exactly canonical.
export function normalizeMaterialKey(material: string | null | undefined): string {
  return String(material || '').trim().toLowerCase();
}

// Customer-safe list of optional constraints that actually changed optimizer
// behavior for this run. Intentionally omits kerf/margin (always present) and
// any internal strategy/search terminology.
//
// `single_sheet_only` is only reported when the merged result actually stayed
// within one sheet (`sheetsUsed <= 1`). This is a safety net: the option is
// meant to be a hard global cap enforced by the optimizer (single-sheet mode,
// and the single-winning-material-group rule under `considerMaterial`), so
// this guards against ever claiming the constraint held if some future
// regression let sheetsUsed grow past 1 while the option was still on.
function buildActiveConstraints(options: OptimizationOptions, sheetsUsed: number): string[] {
  const constraints: string[] = [];
  if (options.singleSheetOnly && sheetsUsed <= 1) constraints.push('single_sheet_only');
  if (options.considerMaterial) constraints.push('material_separation');
  if (options.grainDirection) constraints.push('grain_locked');
  return constraints;
}

interface StrategySearchOutcome { plan: PlanCandidate; candidatesEvaluated: number; }

/** True when `plan` places every piece on as few panels as the pieces' area allows: no other plan can save a panel on it. */
function usesFewestPanelsPossible(plan: PlanCandidate, items: ExpandedPiece[], sheets: Sheet[]): boolean {
  if (plan.unplacedPieces.length > 0) return false;
  const pieceArea = items.reduce((sum, item) => sum + (item.width * item.height), 0);
  const largestUsableArea = sheets.reduce((max, sheet) => {
    const usable = usableSpan(sheet);
    return Math.max(max, usable.width * usable.height);
  }, 0);
  if (largestUsableArea <= 0) return true;
  return plan.sheets.length <= Math.ceil((pieceArea - 1e-9) / largestUsableArea);
}

// Runs every packing strategy against one homogeneous set of items/stock and
// keeps the best plan per the active `optimizationPriority` scoring policy,
// then gives that plan a second pass to keep its largest offcut whole (see
// `keepLargestRemnantWhole`).
//
// The filled bands get a search of their own (see `FILLED_BAND_STRATEGIES`),
// and its plan replaces the first one only when it places more pieces or
// takes fewer panels. A job they do not improve that way keeps exactly the
// plan it had before they existed.
function runStrategySearch(
  items: ExpandedPiece[],
  candidateSheets: Sheet[],
  mergedOptions: OptimizationOptions,
  defaultMaterial: MaterialType
): StrategySearchOutcome {
  let bestPlan: PlanCandidate | null = null;
  // Left by the first strategy's search for the second pass, which runs that
  // same strategy again with a strip on one panel.
  let checkpoints: PlanSearchCheckpoint[] = [];
  let strategies = PACKING_STRATEGIES;
  let leadStrategy = PACKING_STRATEGIES[0];
  let candidatesEvaluated = PACKING_STRATEGIES.length;

  for (const strategy of PACKING_STRATEGIES) {
    const candidate = simulatePlanForStrategy(items, candidateSheets, strategy, mergedOptions, defaultMaterial, strategy === leadStrategy ? { checkpoints } : {});
    bestPlan = chooseBetterPlan(bestPlan, candidate, mergedOptions.optimizationPriority);
  }

  if (!bestPlan || !usesFewestPanelsPossible(bestPlan, items, candidateSheets)) {
    const withFilledBands = [...PACKING_STRATEGIES, ...FILLED_BAND_STRATEGIES];
    const filledLead = FILLED_BAND_STRATEGIES[0];
    const filledCheckpoints: PlanSearchCheckpoint[] = [];
    let filledPlan: PlanCandidate | null = null;

    for (const strategy of FILLED_BAND_STRATEGIES) {
      const candidate = simulatePlanForStrategy(items, candidateSheets, strategy, mergedOptions, defaultMaterial, {
        strategies: withFilledBands,
        ...(strategy === filledLead ? { checkpoints: filledCheckpoints } : {}),
      });
      filledPlan = chooseBetterPlan(filledPlan, candidate, mergedOptions.optimizationPriority);
    }
    candidatesEvaluated += FILLED_BAND_STRATEGIES.length;

    const placesMoreOnFewerPanels = filledPlan && (!bestPlan || compareTuples(
      [filledPlan.unplacedPieces.length, filledPlan.sheets.length],
      [bestPlan.unplacedPieces.length, bestPlan.sheets.length]
    ) < 0);
    if (filledPlan && placesMoreOnFewerPanels) {
      bestPlan = filledPlan;
      checkpoints = filledCheckpoints;
      strategies = withFilledBands;
      leadStrategy = filledLead;
    }
  }

  if (!bestPlan) {
    return {
      plan: { sheets: [], placedPieces: [], unplacedPieces: items, totalAreaUsed: 0, totalAreaAvailable: 0 },
      candidatesEvaluated,
    };
  }

  if (!remnantPassEnabled) return { plan: bestPlan, candidatesEvaluated };
  const second = keepLargestRemnantWhole(items, candidateSheets, bestPlan, checkpoints, mergedOptions, defaultMaterial, leadStrategy, strategies);
  return { plan: second.plan, candidatesEvaluated: candidatesEvaluated + second.candidatesEvaluated };
}

// ─── Second pass: the largest offcut, in one piece ────────────────
//
// Every plan that places the same pieces on the same number of panels wastes
// the same area, so the first search has nothing to tell them apart but
// sawing effort. The workshop does: what is left of the last panel goes back
// on the rack, and one large offcut can be cut again where the same area in
// scattered rectangles cannot (customer report, 2026-11-13).
//
// This pass takes the finished plan and asks for the same pieces on the same
// number of panels, with one panel's pieces held in a strip (`StripLimit`).
// It narrows that strip as far as the job still fits, on each panel position
// in turn and along both axes (which pieces end up sharing the strip decides
// how narrow it can get), and keeps the plan whose largest reusable offcut is
// worth most, provided it is worth clearly more than the first plan's. A plan is only ever replaced by one that places as many pieces,
// on no more panels, with as much area used: sheet count and waste cannot get
// worse here.

// Tests compare a plan with the one the first search alone gives; nothing in
// the app turns the pass off.
let remnantPassEnabled = true;
function withoutRemnantPass<T>(run: () => T): T {
  remnantPassEnabled = false;
  try {
    return run();
  } finally {
    remnantPassEnabled = true;
  }
}

// An offcut that still runs the panel's full length can take any part the
// panel itself could, long ones included; a wider but shorter one cannot. So
// at equal area the full-length offcut is the better one to keep, and it is
// counted as worth a quarter more than its area. The figure is a judgment,
// not a measurement: it makes a full-length offcut win unless the other is
// clearly larger.
const FULL_LENGTH_REMNANT_WORTH = 1.25;

// The first plan is the one chosen for the least sawing, with pieces of one
// width on the same saw line. It is only given up for an offcut worth at least
// a quarter more than the one it already leaves: a plan that already keeps a
// good offcut is not rearranged for a few centimetres. Like the weight above,
// the figure is a judgment.
const REMNANT_GAIN_WORTH_A_NEW_PLAN = 1.25;

// How finely the strip is narrowed, in cm.
const STRIP_SEARCH_PRECISION_CM = 1;

// Ceiling on the second pass's packing work, in the unit of
// `PlanSearchControls.meter` (one per piece offered to a panel). It is a count,
// not a duration, so the same job always gets the same plan. A job of some
// seventy pieces on four panels tries every position well within it; a job of
// hundreds of pieces reaches it after its last few panels, which are the
// cheap ones to retry and the ones a job leaves partly empty.
const REMNANT_SEARCH_WORK_BUDGET = 400_000;

function usableSpan(sheet: Sheet): { margin: number; kerf: number; width: number; height: number } {
  const margin = Math.max(0, sheet.margin || 0);
  return {
    margin,
    kerf: Math.max(0, sheet.kerf || 0),
    width: Math.max(0, sheet.width - (margin * 2)),
    height: Math.max(0, sheet.height - (margin * 2)),
  };
}

/** What the largest reusable offcut of a plan is worth: its area in cm², weighted up when it runs a panel's full length. */
function largestRemnantWorth(plan: PlanCandidate, stockSequence: Sheet[], sheets: Sheet[]): number {
  let worth = 0;
  for (const sheet of plan.sheets) {
    const usable = usableSpan(getSheetForIndex(stockSequence, sheets, sheet.index));
    const fullLength = Math.max(usable.width, usable.height);
    for (const offcut of sheet.offcuts) {
      if (!offcut.isReusable) continue;
      const lengthwise = Math.max(
        usable.height >= usable.width ? offcut.height : 0,
        usable.width >= usable.height ? offcut.width : 0
      );
      const runsFullLength = lengthwise >= fullLength - 1e-6;
      worth = Math.max(worth, offcut.width * offcut.height * (runsFullLength ? FULL_LENGTH_REMNANT_WORTH : 1));
    }
  }
  return worth;
}

/**
 * The plan with its sheets in the order given: sheet indexes, piece numbers
 * (restarting at 1), offcut and cut ids given again in that order. Unlike
 * `renumberPlan`, which adds offsets to a plan merged into a larger one.
 */
function renumberInOrder(plan: PlanCandidate, ordered: SheetResult[]): PlanCandidate {
  let pieceNumber = 0;
  const sheets = ordered.map((sheet, index) => ({
    ...sheet,
    index,
    pieces: sheet.pieces.map((piece) => {
      pieceNumber += 1;
      return { ...piece, sheetIndex: index, pieceNumber };
    }),
    offcuts: sheet.offcuts.map((offcut) => ({
      ...offcut,
      sheetIndex: index,
      id: buildOffcutId(index, offcut.x, offcut.y, offcut.width, offcut.height),
    })),
    cuts: sheet.cuts.map((cut, position) => ({ ...cut, sheetIndex: index, id: `sheet${index}_cut_${position}` })),
  }));
  return { ...plan, sheets, placedPieces: sheets.flatMap((sheet) => sheet.pieces) };
}

// The panel left part-used reads best at the end of the plan: full panels
// first, then the one that goes back on the rack. Pieces, offcuts and cuts are
// renumbered to follow the new order.
function moveSheetLast(plan: PlanCandidate, from: number): PlanCandidate {
  return renumberInOrder(plan, [...plan.sheets.slice(0, from), ...plan.sheets.slice(from + 1), plan.sheets[from]]);
}

function keepLargestRemnantWhole(
  items: ExpandedPiece[],
  sheets: Sheet[],
  basePlan: PlanCandidate,
  checkpoints: PlanSearchCheckpoint[],
  mergedOptions: OptimizationOptions,
  defaultMaterial: MaterialType,
  // The strategy whose search left `checkpoints`, and the table it ran with.
  strategy: PackingStrategy | undefined,
  strategies: PackingStrategy[]
): StrategySearchOutcome {
  const sheetCount = basePlan.sheets.length;
  if (sheetCount === 0 || !strategy) return { plan: basePlan, candidatesEvaluated: 0 };

  const stockSequence = getStockSequence(sheets);
  const meter = { work: 0 };
  let best = basePlan;
  let bestStripIndex = -1;
  // What a plan's largest offcut must be worth to replace the best so far.
  let worthToBeat = largestRemnantWorth(basePlan, stockSequence, sheets) * REMNANT_GAIN_WORTH_A_NEW_PLAN;
  let probes = 0;

  const probe = (strip: StripLimit): PlanCandidate | null => {
    probes += 1;
    const candidate = simulatePlanForStrategy(items, sheets, strategy, mergedOptions, defaultMaterial, { strip, checkpoints, meter, strategies });
    const keepsThePlan = candidate.unplacedPieces.length <= basePlan.unplacedPieces.length
      && candidate.sheets.length <= sheetCount
      && candidate.totalAreaUsed >= basePlan.totalAreaUsed - 1e-6;
    return keepsThePlan ? candidate : null;
  };

  // How far the pieces of the limited panel actually reach along the strip axis.
  const reachOf = (plan: PlanCandidate, strip: StripLimit, margin: number): number => {
    const sheet = plan.sheets[strip.sheetIndex];
    if (!sheet) return 0;
    return sheet.pieces.reduce((reach, piece) => Math.max(
      reach,
      strip.axis === 'width' ? piece.x + piece.width - margin : piece.y + piece.height - margin
    ), 0);
  };

  const finish = (): StrategySearchOutcome => {
    // Moving a panel is only safe among panels cut from the same stock entry:
    // a panel's position decides which stock panel (size, price) it stands for.
    const stockAt = (index: number) => getSheetForIndex(stockSequence, sheets, index);
    const movable = bestStripIndex >= 0 && bestStripIndex < best.sheets.length - 1
      && best.sheets.every((sheet) => sheet.index <= bestStripIndex || stockAt(sheet.index) === stockAt(bestStripIndex));
    return { plan: movable ? moveSheetLast(best, bestStripIndex) : best, candidatesEvaluated: probes };
  };

  // Last panel first: it is the one a job leaves partly empty, and the
  // cheapest to retry since every panel before it is already packed.
  for (let sheetIndex = sheetCount - 1; sheetIndex >= 0; sheetIndex -= 1) {
    const usable = usableSpan(getSheetForIndex(stockSequence, sheets, sheetIndex));
    // The axis whose strip leaves a full-length offcut goes first.
    const axes: StripLimit['axis'][] = usable.height >= usable.width ? ['width', 'height'] : ['height', 'width'];

    for (const axis of axes) {
      const along = axis === 'width' ? usable.width : usable.height;
      const across = axis === 'width' ? usable.height : usable.width;
      if (along <= 0 || across <= 0) continue;
      const restWorthPerCm = across * (across >= along ? FULL_LENGTH_REMNANT_WORTH : 1);

      // `low` is the widest strip known not to work, `high` the narrowest
      // known to work. Before any probe `high` is the widest strip whose
      // offcut would still be worth enough, and it is tried first: if the
      // job does not fit there, this panel and axis have nothing to offer.
      let low = 0;
      let high = along - usable.kerf - (worthToBeat / restWorthPerCm) - 1e-6;
      let forced: number | null = high;
      let fits = false;

      while (forced !== null || high - low > STRIP_SEARCH_PRECISION_CM) {
        if (meter.work >= REMNANT_SEARCH_WORK_BUDGET) return finish();
        const extent: number = forced ?? (low + high) / 2;
        forced = null;
        if (extent <= low) break;
        const strip: StripLimit = { sheetIndex, axis, extent, sheetCount };
        const plan = probe(strip);
        if (!plan) {
          if (!fits) break;
          low = extent;
          continue;
        }
        fits = true;
        high = extent;
        const worth = largestRemnantWorth(plan, stockSequence, sheets);
        if (worth > worthToBeat) {
          best = plan;
          bestStripIndex = sheetIndex;
          worthToBeat = worth;
        }
        // The pieces may stop short of the limit: the strip is tried at
        // exactly their reach next, so no sliver is left between them and
        // the cut that frees the offcut.
        const reach = reachOf(plan, strip, usable.margin);
        if (reach < extent - 1e-3 && reach > low + 1e-3) forced = reach;
      }
    }
  }

  return finish();
}

// Re-assigns sheet indexes, piece numbers, and offcut IDs so a plan produced
// in isolation (e.g. one material group) can be concatenated into a larger
// merged result without colliding with sheets/pieces/offcuts from other
// groups. IDs on the pieces themselves (`pieceId`) are already globally
// unique from `expandPieces` and are left untouched.
function renumberPlan(plan: PlanCandidate, sheetIndexOffset: number, pieceNumberOffset: number): PlanCandidate {
  const sheets = plan.sheets.map((sheet, position) => {
    const newSheetIndex = sheetIndexOffset + position;
    const pieces = sheet.pieces.map((piece) => ({
      ...piece,
      sheetIndex: newSheetIndex,
      pieceNumber: pieceNumberOffset + piece.pieceNumber,
    }));
    const offcuts = sheet.offcuts.map((offcut) => ({
      ...offcut,
      sheetIndex: newSheetIndex,
      id: buildOffcutId(newSheetIndex, offcut.x, offcut.y, offcut.width, offcut.height),
    }));
    const cuts = sheet.cuts.map((cut, position) => ({
      ...cut,
      sheetIndex: newSheetIndex,
      id: `sheet${newSheetIndex}_cut_${position}`,
    }));
    return { ...sheet, index: newSheetIndex, pieces, offcuts, cuts };
  });

  return {
    sheets,
    placedPieces: sheets.flatMap((sheet) => sheet.pieces),
    unplacedPieces: plan.unplacedPieces,
    totalAreaUsed: plan.totalAreaUsed,
    totalAreaAvailable: plan.totalAreaAvailable,
  };
}

// « Débitage avec demi-panneau » (spec 2026-12-07): the pieces of the plan's
// last sheet are laid again on half the panel. The other sheets do not move,
// and the whole search is not run again (time budget). The half always stays
// once it holds a piece; what does not fit it is listed unplaced, never lost.
function withHalfLastPanel(
  plan: PlanCandidate,
  items: ExpandedPiece[],
  fullSheet: Sheet,
  cut: HalfCut,
  options: OptimizationOptions,
  defaultMaterial: MaterialType,
): PlanCandidate {
  if (plan.sheets.length === 0) return plan;
  const sheetIndex = plan.sheets.length - 1;
  const lastSheet = plan.sheets[sheetIndex];
  // A J half keeps the whole panel's profile width, whatever its own width.
  const halfSheet: Sheet = fullSheet.hasHandleProfile
    ? { ...fullSheet, ...halfPanelSize(fullSheet, cut), half: cut, handleProfileWidth: handleProfileWidthOf(fullSheet) }
    : { ...fullSheet, ...halfPanelSize(fullSheet, cut), half: cut };

  // The last sheet's pieces, each found once among the expanded items: two
  // rows may share an id, their original index tells them apart.
  const taken = new Set<ExpandedPiece>();
  const toLay: ExpandedPiece[] = [];
  for (const placed of lastSheet.pieces) {
    const item = items.find((candidate) => !taken.has(candidate)
      && candidate.id === placed.pieceId && candidate.originalIndex === placed.originalIndex);
    if (!item) return plan; // never expected: keep the whole panel rather than lose a piece
    taken.add(item);
    toLay.push(item);
  }
  const firstNumber = lastSheet.pieces.length > 0
    ? Math.min(...lastSheet.pieces.map((piece) => piece.pieceNumber))
    : plan.placedPieces.length + 1;

  const laid = fullSheet.hasHandleProfile
    ? layHandleHalf(toLay, halfSheet, sheetIndex, firstNumber, options, defaultMaterial)
    : layPlainHalf(toLay, halfSheet, sheetIndex, firstNumber, options, defaultMaterial);
  if (!laid) return plan;

  const lastPieces = new Set(lastSheet.pieces);
  const keptPlaced = plan.placedPieces.filter((piece) => !lastPieces.has(piece));
  const leftOver = laid.remaining.map((item) => ({
    ...item,
    unplacedReasonCode: 'half_panel' as const,
    unplacedReason: UNPLACED_REASON_TEXT.half_panel,
  }));
  const unplacedPieces = [...plan.unplacedPieces, ...leftOver];
  const areaUsedBefore = plan.totalAreaUsed - lastSheet.usedArea;
  const areaAvailableBefore = plan.totalAreaAvailable - (lastSheet.width * lastSheet.height);

  if (!laid.sheet) {
    return {
      sheets: plan.sheets.slice(0, sheetIndex),
      placedPieces: keptPlaced,
      unplacedPieces,
      totalAreaUsed: areaUsedBefore,
      totalAreaAvailable: areaAvailableBefore,
    };
  }

  return {
    sheets: [...plan.sheets.slice(0, sheetIndex), laid.sheet],
    placedPieces: [...keptPlaced, ...laid.sheet.pieces],
    unplacedPieces,
    totalAreaUsed: areaUsedBefore + laid.usedArea,
    totalAreaAvailable: areaAvailableBefore + (halfSheet.width * halfSheet.height),
  };
}

/** The last sheet laid again on the half: its sheet (null when nothing fits), and what is left over. */
interface HalfLay { sheet: SheetResult | null; usedArea: number; remaining: ExpandedPiece[] }

// A plain panel: every packing strategy, the one leaving the fewest pieces wins,
// then the one using the most area.
function layPlainHalf(
  toLay: ExpandedPiece[], halfSheet: Sheet, sheetIndex: number, firstNumber: number,
  options: OptimizationOptions, defaultMaterial: MaterialType,
): HalfLay | null {
  let best: SheetPackingCandidate | null = null;
  for (const strategy of [...PACKING_STRATEGIES, ...FILLED_BAND_STRATEGIES]) {
    const candidate = packSheetWithStrategy(toLay, halfSheet, strategy, sheetIndex, firstNumber);
    if (!best
      || candidate.remaining.length < best.remaining.length
      || (candidate.remaining.length === best.remaining.length && candidate.usedArea > best.usedArea)) {
      best = candidate;
    }
  }
  if (!best) return null;
  if (best.pieces.length === 0) return { sheet: null, usedArea: 0, remaining: best.remaining };
  return {
    sheet: buildSheetResult(halfSheet, sheetIndex, defaultMaterial, best.pieces, best.usedArea, best.freeRects, options, best.cuts),
    usedArea: best.usedArea,
    remaining: best.remaining,
  };
}

// A J panel: the J layout on the half, one sheet at most (`profilesOf` reads
// which profiles it keeps). Whatever it leaves, too wide for a vertical half
// included, is left by the half: the piece goes back to its typed measures.
function layHandleHalf(
  toLay: ExpandedPiece[], halfSheet: Sheet, sheetIndex: number, firstNumber: number,
  options: OptimizationOptions, defaultMaterial: MaterialType,
): HalfLay | null {
  const laid = renumberPlan(
    runHandlePanelPlan(toLay, halfSheet, { ...options, singleSheetOnly: true }, defaultMaterial),
    sheetIndex, firstNumber - 1,
  );
  if (laid.sheets.length > 1) return null; // never expected: keep the whole panel
  // Its own reason (oversize, handle_both_sides) is replaced by half_panel.
  const remaining = laid.unplacedPieces.map(handlePieceAsRead);
  const sheet = laid.sheets[0] ?? null;
  return { sheet, usedArea: sheet ? laid.totalAreaUsed : 0, remaining };
}

interface EvaluatedMaterialGroup {
  materialKey: string;
  groupItems: ExpandedPiece[];
  outcome: StrategySearchOutcome;
}

// Picks the material group whose plan places the most pieces — the primary,
// non-negotiable criterion for the single-global-sheet contest — and only
// falls back to the active `optimizationPriority` scoring (via
// `chooseBetterPlan`, which already ends in a stable "keep current on exact
// tie" fallback) to break a tie between equally-placed groups.
function pickWinningMaterialGroup(
  a: EvaluatedMaterialGroup,
  b: EvaluatedMaterialGroup,
  priority: OptimizationPriority
): EvaluatedMaterialGroup {
  const placedA = a.outcome.plan.placedPieces.length;
  const placedB = b.outcome.plan.placedPieces.length;
  if (placedA !== placedB) return placedA > placedB ? a : b;

  const better = chooseBetterPlan(a.outcome.plan, b.outcome.plan, priority);
  return better === b.outcome.plan ? b : a;
}

// Global single-sheet contest across material groups: with `singleSheetOnly`
// active, the merged result must use at most ONE sheet in total, not one per
// material group. Every matched group is still evaluated independently
// in single-sheet mode against its own compatible stock (so
// `candidatesEvaluated` stays accurate), but only the group that places the
// most pieces keeps its sheet; every other matched group's pieces are marked
// unplaced with `single_sheet_material_limit` instead of silently dropped.
function buildSingleSheetGroupedResult(
  evaluatedGroups: EvaluatedMaterialGroup[],
  noStockUnplaced: ExpandedPiece[],
  priority: OptimizationPriority,
  candidatesEvaluated: number
): StrategySearchOutcome {
  if (evaluatedGroups.length === 0) {
    return {
      plan: { sheets: [], placedPieces: [], unplacedPieces: noStockUnplaced, totalAreaUsed: 0, totalAreaAvailable: 0 },
      candidatesEvaluated,
    };
  }

  let winner = evaluatedGroups[0];
  for (const candidate of evaluatedGroups.slice(1)) {
    winner = pickWinningMaterialGroup(winner, candidate, priority);
  }

  const renumbered = renumberPlan(winner.outcome.plan, 0, 0);
  const unplacedPieces: ExpandedPiece[] = [...renumbered.unplacedPieces];

  for (const group of evaluatedGroups) {
    if (group === winner) continue;
    for (const item of group.groupItems) {
      unplacedPieces.push({
        ...item,
        unplacedReasonCode: 'single_sheet_material_limit',
        unplacedReason: UNPLACED_REASON_TEXT.single_sheet_material_limit,
      });
    }
  }
  unplacedPieces.push(...noStockUnplaced);

  return {
    plan: {
      sheets: renumbered.sheets,
      placedPieces: renumbered.placedPieces,
      unplacedPieces,
      totalAreaUsed: winner.outcome.plan.totalAreaUsed,
      totalAreaAvailable: winner.outcome.plan.totalAreaAvailable,
    },
    candidatesEvaluated,
  };
}

// considerMaterial=true path: groups expanded pieces by normalized material,
// matches each group only against stock of the same material, and merges the
// per-group plans into one collision-free result. A material with no
// compatible stock at all is never attempted for packing — its pieces are
// left explicitly unplaced with a customer-safe reason instead of silently
// falling back to mismatched stock.
//
// Under `singleSheetOnly`, the merge instead runs a single-global-sheet
// contest (see `buildSingleSheetGroupedResult`) so the option remains a
// global budget rather than one sheet per material group.
function runMaterialGroupedSearch(
  items: ExpandedPiece[],
  sheets: Sheet[],
  mergedOptions: OptimizationOptions,
  defaultMaterial: MaterialType
): StrategySearchOutcome {
  const groups = new Map<string, ExpandedPiece[]>();
  for (const item of items) {
    const key = normalizeMaterialKey(item.material);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }

  const evaluatedGroups: EvaluatedMaterialGroup[] = [];
  const noStockUnplaced: ExpandedPiece[] = [];
  let candidatesEvaluated = 0;

  for (const [materialKey, groupItems] of Array.from(groups.entries())) {
    const matchingSheets = sheets.filter((sheet) => normalizeMaterialKey(sheet.material || defaultMaterial) === materialKey);

    if (matchingSheets.length === 0) {
      for (const item of groupItems) {
        noStockUnplaced.push({
          ...item,
          unplacedReasonCode: 'no_matching_stock',
          unplacedReason: UNPLACED_REASON_TEXT.no_matching_stock,
        });
      }
      continue;
    }

    const outcome = runStrategySearch(groupItems, matchingSheets, mergedOptions, defaultMaterial);
    candidatesEvaluated += outcome.candidatesEvaluated;
    evaluatedGroups.push({ materialKey, groupItems, outcome });
  }

  if (mergedOptions.singleSheetOnly) {
    return buildSingleSheetGroupedResult(evaluatedGroups, noStockUnplaced, mergedOptions.optimizationPriority, candidatesEvaluated);
  }

  let sheetOffset = 0;
  let pieceNumberOffset = 0;
  const mergedSheets: SheetResult[] = [];
  const mergedPlaced: PlacedPiece[] = [];
  const mergedUnplaced: ExpandedPiece[] = [...noStockUnplaced];
  let totalAreaUsed = 0;
  let totalAreaAvailable = 0;

  for (const group of evaluatedGroups) {
    const { plan } = group.outcome;
    const renumbered = renumberPlan(plan, sheetOffset, pieceNumberOffset);
    mergedSheets.push(...renumbered.sheets);
    mergedPlaced.push(...renumbered.placedPieces);
    mergedUnplaced.push(...renumbered.unplacedPieces);
    totalAreaUsed += plan.totalAreaUsed;
    totalAreaAvailable += plan.totalAreaAvailable;
    sheetOffset += plan.sheets.length;
    pieceNumberOffset += plan.placedPieces.length;
  }

  return {
    plan: {
      sheets: mergedSheets,
      placedPieces: mergedPlaced,
      unplacedPieces: mergedUnplaced,
      totalAreaUsed,
      totalAreaAvailable,
    },
    candidatesEvaluated,
  };
}

// ─── Limited stock (Quantité panneaux, spec 2026-12-08) ───────────
//
// With `stockLimits`, the stock is a hard limit: an entry with a quantity is
// opened at most that many times, one without (the main panel left empty) as
// often as there are pieces. The engine chooses which panel to open: the plan
// search runs over a few orders of the stock (rows smallest first, rows
// largest first, the main panel first, then the main panel a few times less
// than that last plan opened it, the rows, and the main panel again), a panel
// that takes no piece is skipped, and the best plan wins by
// `limitedStockScoreTuple`. A big job tries fewer orders
// (`limitedSearchBreadth`). A handle panel (J) walks the same orders with its
// own layout (`runLimitedHandleSearch`); both go through `searchLimitedStock`.

/** How many times a stock entry may be opened: its quantity, or one per piece when it has none. */
function stockCopies(sheet: Sheet, itemCount: number): number {
  const quantity = sheet.quantity;
  return typeof quantity === 'number' && Number.isFinite(quantity) && quantity >= 1 ? Math.floor(quantity) : Math.max(1, itemCount);
}

/** At most this many orders that open the main panel fewer times than the main-first plan (see `limitedStockOrders`). */
const MAX_FEWER_MAIN_ORDERS = 3;

// The optimize route has 60 s (maxDuration) and debits before computing: past
// these piece counts the limited search tries fewer stock orders, by count,
// never by clock, so a plan does not depend on the machine's speed.
const LIMITED_FULL_SEARCH_MAX_PIECES = 300;
const LIMITED_THREE_ORDERS_MAX_PIECES = 600;

/** A base order of the limited search (see `limitedStockOrders`). */
export type LimitedOrderKind = 'rowsAscending' | 'rowsDescending' | 'mainFirst';

/**
 * Which stock orders the limited search tries for this many expanded pieces,
 * in this order, and at most how many fewer-mains orders: all of them up to
 * 300 pieces; up to 600, rows smallest first, main first and one fewer-mains
 * order; beyond, rows smallest first only. Not for `singleSheetOnly`, which
 * tries each entry alone.
 */
export function limitedSearchBreadth(pieceCount: number): { orders: LimitedOrderKind[]; fewerMains: number } {
  if (pieceCount <= LIMITED_FULL_SEARCH_MAX_PIECES) return { orders: ['rowsAscending', 'rowsDescending', 'mainFirst'], fewerMains: MAX_FEWER_MAIN_ORDERS };
  if (pieceCount <= LIMITED_THREE_ORDERS_MAX_PIECES) return { orders: ['rowsAscending', 'mainFirst'], fewerMains: 1 };
  return { orders: ['rowsAscending'], fewerMains: 0 };
}

/**
 * The stock sequences of a limited plan search, each entry copied as often as
 * it may be opened. `base`: the rows smallest first, then largest first, each
 * before the main panel, and the main panel before the rows (`mainFirst`).
 * With one panel in all (`singleSheetOnly`), `single`: each entry alone.
 * `fewerMains(m, max)`, given how many main panels the best main-first plan
 * opened: for k = 1 … min(m − 1, max), the main panel m − k times, the rows
 * smallest first, then the main panel's other copies, so a job a bit bigger
 * than a few main panels can end on a row (« main + one chute ») and still
 * complete on the main panel when the rows are not enough.
 */
function limitedStockOrders(sheets: Sheet[], itemCount: number, singleSheetOnly: boolean): {
  single: FiniteStockPanel[][] | null;
  base: Record<LimitedOrderKind, FiniteStockPanel[]>;
  fewerMains: (mainsUsed: number, max: number) => FiniteStockPanel[][];
} {
  const entries: FiniteStockPanel[] = sheets.map((sheet, stockIndex) => ({ sheet, stockIndex }));
  const [main, ...rows] = entries;
  const area = (entry: FiniteStockPanel) => entry.sheet.width * entry.sheet.height;
  const ascending = [...rows].sort((a, b) => area(a) - area(b) || a.stockIndex - b.stockIndex);
  const descending = [...rows].sort((a, b) => area(b) - area(a) || a.stockIndex - b.stockIndex);
  const copies = (entry: FiniteStockPanel, count: number): FiniteStockPanel[] => Array.from({ length: count }, () => entry);
  const expand = (order: FiniteStockPanel[]): FiniteStockPanel[] =>
    order.flatMap((entry) => copies(entry, stockCopies(entry.sheet, itemCount)));
  const mainCopies = stockCopies(main.sheet, itemCount);
  const fewerMains = (mainsUsed: number, max: number): FiniteStockPanel[][] => {
    if (rows.length === 0) return [];
    const orders: FiniteStockPanel[][] = [];
    for (let k = 1; k <= Math.min(mainsUsed - 1, max); k += 1) {
      const before = Math.min(mainsUsed - k, mainCopies);
      orders.push([...copies(main, before), ...expand(ascending), ...copies(main, mainCopies - before)]);
    }
    return orders;
  };
  return {
    // One panel in all: each entry alone, the one that does best wins.
    single: singleSheetOnly ? entries.map((entry) => [entry]) : null,
    base: {
      rowsAscending: expand([...ascending, main]),
      rowsDescending: expand([...descending, main]),
      mainFirst: expand([main, ...ascending]),
    },
    fewerMains,
  };
}

/**
 * The limited plan search over the stock orders of `limitedStockOrders`, plain
 * or J: `planFor` gives the best plan of one sequence and how many candidates
 * it weighed. The base orders first; then, from how many main panels the
 * main-first plan opened, the orders opening it fewer times; as many as
 * `limitedSearchBreadth` allows for the piece count. The same sequence is
 * tried once; the best plan wins by `chooseBetterLimitedPlan`, the earlier one
 * on a tie.
 */
function searchLimitedStock(
  items: ExpandedPiece[],
  sheets: Sheet[],
  options: OptimizationOptions,
  planFor: (order: FiniteStockPanel[]) => { plan: PlanCandidate; evaluated: number },
): StrategySearchOutcome {
  const empty: PlanCandidate = { sheets: [], placedPieces: [], unplacedPieces: items, totalAreaUsed: 0, totalAreaAvailable: 0 };
  if (items.length === 0 || sheets.length === 0) return { plan: empty, candidatesEvaluated: 0 };

  const { single, base, fewerMains } = limitedStockOrders(sheets, items.length, options.singleSheetOnly);
  const breadth = limitedSearchBreadth(items.length);
  const seen = new Map<string, PlanCandidate>();
  let best: PlanCandidate | null = null;
  let candidatesEvaluated = 0;
  const tryOrder = (order: FiniteStockPanel[]): PlanCandidate => {
    const key = order.map((panel) => panel.stockIndex).join(',');
    const known = seen.get(key);
    if (known) return known;
    const { plan, evaluated } = planFor(order);
    seen.set(key, plan);
    candidatesEvaluated += evaluated;
    best = chooseBetterLimitedPlan(best, plan, options);
    return plan;
  };
  if (single) {
    for (const order of single) tryOrder(order);
  } else {
    for (const kind of breadth.orders) {
      const plan = tryOrder(base[kind]);
      if (kind !== 'mainFirst' || breadth.fewerMains === 0) continue;
      const mainsUsed = plan.sheets.filter((sheet) => sheet.stockIndex === 0).length;
      for (const order of fewerMains(mainsUsed, breadth.fewerMains)) tryOrder(order);
    }
  }
  return { plan: best ?? empty, candidatesEvaluated };
}

function runLimitedStockSearch(
  items: ExpandedPiece[],
  sheets: Sheet[],
  mergedOptions: OptimizationOptions,
  defaultMaterial: MaterialType
): StrategySearchOutcome {
  return searchLimitedStock(items, sheets, mergedOptions, (finiteStock) => {
    let best: PlanCandidate | null = null;
    for (const strategy of PACKING_STRATEGIES) {
      const candidate = simulatePlanForStrategy(items, sheets, strategy, mergedOptions, defaultMaterial, { finiteStock });
      best = chooseBetterLimitedPlan(best, candidate, mergedOptions);
    }
    return { plan: best!, evaluated: PACKING_STRATEGIES.length };
  });
}

/**
 * The sheets of a limited stock plan grouped by stock entry, in the order the
 * artisan typed them (main panels first, then each row in list order), stable
 * otherwise, and renumbered in that order (see `renumberInOrder`).
 */
function reorderByStock(plan: PlanCandidate): PlanCandidate {
  return renumberInOrder(plan, [...plan.sheets].sort((a, b) => (a.stockIndex ?? 0) - (b.stockIndex ?? 0) || a.index - b.index));
}

/** True when the piece fits this stock panel alone, turned if it may turn. */
function fitsStockEntry(item: ExpandedPiece, sheet: Sheet): boolean {
  const { width, height } = usableSpan(sheet);
  const eps = 1e-9;
  return (item.width <= width + eps && item.height <= height + eps)
    || (item.rotatable && item.height <= width + eps && item.width <= height + eps);
}

/**
 * Rows priced from the main panel by area (spec 2026-12-08, « Le prix »): the
 * main panel's own price, or its catalog price, times the row's area over its
 * own. A row's own `pricePerSheet` is not read. Copies; the caller's sheets
 * are left as they are.
 */
function withStockRowPrices(sheets: Sheet[], currency?: AppCurrency): Sheet[] {
  if (sheets.length === 0) return sheets;
  const main = sheets[0];
  const mainPrice = sheetPricing(main, undefined, currency).value;
  return sheets.map((sheet, index) => (index > 0 && sheet.stockRow
    ? { ...sheet, pricePerSheet: stockRowPrice(mainPrice, main, sheet) }
    : sheet));
}

/**
 * With materials kept apart (`considerMaterial`), the pieces of another
 * material than `panel`'s find no panel: they come back `no_matching_stock`,
 * through `asRead` (a handle piece takes back its typed measures). Otherwise
 * every piece matches.
 */
function splitByPanelMaterial(
  items: ExpandedPiece[],
  panel: Sheet | undefined,
  options: OptimizationOptions,
  defaultMaterial: MaterialType,
  asRead: (item: ExpandedPiece) => ExpandedPiece = (item) => item,
): { matching: ExpandedPiece[]; noStock: ExpandedPiece[] } {
  if (!options.considerMaterial || !panel) return { matching: items, noStock: [] };
  const panelKey = normalizeMaterialKey(panel.material || defaultMaterial);
  const matching: ExpandedPiece[] = [];
  const noStock: ExpandedPiece[] = [];
  for (const item of items) {
    if (normalizeMaterialKey(item.material || defaultMaterial) === panelKey) matching.push(item);
    else noStock.push({ ...asRead(item), unplacedReasonCode: 'no_matching_stock', unplacedReason: UNPLACED_REASON_TEXT.no_matching_stock });
  }
  return { matching, noStock };
}

// The limited plan: with materials kept apart, a piece of another material
// than the main panel's finds no panel (the rows share the main panel's
// material); the rest is searched, plain panels or J (`handle`), the plan put
// in stock order, and each piece left is given its reason.
function runLimitedStockPlan(
  items: ExpandedPiece[],
  sheets: Sheet[],
  mergedOptions: OptimizationOptions,
  defaultMaterial: MaterialType,
  handle: boolean,
): StrategySearchOutcome {
  const { matching, noStock } = splitByPanelMaterial(items, sheets[0], mergedOptions, defaultMaterial, handle ? handlePieceAsRead : undefined);
  const { plan, candidatesEvaluated } = handle
    ? runLimitedHandleSearch(matching, sheets, mergedOptions, defaultMaterial)
    : runLimitedStockSearch(matching, sheets, mergedOptions, defaultMaterial);
  const ordered = reorderByStock(plan);
  const unplaced = ordered.unplacedPieces.map((item) => (handle
    ? limitedHandleUnplaced(item, sheets, mergedOptions, defaultMaterial)
    : limitedPlainUnplaced(item, sheets)));
  return { plan: { ...ordered, unplacedPieces: [...noStock, ...unplaced] }, candidatesEvaluated };
}

/**
 * A piece left by a limited plan of plain panels: one already given a reason
 * keeps it; otherwise it is out of stock when some entry could hold it,
 * oversize when none could. A new object: the expanded pieces are shared by
 * every search run.
 */
function limitedPlainUnplaced(item: ExpandedPiece, sheets: Sheet[]): ExpandedPiece {
  if (item.unplacedReasonCode) return item;
  const reason: UnplacedReasonCode = sheets.some((sheet) => fitsStockEntry(item, sheet)) ? 'no_stock_left' : 'oversize';
  return { ...item, unplacedReasonCode: reason, unplacedReason: UNPLACED_REASON_TEXT[reason] };
}

/**
 * A piece with a handle left unplaced on a handle panel, with its own size
 * back (`expandPieces` turned it for the band layout). A piece without a
 * handle is returned as is, like on a plain panel.
 */
function handlePieceAsRead(item: ExpandedPiece): ExpandedPiece {
  if (item.noHandle) return item;
  return { ...item, height: item.originalHeight, width: item.originalWidth };
}

/**
 * The profiles a handle sheet keeps: a stock row says it (`handleProfiles`), a
 * half reads it from its cut, a whole panel has both.
 */
function profilesOf(sheet: Sheet): HandleProfiles {
  return sheet.handleProfiles ?? (sheet.half ? handleHalfProfiles(sheet.half) : 'both');
}

// Handle panel (panneau à poignée intégrée J): every piece with a handle lies
// against one of the two profiled edges, in two bands per sheet (see
// handle-panel.ts); a half cut lengthwise keeps the left profile only, one band. The plan search and the priority options do not apply to
// them. Each comes in turned (`expandPieces`: its width along the profile) and
// is placed turned; of its two width sides, the one against the profile is the
// handle and never banded, the other is banded when either was marked.
function layOutHandlePieces(
  items: ExpandedPiece[], sheet: Sheet, options: OptimizationOptions, defaultMaterial: MaterialType,
): { plan: PlanCandidate; layout: HandleLayout } {
  // Laid out by position in `items`, so two pieces sharing an id stay apart.
  const layout = layoutHandleSheets(
    items.map(({ height, width }, index) => ({ id: String(index), height, width })),
    { width: sheet.width, height: sheet.height, kerf: Math.max(0, sheet.kerf || 0), margin: Math.max(0, sheet.margin || 0), profiles: profilesOf(sheet) },
    options.singleSheetOnly ? 1 : Number.POSITIVE_INFINITY,
  );
  let pieceNumber = 1;
  const sheets = layout.sheets.map((laid, sheetIndex) => {
    const pieces: PlacedPiece[] = laid.placements.map((placement) => {
      const item = items[Number(placement.id)];
      return {
        pieceId: item.id, pieceNumber: pieceNumber++, name: item.name, baseName: item.baseName, isUnnamed: item.isUnnamed,
        originalHeight: item.originalHeight, originalWidth: item.originalWidth,
        // Turned: its first measure across the sheet, its second along the profile.
        height: placement.height, width: placement.width, x: placement.x, y: placement.y, rotated: true,
        sheetIndex, material: item.material, color: item.color, originalIndex: item.originalIndex,
        edges: handleSideEdges(item.edges, placement.side), grain: item.grain, handleSide: placement.side,
      };
    });
    const cuts = laid.cuts.map((cut, n) => ({ id: `sheet${sheetIndex}_cut_${n}`, sheetIndex, axis: cut.axis, lengthCm: cut.lengthCm }));
    // Margin 0: offcuts touching the profiled edges are kept.
    return buildSheetResult({ ...sheet, margin: 0 }, sheetIndex, defaultMaterial, pieces, laid.usedArea, laid.freeRects, options, cuts);
  });
  const unplacedPieces = layout.unplaced.map(({ id, reason }): ExpandedPiece => {
    const item = handlePieceAsRead(items[Number(id)]);
    // Out of room, like out of stock today, has no code.
    if (reason === 'no_room') return item;
    // A piece with a handle has one way only: its oversize sentence leaves « pivotée » out.
    return { ...item, unplacedReasonCode: reason, unplacedReason: reason === 'oversize' ? HANDLE_OVERSIZE_TEXT : UNPLACED_REASON_TEXT[reason] };
  });
  const plan: PlanCandidate = {
    sheets,
    placedPieces: sheets.flatMap((s) => s.pieces),
    unplacedPieces,
    totalAreaUsed: layout.sheets.reduce((sum, s) => sum + s.usedArea, 0),
    totalAreaAvailable: sheets.length * sheet.width * sheet.height,
  };
  return { plan, layout };
}

function rectContains(outer: FreeRect, inner: FreeRect): boolean {
  const eps = 1e-6;
  return inner.x >= outer.x - eps && inner.y >= outer.y - eps
    && inner.x + inner.width <= outer.x + outer.width + eps
    && inner.y + inner.height <= outer.y + outer.height + eps;
}

/**
 * Pieces without a handle in the free zones of one handle sheet already laid
 * out: the band free rects cut back out of both profiles (`clipToProfileZone`)
 * and inside the margin, filled by the free-rect packer with every strategy;
 * the one placing the most area wins, the first on a tie. A zone left empty
 * stays the offcut it was; a used one leaves the packer's rests. A clipped
 * zone that takes a piece costs one more rip per clipped side, along its
 * height, to free that profile, which is not an offcut. Null when nothing fits.
 */
function fillHandleSheetFreeZones(
  items: ExpandedPiece[],
  sheet: Sheet,
  sheetResult: SheetResult,
  laidFreeRects: FreeRect[],
  profileWidth: number,
  options: OptimizationOptions,
  defaultMaterial: MaterialType,
): { sheet: SheetResult; remaining: ExpandedPiece[] } | null {
  const kerf = Math.max(0, sheet.kerf || 0);
  const margin = Math.max(0, sheet.margin || 0);
  const zones = clipToProfileZone(laidFreeRects, { width: sheet.width, profileWidth, kerf, profiles: profilesOf(sheet) })
    .map((zone) => {
      const top = Math.max(zone.rect.y, margin);
      const bottom = Math.min(zone.rect.y + zone.rect.height, sheet.height - margin);
      return { ...zone, rect: { ...zone.rect, y: top, height: bottom - top } };
    })
    .filter((zone) => zone.rect.height > 1e-6);
  if (zones.length === 0) return null;

  const startRects = zones.map((zone) => zone.rect);
  let best: SheetPackingCandidate | null = null;
  for (const strategy of PACKING_STRATEGIES) {
    const candidate = packSheetWithFreeRects(items, sheet, strategy, sheetResult.index, 1, startRects);
    if (!best || candidate.usedArea > best.usedArea) best = candidate;
  }
  if (!best || best.pieces.length === 0) return null;
  const chosen: SheetPackingCandidate = best;

  // The zones are disjoint and the packer only splits inside them, so each
  // piece and each rest belongs to the one zone that contains it.
  const used = zones.filter((zone) => chosen.pieces.some((piece) => rectContains(zone.rect, piece)));
  const freeRects = [
    ...laidFreeRects.filter((source) => !used.some((zone) => zone.source === source)),
    ...chosen.freeRects.filter((rect) => used.some((zone) => rectContains(zone.rect, rect))),
  ];
  // One rip per profile a used zone was cut back from, left then right: a zone
  // that reaches both profiles frees both.
  const profileRips = used.flatMap((zone) => [
    ...(zone.clippedLeft ? [{ axis: 'vertical' as const, lengthCm: zone.rect.height }] : []),
    ...(zone.clippedRight ? [{ axis: 'vertical' as const, lengthCm: zone.rect.height }] : []),
  ]);
  const cuts: CutInstruction[] = [...sheetResult.cuts, ...profileRips, ...chosen.cuts].map((cut, n) => ({
    id: `sheet${sheetResult.index}_cut_${n}`, sheetIndex: sheetResult.index, axis: cut.axis, lengthCm: cut.lengthCm,
  }));
  return {
    // Margin 0, as for the bands: offcuts touching the profiled edges are kept.
    sheet: buildSheetResult(
      { ...sheet, margin: 0 }, sheetResult.index, defaultMaterial,
      [...sheetResult.pieces, ...chosen.pieces], sheetResult.usedArea + chosen.usedArea,
      freeRects, options, cuts,
    ),
    remaining: chosen.remaining,
  };
}

/**
 * A handle panel with its profiles ripped off, for pieces without a handle:
 * the virtual panel W − (p + kerf) narrower per profile it keeps, and that
 * width p + kerf (`offset`) and count of profiles.
 */
function withoutProfiles(sheet: Sheet, profileWidth: number): { sheet: Sheet; offset: number; profileCount: number } {
  const offset = profileWidth + Math.max(0, sheet.kerf || 0);
  const profileCount = profilesOf(sheet) === 'left' ? 1 : 2;
  return { sheet: { ...sheet, hasHandleProfile: false, width: sheet.width - profileCount * offset }, offset, profileCount };
}

/**
 * Pieces without a handle left over once the open sheets are full: extra
 * sheets of the same handle panel with both profiles ripped off. They are laid
 * out by the ordinary plan search on a virtual panel W − 2 (p + kerf) wide,
 * margin on its four sides, then moved back by p + kerf onto the real panel.
 * Each extra sheet counts the two profile rips over its whole height; the
 * profiles are not offcuts. A sheet with the left profile only (a half cut
 * lengthwise) loses that one: W − (p + kerf) wide, one rip.
 */
function layOutExtraNoHandleSheets(
  items: ExpandedPiece[],
  sheet: Sheet,
  profileWidth: number,
  options: OptimizationOptions,
  defaultMaterial: MaterialType,
  sheetIndexOffset: number,
  pieceNumberOffset: number,
): PlanCandidate {
  const { sheet: virtualSheet, offset, profileCount } = withoutProfiles(sheet, profileWidth);
  if (items.length === 0 || virtualSheet.width <= 1e-9) {
    return { sheets: [], placedPieces: [], unplacedPieces: items, totalAreaUsed: 0, totalAreaAvailable: 0 };
  }
  const { plan } = runStrategySearch(items, [virtualSheet], options, defaultMaterial);
  const fullArea = sheet.width * sheet.height;
  const sheets: SheetResult[] = plan.sheets.map((s) => ({
    ...s,
    width: sheet.width,
    pieces: s.pieces.map((piece) => ({ ...piece, x: piece.x + offset })),
    offcuts: s.offcuts.map((offcut) => ({ ...offcut, x: offcut.x + offset })),
    // Ids are given again by `renumberPlan` below.
    cuts: [
      ...Array.from({ length: profileCount }, () => ({ id: '', sheetIndex: s.index, axis: 'vertical' as const, lengthCm: sheet.height })),
      ...s.cuts,
    ],
    wasteRate: fullArea > 0 ? Math.round((1 - s.usedArea / fullArea) * 1000) / 10 : 0,
  }));
  return renumberPlan({
    sheets,
    placedPieces: sheets.flatMap((s) => s.pieces),
    unplacedPieces: plan.unplacedPieces,
    totalAreaUsed: plan.totalAreaUsed,
    totalAreaAvailable: sheets.length * fullArea,
  }, sheetIndexOffset, pieceNumberOffset);
}

// A piece without a handle (`noHandle`) never touches a profile: it goes in
// the free zones the bands leave on the sheets already open, sheet by sheet,
// then on extra sheets without their profiles. With none, the plan is the
// bands' plan, unchanged. `singleSheetOnly` holds over both: no extra sheet
// once a band sheet is open, and one at most otherwise.
function runHandlePanelPlan(items: ExpandedPiece[], sheet: Sheet, options: OptimizationOptions, defaultMaterial: MaterialType): PlanCandidate {
  const withHandle = items.filter((item) => !item.noHandle);
  if (withHandle.length === items.length) return layOutHandlePieces(items, sheet, options, defaultMaterial).plan;

  const { plan, layout } = layOutHandlePieces(withHandle, sheet, options, defaultMaterial);
  const profileWidth = handleProfileWidthOf(sheet);
  let remaining = items.filter((item) => item.noHandle);

  const filled = plan.sheets.map((sheetResult, sheetIndex) => {
    if (remaining.length === 0) return sheetResult;
    const outcome = fillHandleSheetFreeZones(
      remaining, sheet, sheetResult, layout.sheets[sheetIndex].freeRects, profileWidth, options, defaultMaterial,
    );
    if (!outcome) return sheetResult;
    remaining = outcome.remaining;
    return outcome.sheet;
  });

  // Numbered again from 1 in sheet order: a sheet's new pieces follow its own.
  let pieceNumber = 1;
  const handleSheets = filled.map((s) => ({ ...s, pieces: s.pieces.map((piece) => ({ ...piece, pieceNumber: pieceNumber++ })) }));
  const handlePlaced = handleSheets.flatMap((s) => s.pieces);

  const noRoomForExtra = options.singleSheetOnly && handleSheets.length > 0;
  const extra = noRoomForExtra
    ? { sheets: [], placedPieces: [], unplacedPieces: remaining, totalAreaUsed: 0, totalAreaAvailable: 0 }
    : layOutExtraNoHandleSheets(remaining, sheet, profileWidth, options, defaultMaterial, handleSheets.length, handlePlaced.length);

  return {
    sheets: [...handleSheets, ...extra.sheets],
    placedPieces: [...handlePlaced, ...extra.placedPieces],
    unplacedPieces: [...plan.unplacedPieces, ...extra.unplacedPieces],
    totalAreaUsed: handleSheets.reduce((sum, s) => sum + s.usedArea, 0) + extra.totalAreaUsed,
    totalAreaAvailable: handleSheets.length * sheet.width * sheet.height + extra.totalAreaAvailable,
  };
}

// With materials kept apart (« Séparer les matériaux »), a piece of another
// material than the handle panel's finds no panel, as on a plain panel; the
// rest is laid out on the handle panel. Materials not kept apart: unchanged.
function runHandlePanelWithMaterials(items: ExpandedPiece[], sheet: Sheet, options: OptimizationOptions, defaultMaterial: MaterialType): PlanCandidate {
  if (!options.considerMaterial) return runHandlePanelPlan(items, sheet, options, defaultMaterial);
  const { matching, noStock } = splitByPanelMaterial(items, sheet, options, defaultMaterial, handlePieceAsRead);
  const plan = runHandlePanelPlan(matching, sheet, options, defaultMaterial);
  return { ...plan, unplacedPieces: [...noStock, ...plan.unplacedPieces] };
}

// Limited stock on a handle panel (J), spec 2026-12-08 « Panneau J »: each
// stock entry is a J panel with its own size, limit and profiles (a row keeps
// both, or the left one only: `profilesOf`). The orders of the plain search
// (`searchLimitedStock`) are walked one panel at a time: the pieces with a
// handle first, each panel taking what its J layout holds of those left (one
// that takes none stays unused); then the pieces without a handle, in the free
// zones of the sheets already laid, then on the unused panels in order, their
// profiles ripped off (the sheet still says its entry's profiles: they are
// drawn, and the pieces lie clear of them). The best walk wins by
// `chooseBetterLimitedPlan`. With one panel in all, each entry alone.
function runLimitedHandleSearch(
  items: ExpandedPiece[],
  sheets: Sheet[],
  options: OptimizationOptions,
  defaultMaterial: MaterialType,
): StrategySearchOutcome {
  // Every J sheet keeps the main panel's profile width, as a half does (read
  // only once there is stock to walk).
  return searchLimitedStock(items, sheets, options, (order) => ({
    plan: walkLimitedHandleStock(items, order, handleProfileWidthOf(sheets[0]), options, defaultMaterial),
    evaluated: 1,
  }));
}

/** One stock sequence of `runLimitedHandleSearch`. Sheets in the order laid; `reorderByStock` numbers them. */
function walkLimitedHandleStock(
  items: ExpandedPiece[],
  order: FiniteStockPanel[],
  profileWidth: number,
  options: OptimizationOptions,
  defaultMaterial: MaterialType,
): PlanCandidate {
  // Each panel is laid alone.
  const oneSheet: OptimizationOptions = { ...options, singleSheetOnly: true };
  // The expanded pieces themselves, never as read: what a panel leaves is laid again on the next.
  let withHandle = items.filter((item) => !item.noHandle);
  let noHandle = items.filter((item) => item.noHandle);

  const laid: Array<{ position: number; sheet: SheetResult; freeRects: FreeRect[] }> = [];
  for (let position = 0; position < order.length && withHandle.length > 0;) {
    const { plan, layout } = layOutHandlePieces(withHandle, order[position].sheet, oneSheet, defaultMaterial);
    if (plan.sheets.length === 0) {
      position = afterCopiesOf(order, position);
      continue;
    }
    // Laid out by position in `withHandle` (see `layOutHandlePieces`).
    const placed = new Set(layout.sheets[0].placements.map((placement) => Number(placement.id)));
    withHandle = withHandle.filter((_, index) => !placed.has(index));
    laid.push({ position, sheet: plan.sheets[0], freeRects: layout.sheets[0].freeRects });
    position += 1;
  }

  const sheets: SheetResult[] = laid.map(({ position, sheet, freeRects }) => {
    const panel = order[position];
    const outcome = noHandle.length > 0
      ? fillHandleSheetFreeZones(noHandle, panel.sheet, sheet, freeRects, profileWidth, options, defaultMaterial)
      : null;
    if (outcome) noHandle = outcome.remaining;
    return withStockEntry(outcome ? outcome.sheet : sheet, panel);
  });

  const used = new Set(laid.map(({ position }) => position));
  for (let position = 0; position < order.length && noHandle.length > 0;) {
    if (used.has(position)) {
      position += 1;
      continue;
    }
    const panel = order[position];
    const extra = layOutExtraNoHandleSheets(noHandle, panel.sheet, profileWidth, oneSheet, defaultMaterial, 0, 0);
    if (extra.sheets.length === 0) {
      position = afterCopiesOf(order, position);
      continue;
    }
    noHandle = extra.unplacedPieces;
    // Laid clear of its profiles (they are ripped off), which it still shows: a
    // one-handle row its left band only, a whole panel both.
    sheets.push(withStockEntry(extra.sheets[0], panel));
    position += 1;
  }

  return {
    sheets,
    placedPieces: sheets.flatMap((sheet) => sheet.pieces),
    unplacedPieces: [...withHandle, ...noHandle],
    totalAreaUsed: sheets.reduce((sum, sheet) => sum + sheet.usedArea, 0),
    totalAreaAvailable: sheets.reduce((sum, sheet) => sum + sheet.width * sheet.height, 0),
  };
}

/**
 * A piece left by a limited J plan, its reason read again whatever a single
 * panel said (a row too short or too narrow for it is not the whole stock, and
 * the plain search writes its oversize code on the shared pieces): out of
 * stock when some entry holds it alone; otherwise, a piece with a handle gets
 * what the main panel says (oversize, handle_both_sides), its typed measures
 * back, a piece without one is oversize.
 */
function limitedHandleUnplaced(item: ExpandedPiece, sheets: Sheet[], options: OptimizationOptions, defaultMaterial: MaterialType): ExpandedPiece {
  if (item.noHandle) {
    const profileWidth = handleProfileWidthOf(sheets[0]);
    const reason: UnplacedReasonCode = sheets.some((sheet) => fitsStockEntry(item, withoutProfiles(sheet, profileWidth).sheet)) ? 'no_stock_left' : 'oversize';
    return { ...item, unplacedReasonCode: reason, unplacedReason: UNPLACED_REASON_TEXT[reason] };
  }
  const oneSheet: OptimizationOptions = { ...options, singleSheetOnly: true };
  const probes = sheets.map((sheet) => layOutHandlePieces([item], sheet, oneSheet, defaultMaterial).plan);
  if (probes.some((probe) => probe.sheets.length > 0)) {
    return { ...handlePieceAsRead(item), unplacedReasonCode: 'no_stock_left', unplacedReason: UNPLACED_REASON_TEXT.no_stock_left };
  }
  return probes[0].unplacedPieces[0];
}

// ─── Piece direction (« Sens des pièces », spec 2026-12-28) ────────
//
// The pieces are laid and fixed before the search, the way a grained piece is,
// so every packer and every pass keeps the direction without knowing of it.

/** The panels a piece of this material may be cut from. */
type SheetsForMaterial = (material: MaterialType | null) => Sheet[];

/** The free pieces with their long side in `direction`, fixed that way when a panel of theirs takes them so. A square has no direction. */
function alignPieces(items: ExpandedPiece[], direction: PieceDirection, sheetsFor: SheetsForMaterial): ExpandedPiece[] {
  return items.map((item) => {
    if (!item.rotatable || item.height === item.width) return item;
    const turned = (item.height > item.width) !== (direction === 'vertical');
    const aligned: ExpandedPiece = {
      ...item,
      ...(turned ? { height: item.width, width: item.height } : {}),
      rotatable: false,
      directed: turned ? 'turned' : 'kept',
    };
    return sheetsFor(item.material).some((sheet) => fitsStockEntry(aligned, sheet)) ? aligned : item;
  });
}

/** The piece as it was before `alignPieces`: its own measures, free to turn. */
function withoutDirection(item: ExpandedPiece): ExpandedPiece {
  if (!item.directed) return item;
  const { directed, ...rest } = item;
  return { ...rest, ...(directed === 'turned' ? { height: item.width, width: item.height } : {}), rotatable: true };
}

// How many times a plan with a direction may be made again. Pieces are left out
// on limited stock (or one sheet) only, whose search is the slow one: by piece
// count, like its orders (`limitedSearchBreadth`), so the whole stays within
// the 60 s of the route on a server slower than the PC it was measured on
// (2026-12-29, half the stock missing, two stock rows): three searches of 200
// pieces took 37 s, two of 300 took 50 s.
const DIRECTION_TWO_RETRIES_MAX_PIECES = 100;
const DIRECTION_ONE_RETRY_MAX_PIECES = 200;
export function directionRetries(pieceCount: number): 0 | 1 | 2 {
  if (pieceCount <= DIRECTION_TWO_RETRIES_MAX_PIECES) return 2;
  return pieceCount <= DIRECTION_ONE_RETRY_MAX_PIECES ? 1 : 0;
}

/**
 * The plan of `items` with the direction chosen. No piece is left out because
 * of it: when one that a panel could take finds no place, the pieces left out
 * are freed and the plan made again, then every piece is freed (that last try
 * alone on a big list, none on a very big one: see `directionRetries`). The
 * plan leaving the fewest out wins, the most aligned one on a tie.
 */
function searchWithDirection(
  items: ExpandedPiece[],
  direction: PieceDirection,
  sheetsFor: SheetsForMaterial,
  search: (items: ExpandedPiece[]) => StrategySearchOutcome,
): StrategySearchOutcome {
  const aligned = alignPieces(items, direction, sheetsFor);
  let best = search(aligned);
  const leavesPlaceablePiece = () => best.plan.unplacedPieces.some((piece) => (
    sheetsFor(piece.material).some((sheet) => fitsStockEntry(withoutDirection(piece), sheet))
  ));
  const tryWith = (pieces: ExpandedPiece[]) => {
    const next = search(pieces);
    if (next.plan.unplacedPieces.length < best.plan.unplacedPieces.length) best = next;
  };

  const retries = directionRetries(items.length);
  const left = new Set(best.plan.unplacedPieces.filter((piece) => piece.directed).map((piece) => piece.id));
  if (retries > 1 && left.size > 0) tryWith(aligned.map((piece) => (left.has(piece.id) ? withoutDirection(piece) : piece)));
  if (retries > 0 && leavesPlaceablePiece()) tryWith(items);
  return { ...best, plan: { ...best.plan, unplacedPieces: best.plan.unplacedPieces.map(withoutDirection) } };
}

/** The price line of one panel of a plan. All but the price is for the price detail (src/lib/cost-detail.ts) only. */
export function sheetCostLine(sheet: SheetResult, pricing: StockPricing): SheetCostLine {
  return {
    areaM2: (sheet.width * sheet.height) / 10000,
    quantity: 1,
    pricing,
    material: sheet.material,
    ...(sheet.label ? { label: sheet.label.slice(0, 80) } : {}),
    ...(sheet.color ? { color: sheet.color.slice(0, 60) } : {}),
    widthCm: sheet.width,
    heightCm: sheet.height,
    ...(sheet.half ? { half: true } : {}),
    ...(sheet.stockRow ? { stockRow: true } : {}),
  };
}

// ─── Main 2D Optimizer (multi-sheet) ──────────────────────────────
export function optimizeCutting2D(
  pieces: Piece[], sheets: Sheet[], options: Partial<OptimizationOptions> = {}
): OptimizationResult {
  const mergedOptions: OptimizationOptions = { ...OPTIONS_DEFAULTS, ...options };
  const defaultMat: MaterialType = mergedOptions.defaultMaterial || 'mdf';
  // With materials kept apart, a piece only meets the panels of its material.
  const sheetsFor: SheetsForMaterial = (material) => (
    mergedOptions.considerMaterial ? sheets.filter((s) => (s.material || defaultMat) === (material || defaultMat)) : sheets
  );
  const panelGrainFor = (material: MaterialType) => panelGrainOf(sheetsFor(material));
  const handleSheet = sheets.find((s) => s.hasHandleProfile);
  const allExpanded = expandPieces(pieces, defaultMat, mergedOptions.grainDirection, panelGrainFor, handleSheet);

  // Limited stock: the rows are priced from the main panel by area; on a
  // handle panel (J) every entry is a J panel.
  const limitedStock = mergedOptions.stockLimits === true;
  const search = (items: ExpandedPiece[]): StrategySearchOutcome => limitedStock
    ? runLimitedStockPlan(items, withStockRowPrices(sheets, mergedOptions.currency), mergedOptions, defaultMat, !!handleSheet)
    : handleSheet
      ? { plan: runHandlePanelWithMaterials(items, handleSheet, mergedOptions, defaultMat), candidatesEvaluated: 1 }
      : mergedOptions.considerMaterial
        ? runMaterialGroupedSearch(items, sheets, mergedOptions, defaultMat)
        : runStrategySearch(items, sheets, mergedOptions, defaultMat);
  const direction = mergedOptions.pieceDirection;
  const { plan: searchedPlan, candidatesEvaluated } = isPieceDirection(direction) && !handleSheet
    ? searchWithDirection(allExpanded, direction, sheetsFor, search)
    : search(allExpanded);
  // One stock entry, plain or J: the last sheet may be a half panel. Not with
  // limited stock, where a half is a row of the list.
  const halfCut = mergedOptions.halfLastPanel;
  const finalPlan = isHalfCut(halfCut) && sheets.length === 1 && !limitedStock
    ? withHalfLastPanel(searchedPlan, allExpanded, handleSheet ?? sheets[0], halfCut, mergedOptions, defaultMat)
    : searchedPlan;
  const lastSheet = finalPlan.sheets[finalPlan.sheets.length - 1];
  const halfPanel = lastSheet?.half
    ? { sheetIndex: lastSheet.index, width: lastSheet.width, height: lastSheet.height, cut: lastSheet.half }
    : undefined;

  const totalAvail = finalPlan.totalAreaAvailable;
  const totalUsed = finalPlan.totalAreaUsed;
  const wp = totalAvail > 0 ? Math.round((1 - totalUsed / totalAvail) * 1000) / 10 : 0;
  // Measured from the actual guillotine saw passes the packer performed
  // (see `splitFreeRect`/`CutInstruction`), never a perimeter/area estimate.
  const totalCutLengthCm = finalPlan.sheets.reduce(
    (sum, sheet) => sum + sheet.cuts.reduce((sheetSum, cut) => sheetSum + cut.lengthCm, 0),
    0
  );
  const totalM = Math.round((totalCutLengthCm / 100) * 10) / 10;

  // Material cost: one line per physical sheet actually used, priced per
  // panel (the artisan's price, else the catalog price of that panel; see
  // `sheetPricing`). This is 'measured' because it is derived from
  // the real plan (finalPlan.sheets), not a pre-optimization guess.
  // The half panel costs half the whole one, never the price of its own area:
  // the whole panel is the one stock entry (a half needs exactly one).
  const wholePanelPricing = (): StockPricing => {
    const whole = sheets[0];
    const pricing = sheetPricing({ ...whole, material: whole.material || defaultMat }, mergedOptions.stockPricingOverrides, mergedOptions.currency);
    return pricing.mode === 'per_m2' ? { mode: 'per_sheet', value: pricing.value * ((whole.width * whole.height) / 10000) } : pricing;
  };
  const sheetCostLines: SheetCostLine[] = finalPlan.sheets.map((sheet) => sheetCostLine(sheet, sheet.half
    ? { mode: 'per_sheet', value: halfPanelPrice(wholePanelPricing().value) }
    : sheetPricing(sheet, mergedOptions.stockPricingOverrides, mergedOptions.currency)));

  // Edge banding cost: derived from the pieces the packer actually placed
  // (`finalPlan.placedPieces`, one entry per placed unit), never from the
  // requested `pieces[]` multiplied by quantity — a piece left unplaced, or
  // only partially placed, must cost nothing to band for the copies that
  // never made it onto a sheet. Only the sides an artisan actually flagged
  // on the source piece are counted; no full-perimeter fallback.
  const edgeSegments: EdgeSegmentCostLine[] = [];
  for (const placed of finalPlan.placedPieces) {
    const segment = edgeSegmentOf(placed, mergedOptions.edgeBandPricePerM, mergedOptions.currency);
    if (segment) edgeSegments.push(segment);
  }

  // Built once, then handed to computeCostBreakdown *and* returned verbatim
  // as `costingInput` — so any caller that needs to re-verify `costBreakdown`
  // later (see OptimizationResult.costingInput) recomputes from this exact
  // object rather than re-deriving its own formula.
  const costBreakdownInput: CostBreakdownInput = {
    material: { sheets: sheetCostLines, basis: 'measured' },
    edge: { segments: edgeSegments, basis: 'measured' },
    labor:
      mergedOptions.laborPricing && mergedOptions.laborPricing.mode === 'per_meter'
        ? { pricing: mergedOptions.laborPricing, cutLengthM: totalM, basis: 'measured' }
        : mergedOptions.laborPricing && mergedOptions.laborPricing.mode === 'per_sheet'
          ? // One charge per panel the plan actually uses.
            { pricing: mergedOptions.laborPricing, sheetCount: finalPlan.sheets.length, basis: 'measured' }
          : { pricing: mergedOptions.laborPricing ?? DEFAULT_LABOR_PRICING },
  };
  const costBreakdown = computeCostBreakdown(costBreakdownInput);

  return {
    cutMode: '2d', sheetsUsed: finalPlan.sheets.length, sheets: finalPlan.sheets, placedPieces: finalPlan.placedPieces,
    offcuts: finalPlan.sheets.flatMap((sheet) => sheet.offcuts),
    unplacedPieces: finalPlan.unplacedPieces, totalAreaAvailable: totalAvail, totalAreaUsed: totalUsed,
    wastePercentage: wp, totalLinearCutMeters: totalM,
    costBreakdown,
    costingInput: costBreakdownInput,
    materialStats: buildMaterialStats(finalPlan.sheets),
    explanation: {
      chosenGoal: mergedOptions.optimizationPriority,
      activeConstraints: buildActiveConstraints(mergedOptions, finalPlan.sheets.length),
      candidatesEvaluated,
    },
    // Every sheet of a handle-panel plan is a handle sheet, one with pieces
    // without a handle only included: the screen and the PDF draw its profiles.
    ...(handleSheet ? { handleProfileWidth: handleProfileWidthOf(handleSheet) } : {}),
    ...(halfPanel ? { halfPanel } : {}),
  };
}

// Legacy wrapper
export function optimizeCutting(pieces: Piece[], sheet: Sheet, options?: Partial<OptimizationOptions>): OptimizationResult {
  return optimizeCutting2D(pieces, [{ ...sheet, quantity: 1 }], options);
}

export const GuillotinePacker = {
  strategies: PACKING_STRATEGIES,
  filledBandStrategies: FILLED_BAND_STRATEGIES,
  pruneFreeRects,
  chooseBetterPlan,
  withoutRemnantPass,
};
