/**
 * Server side of the account panel presets: the table row shape, its mapping
 * to what the atelier reads, and the validation of what a client may store.
 *
 * Shared by `/api/panel-presets` and `/api/panel-presets/[id]`, which may only
 * export route handlers themselves.
 */

import { z } from 'zod';
import { createClient as createAdminClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminConfig } from '@/lib/billing/config';
import { MATERIAL_TYPE_VALUES } from '@/lib/cutting/binpacking';
import { isValidHandleProfileWidth } from '@/lib/cutting/handle-panel';
import { MAX_GEOMETRY, MAX_UNIT_PRICE } from '@/lib/cutting/optimize-schema';
import { PRESET_COLOR_MAX_CHARS, type GrainOrientation } from '@/lib/panel-preset-rules';

/** Enough for any workshop's stock, small enough to keep the dropdown usable. */
export const MAX_PRESETS_PER_USER = 100;
/** One request carries at most this many presets (the device list's own cap). */
export const MAX_PRESETS_PER_REQUEST = 40;

export interface PanelPresetRow {
  id: string;
  user_id: string;
  name: string;
  height: number | string;
  width: number | string;
  material: string;
  color: string | null;
  has_grain: boolean;
  grain_orientation: GrainOrientation | null;
  /** MAD per panel (migration 015); absent when that migration is not applied yet. */
  price_per_sheet?: number | string | null;
  /** Integrated J handle (migration 024); absent when that migration is not applied yet. */
  has_handle_profile?: boolean;
  /** Width of each handle profile, cm (migration 025); NULL: the default, 3. Absent while 025 is not applied. */
  handle_profile_width?: number | string | null;
  created_at?: string;
}

/** What the atelier receives: the client `PanelPreset` shape. */
export interface AccountPanelPreset {
  id: string;
  name: string;
  height: number;
  width: number;
  material: string;
  color?: string;
  hasGrain?: boolean;
  grainOrientation?: GrainOrientation;
  hasHandleProfile?: boolean;
  handleProfileWidth?: number;
  pricePerSheet?: number;
}

/** The columns before migration 015, read while it is not applied yet. */
export const LEGACY_PRESET_COLUMNS = 'id, user_id, name, height, width, material, color, has_grain, grain_orientation, created_at';
/** The columns of migration 015, read while migration 024 is not applied yet. */
export const PRICE_PRESET_COLUMNS = `${LEGACY_PRESET_COLUMNS}, price_per_sheet`;
/** The columns of migration 024, read while migration 025 is not applied yet. */
export const HANDLE_PRESET_COLUMNS = `${PRICE_PRESET_COLUMNS}, has_handle_profile`;
export const PRESET_COLUMNS = `${HANDLE_PRESET_COLUMNS}, handle_profile_width`;

export function toAccountPreset(row: PanelPresetRow): AccountPanelPreset {
  return {
    id: row.id,
    name: row.name,
    // Coerced: a numeric column can come back from PostgREST as a string.
    height: Number(row.height),
    width: Number(row.width),
    material: row.material,
    ...(row.color ? { color: row.color } : {}),
    ...(row.has_handle_profile ? { hasHandleProfile: true } : {}),
    // NUMERIC comes back as a string. Only a J panel has a profile, and an unusable width reads as none.
    ...(row.has_handle_profile &&
    row.handle_profile_width !== null &&
    row.handle_profile_width !== undefined &&
    isValidHandleProfileWidth(Number(row.handle_profile_width), Number(row.width))
      ? { handleProfileWidth: Number(row.handle_profile_width) }
      : {}),
    // A handle panel's grain always runs along its height.
    ...(row.has_grain
      ? { hasGrain: true, grainOrientation: row.grain_orientation === 'horizontal' && !row.has_handle_profile ? 'horizontal' : 'vertical' }
      : {}),
    // NUMERIC comes back from PostgREST as a string.
    ...(row.price_per_sheet !== null && row.price_per_sheet !== undefined && Number.isFinite(Number(row.price_per_sheet))
      ? { pricePerSheet: Number(row.price_per_sheet) }
      : {}),
  };
}

// Same bounds and materials as the optimizer's SheetSchema, so a preset can
// never describe a panel that optimization would then reject.
export const PresetInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  height: z.number().finite().positive().max(MAX_GEOMETRY),
  width: z.number().finite().positive().max(MAX_GEOMETRY),
  material: z.enum(MATERIAL_TYPE_VALUES).optional(),
  color: z.string().max(PRESET_COLOR_MAX_CHARS).nullable().optional(),
  hasGrain: z.boolean().nullable().optional(),
  grainOrientation: z.enum(['vertical', 'horizontal']).nullable().optional(),
  /** Integrated J handle on the two sides along the height. */
  hasHandleProfile: z.boolean().nullable().optional(),
  /** Width of each handle profile, cm; null or absent: 3. Kept on a J panel only. */
  handleProfileWidth: z.number().finite().min(0.5).max(10).nullable().optional(),
  /** MAD per panel; null or absent: the catalog price per m² applies. */
  pricePerSheet: z.number().finite().min(0).max(MAX_UNIT_PRICE).nullable().optional(),
});

