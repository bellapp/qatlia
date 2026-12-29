/**
 * « Modifier à la main » (spec 2026-12-29): a computed plan whose pieces are
 * moved, turned or set aside. What comes out is an `OptimizationResult` like
 * any other, so the screen, the PDF, the DXF, the quote and the price follow.
 *
 * Two rules hold at every step: a panel can always be sawn edge to edge, and a
 * panel nobody touched keeps the very values it was computed with. Pieces are
 * told apart by their number, which never changes.
 *
 * Pure module, no server: moving a piece costs nothing.
 */

import {
  EDGEBANDING_PRESETS,
  bandedLengthM,
  buildMaterialStats,
  buildOffcutId,
  buildOffcutsForSheet,
  buildSheetResult,
  edgePricePerM,
  edgeSegmentOf,
  normalizeMaterialKey,
  panelGrainOf,
  pieceMayTurn,
  sheetCostLine,
  sheetPricing,
  OPTIONS_DEFAULTS,
  type ExpandedPiece,
  type MaterialType,
  type OptimizationOptions,
  type OptimizationResult,
  type Piece,
  type PlacedPiece,
  type Sheet,
  type SheetResult,
} from '@/lib/cutting/binpacking';
import { computeCostBreakdown, type EdgeSegmentCostLine, type SheetCostLine, type StockPricing } from '@/lib/costing';
import { freeZones, type FreeZone } from '@/lib/cutting/free-zones';
import { isCuttable, sawLayout, type PanelRect } from '@/lib/cutting/saw-cuts';
import { stockRowPrice } from '@/lib/cutting/stock-rows';
import { listPieceIdOfPlaced } from '@/lib/plan-locate';

export interface ManualSetup {
  /** The panels the plan was computed with, as sent to the server. */
  sheets: Sheet[];
  options: Partial<OptimizationOptions>;
  /** The piece list on screen. */
  pieces: readonly Piece[];
}

export interface ManualState {
  /** The plan without the pieces set aside; the computed plan itself while nothing differs from it. */
  plan: OptimizationResult;
  /** The pieces waiting beside the panel. Their `sheetIndex` is -1. */
  aside: PlacedPiece[];
  /** For each panel of `plan`, the panel of the computed plan it was; null for a new one. */
  origins: (number | null)[];
}

export interface ManualBoard { setup: ManualSetup; base: OptimizationResult; start: ManualState }

const EPS = 1e-6;
/** The blade the server counts when a panel does not say (see `SheetSchema`). */
const DEFAULT_KERF_CM = 0.3;

const bladeOf = (sheets: readonly Sheet[]) => Math.max(0, sheets[0]?.kerf ?? DEFAULT_KERF_CM);
// The other panels in stock take the main one's blade and margin (`stockForRun`).
const areaIn = (board: Pick<ManualBoard, 'setup'>, size: { width: number; height: number }): PanelRect => {
  const margin = Math.max(0, board.setup.sheets[0]?.margin ?? 0);
  return { x: margin, y: margin, width: size.width - margin * 2, height: size.height - margin * 2 };
};

// ─── Opening ───────────────────────────────────────────────────────

const isPositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** A piece the calculation left out, as it would lie on a panel. */
function waitingUnit(item: ExpandedPiece, pieceNumber: number): PlacedPiece {
  return {
    pieceId: item.id, pieceNumber, name: item.name, baseName: item.baseName, isUnnamed: item.isUnnamed,
    originalHeight: item.originalHeight, originalWidth: item.originalWidth, height: item.height, width: item.width,
    x: 0, y: 0, rotated: false, sheetIndex: -1, material: item.material, color: item.color,
    originalIndex: item.originalIndex, edges: item.edges, grain: item.grain,
  };
}

/**
 * The plan ready to be changed by hand, or null when it cannot be: bars, a J
 * panel, a plan saved before its cuts or its prices were, or one its panels
 * and its blade do not explain. Never throws: a saved plan can hold anything.
 */
