'use client';

import React from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { HALF_CUTS, halfPanelSize, type HalfCut } from '@/lib/cutting/half-panel';
import { formatDisplayValue, type DisplayUnit } from '@/lib/units';

interface HalfPanelChoiceProps {
  /** The panel of the atelier card (sizes in cm, kerf in cm). */
  sheet: { width: number; height: number; kerf?: number };
  /** The way the last panel is halved; absent when the box is unticked. */
  value: HalfCut | undefined;
  /** Unticked: `undefined`, so the caller removes the option. */
  onChange: (value: HalfCut | undefined) => void;
  displayUnit: DisplayUnit;
}

/** Height of the direction icons, in px. Their width follows the panel. */
const ICON_HEIGHT = 28;

/**
 * The panel standing up (long side as height), the saw line dashed across it,
 * the half that is kept filled. Geometry: never mirrored in a right-to-left page.
 */
function HalfIcon({ sheet, cut }: { sheet: { width: number; height: number }; cut: HalfCut }) {
  const standingWidth = Math.min(sheet.width, sheet.height);
  const standingHeight = Math.max(sheet.width, sheet.height);
  const ratio = standingHeight > 0 ? standingWidth / standingHeight : 1;
  const width = Math.max(10, Math.round(ICON_HEIGHT * ratio));
  const height = ICON_HEIGHT;
  const inset = 1;
  const innerWidth = width - 2 * inset;
  const innerHeight = height - 2 * inset;
  const kept = cut === 'vertical'
    ? { x: inset, y: inset, width: innerWidth / 2, height: innerHeight }
    : { x: inset, y: inset, width: innerWidth, height: innerHeight / 2 };
  const saw = cut === 'vertical'
    ? { x1: width / 2, y1: inset, x2: width / 2, y2: height - inset }
    : { x1: inset, y1: height / 2, x2: width - inset, y2: height / 2 };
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
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