/** A panel price as stored: whole cents, like the NUMERIC(12,2) column. */
export function toStoredPrice(value: number): number {
  return Math.round(value * 100) / 100;
}

export type PresetInput = z.infer<typeof PresetInputSchema>;

/** The row to insert: blank colour stored as NULL, direction only when grained. */
export function toPresetRow(userId: string, input: PresetInput): Omit<PanelPresetRow, 'id' | 'created_at'> {
  const color = input.color?.trim().replace(/\s+/g, ' ') || null;
  const hasGrain = input.hasGrain === true;
  const hasHandleProfile = input.hasHandleProfile === true;
  return {
    user_id: userId,
    name: input.name,
    height: input.height,
    width: input.width,
    material: input.material || 'mdf',
    color,
    has_grain: hasGrain,
    // A handle panel's grain always runs along its height.
    grain_orientation: hasGrain ? (input.grainOrientation === 'horizontal' && !hasHandleProfile ? 'horizontal' : 'vertical') : null,
    // Only sent when set, so a save without a price still works before migration 015.
    ...(typeof input.pricePerSheet === 'number' ? { price_per_sheet: toStoredPrice(input.pricePerSheet) } : {}),
    // Only sent when ticked, so a save without it still works before migration 024.
    ...(hasHandleProfile ? { has_handle_profile: true } : {}),
    // Only sent when given on a J panel, so a save without it still works before migration 025.
    ...(hasHandleProfile && typeof input.handleProfileWidth === 'number' && isValidHandleProfileWidth(input.handleProfileWidth, input.width)
      ? { handle_profile_width: input.handleProfileWidth }
      : {}),
  };
}

/**
 * The columns an edit of a whole panel writes: every attribute, the price
 * included (`null` when the edit has none, which takes it off), the handle
 * (`false` when unticked, so unticking is saved) and the profile width (`null`
 * when the edit has none, so clearing it is saved). The id, the owner and the
 * creation date stay as they are.
 */
export function toPresetUpdate(input: PresetInput): Omit<PanelPresetRow, 'id' | 'user_id' | 'created_at'> {
  const { user_id: _owner, ...row } = toPresetRow('', input);
  void _owner;
  return {
    ...row,
    price_per_sheet: typeof input.pricePerSheet === 'number' ? toStoredPrice(input.pricePerSheet) : null,
    has_handle_profile: input.hasHandleProfile === true,
    handle_profile_width: row.handle_profile_width ?? null,
  };
}

/** Writes need the service role; without it the account store is "not ready". */
export function createPresetsDb(): SupabaseClient | null {
  const config = getSupabaseAdminConfig();
  return config ? createAdminClient(config.url, config.serviceRoleKey) : null;
}

/** True when a column does not exist yet (migration 015, 024 or 025 not applied). */
export function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42703' || error.code === 'PGRST204') return true;
  return /column .* does not exist|could not find the .* column/i.test(error.message || '');
}

/**
 * The artisan's presets, oldest first. Before migration 025 the profile width
 * column does not exist, before 024 the handle column either, and before 015
 * the price column: the presets are then read without them rather than lost.
 */
export async function selectUserPresets(db: SupabaseClient, userId: string) {
  const query = (columns: string) =>
    db.from('panel_presets').select(columns).eq('user_id', userId).order('created_at', { ascending: true });
  const first = await query(PRESET_COLUMNS);
  if (!first.error || !isMissingColumnError(first.error)) return first;
  const second = await query(HANDLE_PRESET_COLUMNS);
  if (!second.error || !isMissingColumnError(second.error)) return second;
  const third = await query(PRICE_PRESET_COLUMNS);
  if (!third.error || !isMissingColumnError(third.error)) return third;
  return query(LEGACY_PRESET_COLUMNS);
}

/**
 * Inserts presets and returns them. While migration 025 is not applied, rows
 * without a profile width go in all the same, read back without that column;
 * while 024 is not applied either, rows without the handle go in without it;
 * while 015 is not applied too, they go in without their price. A row with a
 * width needs 025, and a row with the handle needs 024: they fail until then.
 */
export async function insertUserPresets(db: SupabaseClient, rows: Array<Record<string, unknown>>) {
  const insert = (values: Array<Record<string, unknown>>, columns: string) =>
    db.from('panel_presets').insert(values).select(columns);
  const first = await insert(rows, PRESET_COLUMNS);
  if (!first.error || !isMissingColumnError(first.error)) return first;
  // A width has nowhere to go before 025: the insert is refused as it is.
  if (rows.some((row) => row.handle_profile_width !== undefined && row.handle_profile_width !== null)) return first;
  const second = await insert(rows, HANDLE_PRESET_COLUMNS);
  if (!second.error || !isMissingColumnError(second.error)) return second;
  if (!rows.some((row) => row.has_handle_profile)) {
    const third = await insert(rows, PRICE_PRESET_COLUMNS);
    if (!third.error || !isMissingColumnError(third.error)) return third;
  }
  return insert(
    rows.map(({ price_per_sheet: _price, ...row }) => {
      void _price;
      return row;
    }),
    LEGACY_PRESET_COLUMNS,
  );
}

/** True when the table does not exist yet (migration 011 not applied). */
export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  return /schema cache|could not find the table|relation .* does not exist/i.test(error.message || '');
}
