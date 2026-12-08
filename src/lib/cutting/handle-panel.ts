// Panneau à poignée intégrée (J).
//
// A stock panel whose two sides along its height (x = 0 and x = width) carry a
// moulded J handle. Every piece with a handle cut from it must touch one of
// those two edges with its second measure (width) running along the edge
// (owner, 2026-12-03: the client's sheet draws the handle on a width side), so
// such a piece is always laid turned a quarter. A sheet is laid out as two
// vertical bands: one against each profiled edge, with a free strip between
// them. This module sees the pieces as laid: `height` along the profile.
//
// Pure module: units are cm, no runtime import from binpacking.ts (binpacking
// imports this module, a runtime import back would be a cycle).

import type { EdgeBandingConfig } from './binpacking';
import type { HalfCut } from './half-panel';

export type HandleSide = 'left' | 'right';

/** As laid: height runs along the panel height (the piece's second measure), width across (its first). */
export interface HandleItem { id: string; height: number; width: number }
/**
 * The profiles a sheet carries: both (a whole panel, a half cut across), or the
 * left one only (a half cut along the height, see `handleHalfProfiles`).
 */
export type HandleProfiles = 'both' | 'left';
/** `profiles` absent: both. */
export interface HandleSheetSpec { width: number; height: number; kerf: number; margin: number; profiles?: HandleProfiles }
export interface HandlePlacement { id: string; x: number; y: number; width: number; height: number; side: HandleSide }
export interface HandleRect { x: number; y: number; width: number; height: number }
/** 'vertical' = a saw line parallel to the panel height. */
export interface HandleCut { axis: 'horizontal' | 'vertical'; lengthCm: number }
export interface HandleSheetLayout {
  placements: HandlePlacement[];
  cuts: HandleCut[];
  freeRects: HandleRect[];
  usedArea: number;
}
export interface HandleUnplaced { id: string; reason: 'handle_both_sides' | 'oversize' | 'no_room' }
export interface HandleLayout { sheets: HandleSheetLayout[]; unplaced: HandleUnplaced[] }

const EPS = 1e-6;

/** Width of each handle profile (cm) when the panel does not say, or says something unusable. */
export const DEFAULT_HANDLE_PROFILE_WIDTH_CM = 3;
export const MIN_HANDLE_PROFILE_WIDTH_CM = 0.5;
export const MAX_HANDLE_PROFILE_WIDTH_CM = 10;
/** Width (cm) of the strip drawn on each piece against a handle, on the screen plan and in the PDF. */
export const HANDLE_STRIP_CM = 1.2;

/**
 * A usable profile width for a panel `panelWidth` wide: from 0.5 to 10 cm, and
 * less than half the panel, so the two profiles never meet. The bounds carry a
 * hair of tolerance: 5 mm typed in a form comes back as 0.5 cm.
 */
export function isValidHandleProfileWidth(value: number, panelWidth: number): boolean {
  return (
    Number.isFinite(value) &&
    Number.isFinite(panelWidth) &&
    value >= MIN_HANDLE_PROFILE_WIDTH_CM - 1e-9 &&
    value <= MAX_HANDLE_PROFILE_WIDTH_CM + 1e-9 &&
    value < panelWidth / 2
  );
}

/** The profile width of a J panel, in cm: its own when valid, else the default. */
export function handleProfileWidthOf(sheet: { width: number; handleProfileWidth?: number | null }): number {
  const value = sheet.handleProfileWidth;
  return typeof value === 'number' && isValidHandleProfileWidth(value, sheet.width) ? value : DEFAULT_HANDLE_PROFILE_WIDTH_CM;
}

/**
 * The free rects of a handle sheet, cut back to the zone a piece without a
 * handle may take: never over a profile (x < p or x + width > W - p). A side
 * that reaches a profile is cut at the profile line, the saw taking its kerf on
 * the piece side, so the zone starts at p + kerf and ends at W - p - kerf. A
 * rect clear of both profiles is returned as is; one left empty is dropped.
 * `source` is the rect it came from, `clippedLeft` / `clippedRight` whether
 * that side moved (each costs a rip to free its profile), `clipped` either.
 * With the left profile only (`profiles: 'left'`), the right side is never cut.
 */
