'use client';

import { useState, type FormEvent } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { materialLabelKey } from '@/i18n/domain';
import type { TranslationKey } from '@/i18n';
import { DEFAULT_HANDLE_PROFILE_WIDTH_CM } from '@/lib/cutting/handle-panel';
import {
  PANEL_NAME_MAX_CHARS,
  STOCK_MATERIAL_VALUES,
  applyShortcut,
  handleProfileWidthErrorParams,
  parsePanelForm,
  type PanelFormError,
  type PanelFormValues,
} from '@/lib/panel-form';
import { PRESET_COLOR_MAX_CHARS, isLyingHandlePanel } from '@/lib/panel-preset-rules';
import type { NewPanelPreset, PanelPreset } from '@/lib/panel-presets';
import { fromCanonicalCm, parseDisplayInputToCanonical, type DisplayUnit } from '@/lib/units';

interface PanelFormProps {
  /** Prefix of the field ids, unique on the page (two forms can be open). */
  idPrefix: string;
  initial: PanelFormValues;
  unit: DisplayUnit;
  submitLabel: string;
  busy: boolean;
  /** A refusal from the list (duplicate, limit, failure), said under the form. */
  error: string | null;
  onSubmit(preset: NewPanelPreset): void;
  onCancel?: () => void;
  /** Catalogue panels offered as shortcuts: a click fills the form with one. */
  shortcuts?: readonly PanelPreset[];
}

const ERROR_KEYS: Record<PanelFormError, TranslationKey> = {
  name: 'panelsPage.errorName',
  height: 'panelsPage.errorHeight',
  width: 'panelsPage.errorWidth',
  handleProfileWidth: 'atelier.stock.handleProfileWidthError',
  price: 'panelsPage.errorPrice',
};

const FIELD = 'w-full min-h-10 px-3 rounded-lg bg-studio-field border text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-brand-500/60 focus:ring-1 focus:ring-brand-500/30';
const LABEL = 'block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5';