export function openManualBoard(base: OptimizationResult | null, setup: ManualSetup): ManualBoard | null {
  if (!base || base.cutMode === '1d' || base.handleProfileWidth !== undefined || setup.sheets.length === 0) return null;
  if (setup.sheets.some((sheet) => sheet.hasHandleProfile)) return null;
  if (!base.costingInput || !Array.isArray(base.sheets) || base.sheets.length === 0) return null;
  const lines = base.costingInput.material?.sheets;
  if (!Array.isArray(lines) || lines.length !== base.sheets.length || lines.some((line) => line.quantity !== 1)) return null;

  const numbers = new Set<number>();
  for (const sheet of base.sheets) {
    if (!Array.isArray(sheet.pieces) || !Array.isArray(sheet.cuts) || !Array.isArray(sheet.offcuts)) return null;
    if (sheet.pieces.length === 0 || !isPositive(sheet.width) || !isPositive(sheet.height)) return null;
    for (const piece of sheet.pieces) {
      if (!Number.isInteger(piece.pieceNumber) || numbers.has(piece.pieceNumber) || piece.handleSide) return null;
      if (!isPositive(piece.width) || !isPositive(piece.height) || !isPositive(piece.originalWidth) || !isPositive(piece.originalHeight)) return null;
      numbers.add(piece.pieceNumber);
    }
    if (!isCuttable(sheet.pieces, bladeOf(setup.sheets))) return null;
  }
  if (numbers.size !== base.placedPieces.length) return null;

  const last = Math.max(...Array.from(numbers));
  const aside = (base.unplacedPieces ?? []).map((item, i) => waitingUnit(item, last + 1 + i));
  return { setup, base, start: { plan: base, aside, origins: base.sheets.map((_, index) => index) } };
}

// ─── Reading a step ────────────────────────────────────────────────

/** A piece, on the panel or waiting. */
export const unitOf = (state: ManualState, pieceNumber: number): PlacedPiece | null => (
  state.plan.placedPieces.find((p) => p.pieceNumber === pieceNumber) ?? state.aside.find((p) => p.pieceNumber === pieceNumber) ?? null
);

/** The panels in stock a piece may be cut from. */
function stockFor(board: ManualBoard, unit: PlacedPiece): { sheet: Sheet; stockIndex: number }[] {
  const { sheets, options } = board.setup;
  const fallback = options.defaultMaterial || 'mdf';
  return sheets
    .map((sheet, stockIndex) => ({ sheet, stockIndex }))
    .filter(({ sheet }) => !options.considerMaterial
      || normalizeMaterialKey(sheet.material || fallback) === normalizeMaterialKey(unit.material || fallback));
}

/** Whether the list lets this piece turn: no grain, no « ne pas tourner ». No when its line is gone from the list. */
export function mayTurnUnit(board: ManualBoard, state: ManualState, pieceNumber: number): boolean {
  const unit = unitOf(state, pieceNumber);
  // The plan itself says a piece follows a grain: that holds whatever its line reads.
  if (!unit || unit.grain) return false;
  const lineId = listPieceIdOfPlaced(unit, board.setup.pieces);
  const line = lineId === null ? undefined : board.setup.pieces.find((piece) => piece.id === lineId);
  if (!line) return false;
  return pieceMayTurn(line, panelGrainOf(stockFor(board, unit).map(({ sheet }) => sheet)), !!board.setup.options.grainDirection);
}

/** The room a piece takes. `turned`: lying the other way than now. */
export const sizeOf = (unit: PlacedPiece, turned: boolean) => (
  turned ? { width: unit.height, height: unit.width } : { width: unit.width, height: unit.height }
);

/** The panels where the piece has another place, with those places. `turned`: lying the other way than now. */
export function placesFor(board: ManualBoard, state: ManualState, pieceNumber: number, turned: boolean): { sheetIndex: number; zones: FreeZone[] }[] {
  const unit = unitOf(state, pieceNumber);
  if (!unit || (turned && !mayTurnUnit(board, state, pieceNumber))) return [];
  const materials = board.setup.options.considerMaterial
    ? new Set(stockFor(board, unit).map(({ sheet }) => normalizeMaterialKey(sheet.material || board.setup.options.defaultMaterial || 'mdf')))
    : null;
  return state.plan.sheets.flatMap((sheet, sheetIndex) => {
    if (materials && !materials.has(normalizeMaterialKey(sheet.material))) return [];
    const own = unit.sheetIndex === sheetIndex && !turned ? unit : null;
    const zones = freeZones(
      sheet.pieces.filter((p) => p.pieceNumber !== pieceNumber), areaIn(board, sheet), bladeOf(board.setup.sheets), sizeOf(unit, turned), own,
    );
    return zones.length > 0 ? [{ sheetIndex, zones }] : [];
  });
}