export function clipToProfileZone(
  rects: HandleRect[],
  spec: { width: number; profileWidth: number; kerf: number; profiles?: HandleProfiles },
): { rect: HandleRect; source: HandleRect; clipped: boolean; clippedLeft: boolean; clippedRight: boolean }[] {
  const { width, profileWidth: p, kerf } = spec;
  const rightProfile = spec.profiles !== 'left';
  const out: { rect: HandleRect; source: HandleRect; clipped: boolean; clippedLeft: boolean; clippedRight: boolean }[] = [];
  for (const source of rects) {
    let left = source.x;
    let right = source.x + source.width;
    const clippedLeft = left < p - 1e-9;
    const clippedRight = rightProfile && right > width - p + 1e-9;
    if (clippedLeft) left = p + kerf;
    if (clippedRight) right = width - p - kerf;
    if (right - left <= EPS) continue;
    const clipped = clippedLeft || clippedRight;
    out.push({ rect: clipped ? { ...source, x: left, width: right - left } : { ...source }, source, clipped, clippedLeft, clippedRight });
  }
  return out;
}

interface Band {
  width: number;
  items: HandleItem[];
  /** Length used along the height, kerfs between pieces included. */
  used: number;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function buildBands(items: HandleItem[], usableHeight: number, kerf: number): Band[] {
  const sorted = [...items].sort(
    (a, b) => b.width - a.width || b.height - a.height || compareText(a.id, b.id),
  );
  const bands: Band[] = [];
  for (const item of sorted) {
    let best: Band | null = null;
    for (const band of bands) {
      if (band.width < item.width - EPS) continue;
      const needed = band.used + (band.items.length > 0 ? kerf : 0) + item.height;
      if (needed > usableHeight + EPS) continue;
      if (!best) { best = band; continue; }
      const bestEqual = Math.abs(best.width - item.width) <= EPS;
      const equal = Math.abs(band.width - item.width) <= EPS;
      if (bestEqual) continue; // first equal-width band wins
      if (equal || band.width < best.width) best = band;
    }
    if (best) {
      best.used += (best.items.length > 0 ? kerf : 0) + item.height;
      best.items.push(item);
    } else {
      bands.push({ width: item.width, items: [item], used: item.height });
    }
  }
  return bands;
}

interface PlacedBand {
  band: Band;
  side: HandleSide;
  placements: HandlePlacement[];
}

function placeBand(band: Band, side: HandleSide, sheet: HandleSheetSpec): PlacedBand {
  const placements: HandlePlacement[] = [];
  let y = sheet.margin;
  for (const item of band.items) {
    placements.push({
      id: item.id,
      x: side === 'left' ? 0 : sheet.width - item.width,
      y,
      width: item.width,
      height: item.height,
      side,
    });
    y += item.height + sheet.kerf;
  }
  return { band, side, placements };
}

function buildSheet(left: Band, right: Band | null, sheet: HandleSheetSpec): HandleSheetLayout {
  const { width, height, kerf, margin } = sheet;
  const usableHeight = height - 2 * margin;
  const bottom = margin + usableHeight;

  const placed: PlacedBand[] = [placeBand(left, 'left', sheet)];
  if (right) placed.push(placeBand(right, 'right', sheet));

  const wL = left.width;
  const wR = right ? right.width : 0;

  const cuts: HandleCut[] = [];
  const freeRects: HandleRect[] = [];

  // Rips between the bands and the middle strip.
  // One rip at x = wL, and a second at x = width - wR unless the two bands
  // leave only the kerf between them (then the one cut separates both).
  cuts.push({ axis: 'vertical', lengthCm: height });
  if (right && Math.abs(wL + kerf + wR - width) > EPS) {
    cuts.push({ axis: 'vertical', lengthCm: height });
  }
  const stripWidth = width - wL - wR - (right ? 2 : 1) * kerf;
  if (stripWidth > EPS) {
    freeRects.push({ x: wL + kerf, y: margin, width: stripWidth, height: usableHeight });
  }

  // Crosscuts inside each band, and the offcut at its end.
  for (const { band, placements } of placed) {
    const bandX = placements[0].side === 'left' ? 0 : width - band.width;
    for (const p of placements) {
      if (bottom - (p.y + p.height) > EPS) cuts.push({ axis: 'horizontal', lengthCm: band.width });
    }
    const last = placements[placements.length - 1];
    const remaining = bottom - (last.y + last.height);
    if (remaining - kerf > EPS) {
      freeRects.push({ x: bandX, y: last.y + last.height + kerf, width: band.width, height: remaining - kerf });
    }
  }

  // Trim next to each piece narrower than its band, on the inner side.
  for (const { band, side, placements } of placed) {
    for (const p of placements) {
      if (band.width - p.width <= EPS) continue;
      cuts.push({ axis: 'vertical', lengthCm: p.height });
      const trimWidth = band.width - p.width - kerf;
      if (trimWidth > EPS) {
        freeRects.push({
          x: side === 'left' ? p.width + kerf : width - band.width,
          y: p.y,
          width: trimWidth,
          height: p.height,
        });
      }
    }
  }

  const sheetPlacements = placed.flatMap((pb) => pb.placements);
  const usedArea = sheetPlacements.reduce((sum, p) => sum + p.width * p.height, 0);
  return { placements: sheetPlacements, cuts, freeRects, usedArea };
}

export function layoutHandleSheets(
  items: HandleItem[],
  sheet: HandleSheetSpec,
  maxSheets: number,
): HandleLayout {
  const usableHeight = sheet.height - 2 * sheet.margin;
  const unplaced: HandleUnplaced[] = [];
  const fitting: HandleItem[] = [];

  for (const item of items) {
    // The API already refuses such sizes; a piece with none is never laid out.
    const sized = Number.isFinite(item.width) && Number.isFinite(item.height) && item.width > 0 && item.height > 0;
    if (!sized) unplaced.push({ id: item.id, reason: 'no_room' });
    else if (item.width >= sheet.width - EPS) unplaced.push({ id: item.id, reason: 'handle_both_sides' });
    else if (item.height > usableHeight + EPS) unplaced.push({ id: item.id, reason: 'oversize' });
    else fitting.push(item);
  }

  // Widest bands first; Array.sort is stable so creation order breaks ties.
  const free = buildBands(fitting, usableHeight, sheet.kerf)
    .sort((a, b) => b.width - a.width);

  // With the left profile only, a sheet holds one band, against x = 0.
  const sheets: HandleSheetLayout[] = [];
  while (free.length > 0 && sheets.length < maxSheets) {
    const left = free.shift() as Band;
    const rightIndex = sheet.profiles === 'left'
      ? -1
      : free.findIndex((b) => left.width + sheet.kerf + b.width <= sheet.width + EPS);
    const right = rightIndex >= 0 ? free.splice(rightIndex, 1)[0] : null;
    sheets.push(buildSheet(left, right, sheet));
  }

  for (const band of free) {
    for (const item of band.items) unplaced.push({ id: item.id, reason: 'no_room' });
  }

  return { sheets, unplaced };
}

/** The profile width the first version of the plan drew, and what a plan saved before the width existed is drawn with. */
const LEGACY_PLAN_PROFILE_WIDTH_CM = 1.2;

function hasPlanProfileWidth(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Whether plan sheet `sheetIndex` was laid out on a handle panel. Read from the
 * computed plan, never from the panel card, which can be ticked or unticked
 * after the plan was computed. A plan computed on a handle panel carries its
 * profile width, which makes every one of its sheets a handle sheet, even one
 * holding only pieces without a handle. A plan saved before the width existed
 * has none: its handle sheets are the ones with a piece against a handle. The
 * screen plan and the PDF draw the handle profile and its mention from this.
 */
export function isHandlePlanSheet(
  result: {
    handleProfileWidth?: number | null;
    placedPieces: ReadonlyArray<{ sheetIndex: number; handleSide?: HandleSide | null }>;
  },
  sheetIndex: number,
): boolean {
  if (hasPlanProfileWidth(result.handleProfileWidth)) return true;
  return result.placedPieces.some((p) => p.sheetIndex === sheetIndex && !!p.handleSide);
}

/**
 * Which profiles a half panel keeps: a horizontal cut (across the height) leaves
 * both, a vertical cut (along it) leaves only the left one.
 */
export function handleHalfProfiles(cut: HalfCut): 'both' | 'left' {
  return cut === 'vertical' ? 'left' : 'both';
}

/**
 * The profile sides plan sheet `sheetIndex` keeps: none when it is not a handle
 * sheet, only the left one on the half panel cut vertically or on a stock row
 * that keeps a single profile (`handleProfiles` 'left', limited stock), both
 * otherwise.
 */
export function planHandleSides(
  result: {
    handleProfileWidth?: number | null;
    halfPanel?: { sheetIndex: number; cut: string } | null;
    placedPieces: ReadonlyArray<{ sheetIndex: number; handleSide?: HandleSide | null }>;
    sheets?: ReadonlyArray<{ handleProfiles?: string | null }>;
  },
  sheetIndex: number,
): HandleSide[] {
  if (!isHandlePlanSheet(result, sheetIndex)) return [];
  if (result.sheets?.[sheetIndex]?.handleProfiles === 'left') return ['left'];
  if (result.halfPanel?.sheetIndex === sheetIndex && result.halfPanel.cut === 'vertical') return ['left'];
  return ['left', 'right'];
}

/**
 * Whether a saved plan was computed before a handle piece lay with its second
 * measure along the profile: a piece placed against a profile (`handleSide`) and
 * not turned (`rotated` not true). Every handle piece of a plan computed since is
 * turned, so this is the exact mark of the old orientation. Plain plans, plans
 * of pieces without a handle and anything that is not a plan are never outdated.
 * Takes the raw saved value: a history entry can hold a summary or a damaged result.
 */
export function isOutdatedHandlePlan(result: unknown): boolean {
  const placed = (result as { placedPieces?: unknown } | null | undefined)?.placedPieces;
  if (!Array.isArray(placed)) return false;
  return placed.some((p) => !!p && typeof p === 'object' && !!(p as { handleSide?: unknown }).handleSide && (p as { rotated?: unknown }).rotated !== true);
}

/**
 * The width (cm) at which the screen plan and the PDF draw the profiles of a
 * handle sheet: the one the plan was laid out with, else 1.2 (the width drawn
 * before the plan carried one).
 */
export function planProfileWidth(result: { handleProfileWidth?: number | null }): number {
  return hasPlanProfileWidth(result.handleProfileWidth) ? result.handleProfileWidth : LEGACY_PLAN_PROFILE_WIDTH_CM;
}

/**
 * The chants of a piece with a handle on a handle panel, in the piece's own
 * sides. The handle is one of its two width sides (top, bottom): never banded.
 * The other is banded when either was marked, and not when neither was. The
 * height sides (left, right) stay as read.
 *
 * Which width side is the handle: the piece lies turned a quarter clockwise
 * (`rotated`), so on the plan its own bottom is its left side and its own top
 * its right side (`edgeSidesOnPlan` in edge-lines.ts, which the screen plan,
 * the PDF and the WhatsApp picture all draw from). Against the left profile
 * the handle is its bottom, against the right one its top.
 */
export function handleSideEdges(
  edges: EdgeBandingConfig | undefined,
  side: HandleSide,
): EdgeBandingConfig | undefined {
  if (!edges) return undefined;
  const free = !!(edges.top || edges.bottom);
  return side === 'left'
    ? { ...edges, top: free, bottom: false }
    : { ...edges, top: false, bottom: free };
}