/** Adding or editing a panel of the artisan's list. */
export function PanelForm({ idPrefix, initial, unit, submitLabel, busy, error, onSubmit, onCancel, shortcuts }: PanelFormProps) {
  const { t, n } = useLocale();
  const [values, setValues] = useState<PanelFormValues>(initial);
  const [errors, setErrors] = useState<PanelFormError[]>([]);
  const set = <K extends keyof PanelFormValues>(key: K, value: PanelFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => current.filter((field) => field !== key));
  };
  const id = (field: string) => `${idPrefix}-${field}`;
  const invalid = (field: PanelFormError) => errors.includes(field);
  const border = (field: PanelFormError) => (invalid(field) ? 'border-red-500' : 'border-studio-border');
  // A panel saved with a material the stock list no longer offers keeps it.
  const materials: readonly string[] = STOCK_MATERIAL_VALUES.includes(values.material as (typeof STOCK_MATERIAL_VALUES)[number])
    ? STOCK_MATERIAL_VALUES
    : [...STOCK_MATERIAL_VALUES, values.material];

  // The size as typed (a decimal comma reads as a point), to tell a handle panel lying down.
  const typedCm = (value: string) => parseDisplayInputToCanonical(value.trim().replace(',', '.'), unit);
  const typedHeight = typedCm(values.height);
  const typedWidth = typedCm(values.width);
  const handleLying =
    typedHeight !== null && typedWidth !== null &&
    isLyingHandlePanel({ height: typedHeight, width: typedWidth, hasHandleProfile: values.hasHandleProfile });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parsePanelForm(values, unit);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    onSubmit(parsed.preset);
  };

  const fieldError = (field: PanelFormError) =>
    invalid(field) ? <p id={id(`${field}-error`)} className="mt-1 text-[11px] font-semibold text-red-600 dark:text-red-400">{t(ERROR_KEYS[field], field === 'handleProfileWidth' ? handleProfileWidthErrorParams(unit, n) : undefined)}</p> : null;

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {shortcuts && shortcuts.length > 0 ? (
        <div className="space-y-2">
          <p className={LABEL}>{t('panelsPage.standardSizes')}</p>
          <div className="flex flex-wrap gap-1.5">
            {shortcuts.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-label={t('panelsPage.standardSizeAria', { name: preset.name })}
                onClick={() => {
                  setValues((current) => applyShortcut(current, preset, unit));
                  setErrors((current) => current.filter((field) => field !== 'height' && field !== 'width' && field !== 'name'));
                }}
                className="min-h-10 px-3 rounded-full border border-studio-border bg-studio-panel hover:border-brand-500/50 hover:bg-brand-400/10 text-[11px] font-bold text-slate-700 dark:text-slate-300 transition-colors"
              >
                <span dir="auto">{preset.name}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div>
        <label htmlFor={id('name')} className={LABEL}>{t('atelier.stock.panelNameLabel')}</label>
        <input
          id={id('name')}
          type="text"
          dir="auto"
          value={values.name}
          maxLength={PANEL_NAME_MAX_CHARS}
          placeholder={t('atelier.stock.panelNamePlaceholder')}
          aria-invalid={invalid('name') || undefined}
          aria-describedby={invalid('name') ? id('name-error') : undefined}
          onChange={(e) => set('name', e.target.value)}
          className={`${FIELD} ${border('name')}`}
        />
        {fieldError('name')}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {(['height', 'width'] as const).map((field) => (
          <div key={field} className="min-w-0">
            <label htmlFor={id(field)} className={LABEL}>
              {t(field === 'height' ? 'atelier.stock.heightLabel' : 'atelier.stock.widthLabel', { unit })}
            </label>
            <input
              id={id(field)}
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={values[field]}
              aria-invalid={invalid(field) || undefined}
              aria-describedby={invalid(field) ? id(`${field}-error`) : undefined}
              onChange={(e) => set(field, e.target.value)}
              className={`${FIELD} ${border(field)} font-mono font-bold`}
            />
            {fieldError(field)}
          </div>
        ))}
      </div>

      <div>
        <label htmlFor={id('material')} className={LABEL}>{t('atelier.stock.materialLabel')}</label>
        <select
          id={id('material')}
          value={values.material}
          onChange={(e) => set('material', e.target.value)}
          className={`${FIELD} border-studio-border [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-slate-900 dark:[&>option]:text-slate-100`}
        >
          {materials.map((material) => (
            <option key={material} value={material}>{t(materialLabelKey(material))}</option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={id('color')} className={LABEL}>{t('atelier.stock.presetColorLabel')}</label>
        <input
          id={id('color')}
          type="text"
          dir="auto"
          value={values.color}
          maxLength={PRESET_COLOR_MAX_CHARS}
          placeholder={t('atelier.stock.presetColorPlaceholder')}
          onChange={(e) => set('color', e.target.value)}
          className={`${FIELD} border-studio-border`}
        />
      </div>

      <div className="space-y-2">
        <div className="flex min-h-10 items-center gap-2.5">
          <input
            id={id('grain')}
            type="checkbox"
            checked={values.hasGrain}
            onChange={(e) => set('hasGrain', e.target.checked)}
            className="w-4 h-4 accent-brand-500"
          />
          <label htmlFor={id('grain')} className="text-sm text-slate-800 dark:text-slate-200">{t('atelier.stock.grainToggle')}</label>
        </div>
        {values.hasGrain ? (
          <fieldset className="space-y-1.5">
            <legend className={LABEL}>{t('panelsPage.grainDirectionLabel')}</legend>
            <div className="flex flex-wrap gap-4">
              {(['vertical', 'horizontal'] as const).map((orientation) => (
                <div key={orientation} className="flex min-h-10 items-center gap-2">
                  <input
                    id={id(`grain-${orientation}`)}
                    type="radio"
                    name={id('grain-orientation')}
                    checked={values.grainOrientation === orientation}
                    onChange={() => set('grainOrientation', orientation)}
                    // A handle panel's grain always runs along its height.
                    disabled={orientation === 'horizontal' && values.hasHandleProfile}
                    className="w-4 h-4 accent-brand-500 disabled:opacity-50"
                  />
                  <label
                    htmlFor={id(`grain-${orientation}`)}
                    className={`text-sm text-slate-800 dark:text-slate-200 ${orientation === 'horizontal' && values.hasHandleProfile ? 'opacity-50' : ''}`}
                  >
                    {t(orientation === 'horizontal' ? 'atelier.stock.grainHorizontal' : 'atelier.stock.grainVertical')}
                  </label>
                </div>
              ))}
            </div>
          </fieldset>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex min-h-10 items-center gap-2.5">
          <input
            id={id('handle')}
            type="checkbox"
            checked={values.hasHandleProfile}
            aria-describedby={handleLying ? id('handle-lying') : undefined}
            onChange={(e) => {
              const checked = e.target.checked;
              // Ticked, the grain (if any) goes back along the height.
              setValues((current) => ({
                ...current,
                hasHandleProfile: checked,
                grainOrientation: checked ? 'vertical' : current.grainOrientation,
              }));
            }}
            className="w-4 h-4 accent-brand-500"
          />
          <label htmlFor={id('handle')} className="text-sm text-slate-800 dark:text-slate-200">{t('atelier.stock.handleToggle')}</label>
        </div>
        {handleLying ? (
          <p id={id('handle-lying')} role="status" className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">{t('atelier.stock.handleLying')}</p>
        ) : null}
        {values.hasHandleProfile ? (
          <div className="max-w-[10rem]">
            <label htmlFor={id('handle-width')} className={LABEL}>{t('atelier.stock.handleProfileWidth', { unit })}</label>
            <input
              id={id('handle-width')}
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={values.handleProfileWidth}
              placeholder={String(fromCanonicalCm(DEFAULT_HANDLE_PROFILE_WIDTH_CM, unit))}
              aria-invalid={invalid('handleProfileWidth') || undefined}
              aria-describedby={invalid('handleProfileWidth') ? id('handleProfileWidth-error') : undefined}
              onChange={(e) => set('handleProfileWidth', e.target.value)}
              className={`${FIELD} ${border('handleProfileWidth')} font-mono font-bold placeholder:font-sans placeholder:font-normal`}
            />
            {fieldError('handleProfileWidth')}
          </div>
        ) : null}
      </div>

      <div>
        <label htmlFor={id('price')} className={LABEL}>{t('atelier.stock.panelPriceLabel')}</label>
        <input
          id={id('price')}
          type="text"
          inputMode="decimal"
          dir="ltr"
          value={values.price}
          placeholder={t('panelsPage.pricePlaceholder')}
          aria-invalid={invalid('price') || undefined}
          aria-describedby={invalid('price') ? id('price-error') : undefined}
          onChange={(e) => set('price', e.target.value)}
          className={`${FIELD} ${border('price')} font-mono font-bold placeholder:font-sans placeholder:font-normal`}
        />
        {fieldError('price')}
      </div>

      {error ? (
        <p role="alert" className="text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-11 items-center justify-center px-4 rounded-xl bg-brand-400 hover:bg-brand-500 text-slate-950 text-sm font-extrabold transition-colors disabled:opacity-60 disabled:cursor-wait"
        >
          {submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-11 items-center px-4 rounded-xl border border-studio-border bg-studio-panel hover:bg-studio-field text-sm font-bold text-slate-700 dark:text-slate-300 transition-colors"
          >
            {t('panelsPage.cancel')}
          </button>
        ) : null}
      </div>
    </form>
  );
}