/** A plan keeps at least one piece, so at least one panel. */
export function canSetAside(state: ManualState, pieceNumber: number): boolean {
  return state.plan.placedPieces.length > 1 && state.plan.placedPieces.some((p) => p.pieceNumber === pieceNumber);
}

/** No piece of the computed plan is left waiting. One the calculation could not place may stay so. */
export function canFinish(board: ManualBoard, state: ManualState): boolean {
  const planned = new Set(board.base.placedPieces.map((p) => p.pieceNumber));
  return !state.aside.some((p) => planned.has(p.pieceNumber));
}

// ─── Changing it ───────────────────────────────────────────────────

interface Panel { sheet: SheetResult; line: SheetCostLine; origin: number | null }

const panelsOf = (state: ManualState): Panel[] => {
  const lines = state.plan.costingInput?.material.sheets ?? [];
  return state.plan.sheets.map((sheet, index) => ({ sheet, line: lines[index], origin: state.origins[index] }));
};

const largestOffcut = (sheet: SheetResult) => sheet.offcuts.reduce((max, o) => Math.max(max, o.width * o.height), 0);

const liesTheSame = (a: PlacedPiece, b: PlacedPiece) => (
  a.pieceNumber === b.pieceNumber && a.rotated === b.rotated && Math.abs(a.width - b.width) < EPS && Math.abs(a.height - b.height) < EPS
  && Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS
);

/** The panel with other pieces: its cuts, its offcuts and its waste again. Null when it could not be sawn. */
function withPieces(board: ManualBoard, panel: Panel, pieces: PlacedPiece[]): Panel | null {
  if (pieces.length === 0) return { ...panel, sheet: { ...panel.sheet, pieces } };
  const computed = panel.origin === null ? null : board.base.sheets[panel.origin];
  // Back where they all were: the computed panel, not another way to saw it.
  if (computed && computed.pieces.length === pieces.length
    && computed.pieces.every((piece) => pieces.some((other) => liesTheSame(piece, other)))) return { ...panel, sheet: computed };

  const { sheet } = panel;
  const { setup } = board;
  const layout = sawLayout(pieces, areaIn(board, sheet), bladeOf(setup.sheets), computed ? largestOffcut(computed) : null);
  if (!layout) return null;
  const usedArea = pieces.reduce((sum, p) => sum + p.width * p.height, 0);
  return {
    ...panel,
    sheet: {
      ...sheet,
      pieces,
      offcuts: buildOffcutsForSheet(layout.offcuts, { ...setup.sheets[0], width: sheet.width, height: sheet.height }, sheet.index, { ...OPTIONS_DEFAULTS, ...setup.options }),
      cuts: layout.cuts.map((cut, i) => ({ id: `sheet${sheet.index}_cut_${i}`, sheetIndex: sheet.index, ...cut })),
      usedArea,
      wasteRate: Math.round((1 - usedArea / (sheet.width * sheet.height)) * 1000) / 10,
    },
  };
}

/** The panel at this position of the plan; itself when it is already there. */
function atPosition(sheet: SheetResult, index: number): SheetResult {
  if (sheet.index === index && sheet.pieces.every((p) => p.sheetIndex === index)) return sheet;
  return {
    ...sheet,
    index,
    pieces: sheet.pieces.map((p) => ({ ...p, sheetIndex: index })),
    offcuts: sheet.offcuts.map((o) => ({ ...o, sheetIndex: index, id: buildOffcutId(index, o.x, o.y, o.width, o.height) })),
    cuts: sheet.cuts.map((cut, i) => ({ ...cut, sheetIndex: index, id: `sheet${index}_cut_${i}` })),
  };
}

/**
 * The banding of the placed pieces, at the prices the computed plan was made
 * with: a plan reopened after a price change does not change price because a
 * piece moved. Today's price only serves a colour that plan did not have.
 */
