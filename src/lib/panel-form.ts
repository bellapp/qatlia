/**
 * The form of the panel page (« Configuration des panneaux »): what the
 * artisan types, in their display unit, and the panel it gives.
 *
 * The bounds are the account store's (PresetInputSchema in
 * panel-presets-store.ts): a panel accepted here is one the store accepts and
 * the optimizer can cut. Pure module, no browser access.
 */
import { MATERIAL_TYPE_VALUES, type MaterialType } from '@/lib/cutting/binpacking';
import { MAX_HANDLE_PROFILE_WIDTH_CM, MIN_HANDLE_PROFILE_WIDTH_CM, isValidHandleProfileWidth } from '@/lib/cutting/handle-panel';
import { MAX_GEOMETRY } from '@/lib/cutting/optimize-schema';
import { PRESET_COLOR_MAX_CHARS, type GrainOrientation } from '@/lib/panel-preset-rules';
import { PANEL_CATALOG } from '@/lib/panel-catalog';
import { isPanelPrice, type NewPanelPreset, type PanelPreset } from '@/lib/panel-presets';
import { fromCanonicalCm, parseDisplayInputToCanonical, type DisplayUnit } from '@/lib/units';

export const PANEL_NAME_MAX_CHARS = 80;

/**
 * The stock materials offered when choosing a panel, in the atelier and on the
 * panel page. These are the stable `MaterialType` payload values: the optimizer,
 * `/api/optimize` and every saved project carry them verbatim; only their
 * labels come from the catalog.
 */
export const STOCK_MATERIAL_VALUES: readonly MaterialType[] = ['mdf', 'melamine', 'aluminium', 'verre', 'contreplaques'];

export interface PanelFormValues {
  name: string;
  height: string;
  width: string;
  material: string;
  color: string;
  hasGrain: boolean;
  grainOrientation: GrainOrientation;
  /** The panel has the integrated J handle on its two sides along the height. */
  hasHandleProfile: boolean;
  /** Width of each handle profile, as typed in the form unit; '' = the default (3 cm). Read on a J panel only. */
  handleProfileWidth: string;
  price: string;
}

export type PanelFormError = 'name' | 'height' | 'width' | 'handleProfileWidth' | 'price';

export const EMPTY_PANEL_FORM: PanelFormValues = {
  name: '',
  height: '',
  width: '',
  material: 'mdf',
  color: '',
  hasGrain: false,
  grainOrientation: 'vertical',
  hasHandleProfile: false,
  handleProfileWidth: '',
  price: '',
};

/** The bounds of a profile width, in the display unit (0.5 to 10 cm is 5 to 100 mm). */
export function handleProfileWidthBounds(unit: DisplayUnit): { min: number; max: number } {
  return { min: fromCanonicalCm(MIN_HANDLE_PROFILE_WIDTH_CM, unit), max: fromCanonicalCm(MAX_HANDLE_PROFILE_WIDTH_CM, unit) };
}

/**
 * The values of `atelier.stock.handleProfileWidthError`: its bounds in the
 * display unit, each written by `format` (the locale's number formatter).
 */
export function handleProfileWidthErrorParams(
  unit: DisplayUnit,
  format: (value: number) => string,
): { min: string; max: string; unit: DisplayUnit } {
  const { min, max } = handleProfileWidthBounds(unit);
  return { min: format(min), max: format(max), unit };
}

/** A number typed by hand: a decimal comma reads as a decimal point. */
const typed = (value: string) => value.trim().replace(',', '.');

/** A saved panel, as the form shows it in `unit`. */
export function panelToForm(preset: PanelPreset, unit: DisplayUnit): PanelFormValues {
  return {
    name: preset.name,
    height: String(fromCanonicalCm(preset.height, unit)),
    width: String(fromCanonicalCm(preset.width, unit)),
    material: preset.material || 'mdf',
    color: preset.color ?? '',
    hasGrain: preset.hasGrain === true,
    // A handle panel's grain always runs along its height.
    grainOrientation: preset.grainOrientation === 'horizontal' && preset.hasHandleProfile !== true ? 'horizontal' : 'vertical',
    hasHandleProfile: preset.hasHandleProfile === true,
    handleProfileWidth:
      preset.hasHandleProfile === true && typeof preset.handleProfileWidth === 'number'
        ? String(fromCanonicalCm(preset.handleProfileWidth, unit))
        : '',
    price: isPanelPrice(preset.pricePerSheet) ? String(preset.pricePerSheet) : '',
  };
}

function dimension(value: string, unit: DisplayUnit): number | null {
  const cm = parseDisplayInputToCanonical(typed(value), unit);
  return cm !== null && cm > 0 && cm <= MAX_GEOMETRY ? cm : null;
}

/** Dimensions typed in `unit` come back in canonical cm; a blank price is no price. */
export function parsePanelForm(
  values: PanelFormValues,
  unit: DisplayUnit
): { ok: true; preset: NewPanelPreset } | { ok: false; errors: PanelFormError[] } {
  const errors: PanelFormError[] = [];
  const name = values.name.trim();
  if (!name || name.length > PANEL_NAME_MAX_CHARS) errors.push('name');
  const height = dimension(values.height, unit);
  if (height === null) errors.push('height');
  const width = dimension(values.width, unit);
  if (width === null) errors.push('width');
  // Typed in the form unit like the sizes; blank is the default. Ignored unless the J box is ticked.
  const profileText = typed(values.handleProfileWidth ?? '');
  let handleProfileWidth: number | null = null;
  if (values.hasHandleProfile && profileText !== '') {
    const cm = parseDisplayInputToCanonical(profileText, unit);
    // Once the panel width is wrong too, that field already carries the error.
    if (cm === null || (width !== null && !isValidHandleProfileWidth(cm, width))) errors.push('handleProfileWidth');
    else handleProfileWidth = cm;
  }
  const priceText = typed(values.price);
  const price = priceText === '' ? null : Number(priceText);
  if (price !== null && !isPanelPrice(price)) errors.push('price');
  if (errors.length > 0 || height === null || width === null) return { ok: false, errors };

  const color = values.color.trim().replace(/\s+/g, ' ').slice(0, PRESET_COLOR_MAX_CHARS);
  const material = (MATERIAL_TYPE_VALUES as readonly string[]).includes(values.material) ? values.material : 'mdf';
  return {
    ok: true,
    preset: {
      name,
      height,
      width,
      material,
      ...(color ? { color } : {}),
      ...(values.hasHandleProfile ? { hasHandleProfile: true } : {}),
      ...(handleProfileWidth !== null ? { handleProfileWidth } : {}),
      // A handle panel's grain always runs along its height.
      ...(values.hasGrain
        ? { hasGrain: true, grainOrientation: values.hasHandleProfile ? 'vertical' : values.grainOrientation }
        : {}),
      ...(price !== null ? { pricePerSheet: price } : {}),
    },
  };
}

/**
 * The add form after a catalogue panel is clicked: all of it (size, material,
 * colour, grain, price), and its name while the artisan has not typed one (a
 * name another catalogue panel put there is replaced too, never one the
 * artisan typed).
 */
export function applyShortcut(values: PanelFormValues, preset: PanelPreset, unit: DisplayUnit): PanelFormValues {
  const name = values.name.trim();
  const nameIsOurs = name === '' || PANEL_CATALOG.some((panel) => panel.name === name);
  return { ...panelToForm(preset, unit), name: nameIsOurs ? preset.name : values.name };
}
