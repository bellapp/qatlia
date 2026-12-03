/**
 * What makes two saved stock panels "the same panel".
 *
 * An artisan stocks several boards of one size: white and walnut MDF at
 * 244 × 122, a grained and a plain one, MDF and plywood. They are all
 * distinct panels. A preset is a duplicate only when every physical attribute
 * matches: dimensions, material, colour/décor, grain (with its direction), the
 * integrated J handle and, on a J panel, the width of its profiles.
 * The name is ignored, because a renamed copy is still the same board.
 *
 * Pure module, no 'use client': shared by the atelier (device presets) and
 * `/api/panel-presets` (account presets), so both refuse the same duplicates.
 */

import { handleProfileWidthOf } from '@/lib/cutting/handle-panel';

export type GrainOrientation = 'vertical' | 'horizontal';

export interface PanelPresetAttributes {
  /** Canonical cm, same convention as the rest of the geometry state. */
  height: number;
  width: number;
  material?: string | null;
  /** Free-text colour or décor (« Blanc », « Noyer »…). */
  color?: string | null;
  hasGrain?: boolean | null;
  grainOrientation?: GrainOrientation | null;
  /** The two sides along the height carry a moulded J handle (panneau à poignée intégrée). */
  hasHandleProfile?: boolean | null;
  /** Width of each handle profile, cm; only on a J panel. Absent or unusable: 3. */
  handleProfileWidth?: number | null;
}

export const PRESET_COLOR_MAX_CHARS = 60;

/** Trimmed colour, compared case-insensitively; blank means "no colour". */
export function normalizePresetColor(color: string | null | undefined): string {
  return typeof color === 'string' ? color.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

/**
 * The grain a preset actually carries: a direction only when it is grained.
 * A handle panel's grain always runs along its height, whatever was saved.
 */
export function presetGrainKey(preset: Pick<PanelPresetAttributes, 'hasGrain' | 'grainOrientation' | 'hasHandleProfile'>): string {
  if (!preset.hasGrain) return 'none';
  if (preset.hasHandleProfile) return 'vertical';
  return preset.grainOrientation === 'horizontal' ? 'horizontal' : 'vertical';
}

/**
 * A handle panel stored lying down: the handle sides run along the height, so
 * a panel wider than tall has them on the wrong edges.
 */
export function isLyingHandlePanel(p: { height: number; width: number; hasHandleProfile?: boolean | null }): boolean {
  return p.hasHandleProfile === true && p.width > p.height;
}

export function isSamePanel(a: PanelPresetAttributes, b: PanelPresetAttributes): boolean {
  return (
    Math.abs(a.height - b.height) < 1e-6 &&
    Math.abs(a.width - b.width) < 1e-6 &&
    (a.material || 'mdf').toLowerCase() === (b.material || 'mdf').toLowerCase() &&
    normalizePresetColor(a.color) === normalizePresetColor(b.color) &&
    presetGrainKey(a) === presetGrainKey(b) &&
    !!a.hasHandleProfile === !!b.hasHandleProfile &&
    // Two J panels with profiles of different widths are two panels (absent = 3).
    (!a.hasHandleProfile || Math.abs(handleProfileWidthOf(a) - handleProfileWidthOf(b)) < 1e-6)
  );
}

/** The already-saved preset this one would duplicate, if any. */
export function findDuplicatePreset<T extends PanelPresetAttributes>(
  preset: PanelPresetAttributes,
  saved: readonly T[],
): T | undefined {
  return saved.find((candidate) => isSamePanel(candidate, preset));
}

/** Highest panel price the account store keeps (same bound as isPanelPrice). */
const MAX_PANEL_PRICE = 1_000_000;

/**
 * The new price of the saved panel in use, when the panel page gave it one
 * the panel in use does not have; null otherwise. The atelier offers it, and
 * the artisan decides: a price they typed on purpose is never replaced alone.
 */
export function savedPriceChange(
  inUse: PanelPresetAttributes & { pricePerSheet?: number | null },
  saved: readonly (PanelPresetAttributes & { name: string; pricePerSheet?: unknown })[],
): { name: string; price: number } | null {
  const panel = findDuplicatePreset(inUse, saved);
  const price = panel?.pricePerSheet;
  if (!panel || typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > MAX_PANEL_PRICE) return null;
  return price === inUse.pricePerSheet ? null : { name: panel.name, price };
}