function edgeSegments(board: ManualBoard, placed: readonly PlacedPiece[]): EdgeSegmentCostLine[] {
  const { base, setup } = board;
  const before = base.costingInput?.edge.segments ?? [];
  const { edgeBandPricePerM, currency } = setup.options;
  const priced = (piece: PlacedPiece, price?: number) => edgeSegmentOf(piece, price, currency) ?? [];
  const planned = new Set(base.placedPieces.map((p) => p.pieceNumber));
  // An older save does not say which banding a length is: it is kept as it is.
  if (before.some((segment) => segment.edgeId === undefined)) {
    return [...before, ...placed.filter((p) => !planned.has(p.pieceNumber)).flatMap((p) => priced(p, edgeBandPricePerM))];
  }
  // A segment is named after the catalog colour, an unknown one after the first.
  const bandingOf = (piece: PlacedPiece) => EDGEBANDING_PRESETS.find((preset) => preset.id === piece.edges?.color)?.id ?? EDGEBANDING_PRESETS[0].id;
  const rates = new Map<string, number>();
  for (const piece of base.placedPieces) {
    // Only a piece with a ticked side says something of a price; one with its own price says only its own.
    const lengthM = bandedLengthM(piece);
    const banding = bandingOf(piece);
    if (!lengthM || piece.edges?.pricePerM !== undefined || rates.has(banding)) continue;
    const segments = before.filter((segment) => segment.edgeId === banding);
    const own = segments.find((segment) => Math.abs(segment.lengthM - lengthM) < EPS) ?? segments[0];
    rates.set(banding, own?.pricePerMeter ?? 0);
  }
  return placed.flatMap((piece) => priced(piece, rates.get(bandingOf(piece)) ?? edgePricePerM(bandingOf(piece), edgeBandPricePerM, currency)));
}

/** The step these panels and waiting pieces make. An empty panel leaves the plan. */
function stepOf(board: ManualBoard, panels: Panel[], aside: PlacedPiece[]): ManualState {
  const { base, start } = board;
  const kept = panels.filter((panel) => panel.sheet.pieces.length > 0);
  const unchanged = kept.length === base.sheets.length && kept.every((panel, i) => panel.sheet === base.sheets[i])
    && aside.length === start.aside.length && aside.every((p) => start.aside.some((q) => q.pieceNumber === p.pieceNumber));
  if (unchanged) return start;

  const sheets = kept.map((panel, index) => atPosition(panel.sheet, index));
  const placedPieces = sheets.flatMap((sheet) => sheet.pieces);
  const placed = new Set(placedPieces.map((p) => p.pieceNumber));
  const totalAreaUsed = sheets.reduce((sum, sheet) => sum + sheet.usedArea, 0);
  const totalAreaAvailable = sheets.reduce((sum, sheet) => sum + sheet.width * sheet.height, 0);
  const totalLinearCutMeters = Math.round(sheets.reduce((sum, sheet) => sum + sheet.cuts.reduce((own, cut) => own + cut.lengthCm, 0), 0) / 10) / 10;

  const before = base.costingInput!;
  const { mode } = before.labor.pricing;
  const costingInput = {
    material: { ...before.material, sheets: kept.map((panel) => panel.line) },
    edge: { ...before.edge, segments: edgeSegments(board, placedPieces) },
    labor: {
      ...before.labor,
      ...(mode === 'per_meter' ? { cutLengthM: totalLinearCutMeters } : {}),
      ...(mode === 'per_sheet' ? { sheetCount: sheets.length } : {}),
    },
  };
  const { halfPanel: _half, ...rest } = base;
  void _half;
  const half = sheets.find((sheet) => sheet.half);
  const plan: OptimizationResult = {
    ...rest,
    sheetsUsed: sheets.length,
    sheets,
    placedPieces,
    offcuts: sheets.flatMap((sheet) => sheet.offcuts),
    // The waiting pieces of the calculation carry the numbers after its own, in its order.
    unplacedPieces: base.unplacedPieces.filter((_, i) => !placed.has(start.aside[i].pieceNumber)),
    totalAreaUsed,
    totalAreaAvailable,
    wastePercentage: totalAreaAvailable > 0 ? Math.round((1 - totalAreaUsed / totalAreaAvailable) * 1000) / 10 : 0,
    totalLinearCutMeters,
    costingInput,
    costBreakdown: computeCostBreakdown(costingInput),
    materialStats: buildMaterialStats(sheets),
    ...(half?.half ? { halfPanel: { sheetIndex: half.index, width: half.width, height: half.height, cut: half.half } } : {}),
    handEdited: true,
  };
  return { plan, aside, origins: kept.map((panel) => panel.origin) };
}

