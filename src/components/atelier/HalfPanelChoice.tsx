'use client';

import React from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { HALF_CUTS, halfPanelSize, type HalfCut } from '@/lib/cutting/half-panel';
import { formatDisplayValue, type DisplayUnit } from '@/lib/units';
import { halfIconGeometry } from './half-icon-geometry';

interface HalfPanelChoiceProps {
  /** The panel of the atelier card (sizes in cm, kerf in cm). */
  sheet: { width: number; height: number; kerf?: number; hasHandleProfile?: boolean };
  /** The way the last panel is halved; absent when the box is unticked. */
  value: HalfCut | undefined;
  /** Unticked: `undefined`, so the caller removes the option. */
  onChange: (value: HalfCut | undefined) => void;
  displayUnit: DisplayUnit;
}

/**
 * The panel (standing up; a J handle panel as typed, with its profile bands),
 * the saw line dashed across it, the half that is kept filled.
 * Geometry: never mirrored in a right-to-left page.
 */
function HalfIcon({ sheet, cut }: { sheet: HalfPanelChoiceProps['sheet']; cut: HalfCut }) {
  const geometry = halfIconGeometry(sheet, cut);
  const { width, height, inset, kept, saw } = geometry;
  const innerWidth = width - 2 * inset;
  const innerHeight = height - 2 * inset;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="block shrink-0"
    >
      <rect {...kept} fill="currentColor" fillOpacity={0.35} />
      {geometry.bands.map((band) => (
        <rect key={band.x} {...band} fill="currentColor" fillOpacity={0.85} />
      ))}
      <rect x={inset} y={inset} width={innerWidth} height={innerHeight} fill="none" stroke="currentColor" strokeWidth={1.25} />
      <line {...saw} stroke="currentColor" strokeWidth={1.25} strokeDasharray="2 2" />
    </svg>
  );
}

/**
 * « Débitage avec demi-panneau »: the box, and under it once ticked the two
 * directions, each with its icon and the size of the half in the chosen unit.
 */
export function HalfPanelChoice({ sheet, value, onChange, displayUnit }: HalfPanelChoiceProps) {
  const { t } = useLocale();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-3 -mt-1">
      <label className="flex items-center gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={value !== undefined}
          onChange={(e) => onChange(e.target.checked ? 'vertical' : undefined)}
          aria-label={t('atelier.stock.halfToggleAria')}
          className="rounded text-brand-500 bg-studio-field border-studio-border-hover w-3.5 h-3.5"
        />
        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">{t('atelier.stock.halfToggle')}</span>
      </label>
      {value !== undefined && (
        <div role="group" aria-label={t('atelier.stock.halfCutAria')} className="flex items-stretch gap-0.5 p-0.5 rounded-lg bg-studio-field border border-studio-border">
          {HALF_CUTS.map((cut) => {
            const label = t(cut === 'vertical' ? 'atelier.stock.halfVertical' : 'atelier.stock.halfHorizontal');
            const size = halfPanelSize(sheet, cut);
            return (
              <button
                key={cut}
                type="button"
                onClick={() => onChange(cut)}
                aria-pressed={value === cut}
                aria-label={label}
                title={label}
                className={`flex flex-col items-center gap-1 px-2.5 py-1.5 rounded-md text-[10px] font-bold transition-all ${value === cut ? 'bg-brand-400 text-slate-950' : 'text-slate-500 hover:text-slate-300'}`}
              >
                <HalfIcon sheet={sheet} cut={cut} />
                <span dir="ltr" className="font-mono tabular-nums">
                  {formatDisplayValue(size.height, displayUnit)} × {formatDisplayValue(size.width, displayUnit)}
                </span>
                {sheet.hasHandleProfile && (
                  <span className="text-[10px] font-semibold">
                    {t(cut === 'horizontal' ? 'atelier.stock.halfTwoHandles' : 'atelier.stock.halfOneHandle')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