/** The panels without this piece, and the pieces waiting without it. The panel `except` is left as it is: its cuts are looked for once, by the caller. */
function takeOut(board: ManualBoard, state: ManualState, pieceNumber: number, except = -1): { panels: Panel[]; aside: PlacedPiece[] } | null {
  const panels: Panel[] = [];
  const before = panelsOf(state);
  for (let index = 0; index < before.length; index += 1) {
    const panel = before[index];
    const holds = index !== except && panel.sheet.pieces.some((p) => p.pieceNumber === pieceNumber);
    const next = holds ? withPieces(board, panel, panel.sheet.pieces.filter((p) => p.pieceNumber !== pieceNumber)) : panel;
    if (!next) return null;
    panels.push(next);
  }
  return { panels, aside: state.aside.filter((p) => p.pieceNumber !== pieceNumber) };
}

const laidAt = (unit: PlacedPiece, turned: boolean, sheetIndex: number, at: { x: number; y: number }): PlacedPiece => ({
  ...unit, ...sizeOf(unit, turned), rotated: turned ? !unit.rotated : unit.rotated, sheetIndex, x: at.x, y: at.y,
});

/** The piece at this place of a panel. A place that is not free or not allowed changes nothing. */
export function placeAt(board: ManualBoard, state: ManualState, pieceNumber: number, turned: boolean, sheetIndex: number, at: { x: number; y: number }): ManualState {
  const unit = unitOf(state, pieceNumber);
  const target = state.plan.sheets[sheetIndex];
  if (!unit || !target || (turned && !mayTurnUnit(board, state, pieceNumber))) return state;
  const laid = laidAt(unit, turned, sheetIndex, at);
  const area = areaIn(board, target);
  const blade = bladeOf(board.setup.sheets);
  const others = target.pieces.filter((p) => p.pieceNumber !== pieceNumber);
  const isFree = at.x >= area.x - EPS && at.y >= area.y - EPS
    && at.x + laid.width <= area.x + area.width + EPS && at.y + laid.height <= area.y + area.height + EPS
    && others.every((p) => at.x >= p.x + p.width + blade - EPS || p.x >= at.x + laid.width + blade - EPS
      || at.y >= p.y + p.height + blade - EPS || p.y >= at.y + laid.height + blade - EPS);
  if (!isFree) return state;

  const taken = takeOut(board, state, pieceNumber, sheetIndex);
  if (!taken) return state;
  const filled = withPieces(board, panelsOf(state)[sheetIndex], [...others, laid]);
  if (!filled) return state;
  return stepOf(board, taken.panels.map((panel, i) => (i === sheetIndex ? filled : panel)), taken.aside);
}

/** The piece waits beside the panel, as it lay. */
export function setAside(board: ManualBoard, state: ManualState, pieceNumber: number): ManualState {
  const unit = unitOf(state, pieceNumber);
  if (!unit || !canSetAside(state, pieceNumber)) return state;
  const taken = takeOut(board, state, pieceNumber);
  return taken ? stepOf(board, taken.panels, [...taken.aside, { ...unit, sheetIndex: -1 }]) : state;
}

/**
 * The panel « Nouveau panneau » opens for this piece: the main one of its
 * material while the stock has one, then the smallest other size it fits. Null
 * when there is none, or when the piece is already alone on the same panel.
 * `turned` comes back changed when the piece only fits the other way.
 */
export function newPanelFor(board: ManualBoard, state: ManualState, pieceNumber: number, turned: boolean): { stockIndex: number; turned: boolean } | null {
  const unit = unitOf(state, pieceNumber);
  const { options } = board.setup;
  const mayTurn = mayTurnUnit(board, state, pieceNumber);
  if (!unit || options.singleSheetOnly || (turned && !mayTurn)) return null;

  const alone = state.plan.sheets.find((sheet) => sheet.pieces.length === 1 && sheet.pieces[0].pieceNumber === pieceNumber);
  const opened = (stockIndex: number) => state.plan.sheets.filter((sheet) => sheet !== alone && sheet.stockIndex === stockIndex).length;
  const wayIn = (sheet: Sheet): boolean | null => {
    const area = areaIn(board, sheet);
    const fits = (way: boolean) => sizeOf(unit, way).width <= area.width + EPS && sizeOf(unit, way).height <= area.height + EPS;
    if (fits(turned)) return turned;
    return mayTurn && fits(!turned) ? !turned : null;
  };

  const choices = stockFor(board, unit)
    .filter(({ sheet, stockIndex }) => !options.stockLimits || sheet.quantity == null || opened(stockIndex) < sheet.quantity)
    .flatMap(({ sheet, stockIndex }) => {
      const way = wayIn(sheet);
      return way === null ? [] : [{ sheet, stockIndex, turned: way }];
    });
  const area = ({ sheet }: { sheet: Sheet }) => sheet.width * sheet.height;
  const chosen = choices.find(({ sheet }) => !sheet.stockRow) ?? [...choices].sort((a, b) => area(a) - area(b))[0];
  if (!chosen || (alone && alone.width === chosen.sheet.width && alone.height === chosen.sheet.height)) return null;
  return { stockIndex: chosen.stockIndex, turned: chosen.turned };
}

/** What a new panel costs: what the plan already pays for the same one, else today's price. */
function priceOf(board: ManualBoard, stockIndex: number): StockPricing {
  const { sheets, options } = board.setup;
  const lines = board.base.costingInput!.material.sheets;
  const asPaid = (sheet: Sheet) => lines.find((line, i) => !line.half && line.widthCm === sheet.width && line.heightCm === sheet.height
    && (line.stockRow === true) === (sheet.stockRow === true)
    && normalizeMaterialKey(board.base.sheets[i].material) === normalizeMaterialKey(sheet.material || options.defaultMaterial || 'mdf'))?.pricing;
  const sheet = sheets[stockIndex];
  const paid = asPaid(sheet);
  if (paid) return paid;
  if (!sheet.stockRow) return sheetPricing({ ...sheet, material: sheet.material || options.defaultMaterial }, options.stockPricingOverrides, options.currency);
  const main = sheets.find((other) => !other.stockRow) ?? sheet;
  const mainPrice = asPaid(main) ?? sheetPricing(main, options.stockPricingOverrides, options.currency);
  return { mode: 'per_sheet', value: stockRowPrice(mainPrice.mode === 'per_m2' ? mainPrice.value * ((main.width * main.height) / 10000) : mainPrice.value, main, sheet) };
}

/** The piece in the corner of a panel opened for it, after the others. */
export function placeOnNewPanel(board: ManualBoard, state: ManualState, pieceNumber: number, turned: boolean): ManualState {
  const unit = unitOf(state, pieceNumber);
  const chosen = newPanelFor(board, state, pieceNumber, turned);
  const taken = unit && chosen ? takeOut(board, state, pieceNumber) : null;
  if (!unit || !chosen || !taken) return state;

  const { setup } = board;
  const { half: _half, ...stock } = setup.sheets[chosen.stockIndex];
  void _half;
  const index = taken.panels.length;
  const pricing = priceOf(board, chosen.stockIndex);
  // A stock row says its price, worked out from the main panel (as the engine does).
  const sheet = stock.stockRow ? { ...stock, pricePerSheet: pricing.value } : stock;
  const empty: SheetResult = {
    ...buildSheetResult(sheet, index, (setup.options.defaultMaterial || 'mdf') as MaterialType, [], 0, [], { ...OPTIONS_DEFAULTS, ...setup.options }, []),
    ...(setup.options.stockLimits ? { stockIndex: chosen.stockIndex } : {}),
    ...(stock.stockRow ? { stockRow: true } : {}),
  };
  const area = areaIn(board, stock);
  const filled = withPieces(board, { sheet: empty, line: sheetCostLine(empty, pricing), origin: null }, [laidAt(unit, chosen.turned, index, area)]);
  return filled ? stepOf(board, [...taken.panels, filled], taken.aside) : state;
}
