'use client';

import React from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { DIRECTION_CHOICES, type DirectionChoice } from '@/lib/plan-direction';

interface PieceDirectionPickerProps {
  /** See `directionState`. */
  state: 'hidden' | 'locked' | 'open';
  value: DirectionChoice;
  /** A plan is being computed. */
  busy: boolean;
  /** Panels of the plan on screen. */
  sheetsUsed: number;
  /** Panels of the optimised plan of the same list; null when it is not known. */
  optimisedSheets: number | null;
  onChange: (choice: DirectionChoice) => void;
}

/** A piece standing or lying on the panel. Not mirrored in Arabic: vertical stays vertical. */
function DirectionIcon({ choice }: { choice: DirectionChoice }) {
  if (choice === 'optimised') return null;
  const size = choice === 'vertical' ? { x: 5, y: 1.5, width: 6, height: 13 } : { x: 1.5, y: 5, width: 13, height: 6 };
  return (
    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true">
      <rect {...size} rx="1" fill="none" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

/**
 * « Sens des pièces »: the optimised plan, or the long side of the pieces up
 * the panel or across it, with what that choice costs in panels.
 */
export function PieceDirectionPicker({ state, value, busy, sheetsUsed, optimisedSheets, onChange }: PieceDirectionPickerProps) {
  const { t, tn, n } = useLocale();
  if (state === 'hidden') return null;

  const difference = value === 'optimised' || optimisedSheets === null ? null : sheetsUsed - optimisedSheets;
  const costKey = difference === null
    ? null
    : difference > 0 ? 'atelier.direction.more' : difference < 0 ? 'atelier.direction.less' : 'atelier.direction.same';

  return (
    <div data-testid="piece-direction" className="space-y-1.5">
      <div role="group" aria-label={t('atelier.direction.label')} className="grid grid-cols-3 gap-1.5">
        {DIRECTION_CHOICES.map((choice) => {
          const active = choice === value;
          return (
            <button
              key={choice}
              type="button"
              aria-pressed={active}
              disabled={busy || (state === 'locked' && choice !== 'optimised')}
              onClick={() => onChange(choice)}
              className={`min-h-11 min-w-0 flex items-center justify-center gap-1 sm:gap-1.5 rounded-lg border px-1 text-[11px] sm:text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                active
                  ? 'bg-brand-400 border-brand-400 text-slate-950'
                  : 'bg-studio-panel border-studio-border text-slate-700 dark:text-slate-200 hover:border-brand-400/60'
              }`}
            >
              <DirectionIcon choice={choice} />
              <span className="truncate">{t(`atelier.direction.${choice}`)}</span>
            </button>
          );
        })}
      </div>
      {state === 'locked' && (
        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{t('atelier.direction.locked')}</p>
      )}
      {costKey && difference !== null && (
        <p role="status" data-testid="piece-direction-cost" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          {t(costKey, {
            choice: t(`atelier.direction.${value}`),
            panels: tn('atelier.cost.sheetsCount', sheetsUsed),
            count: n(Math.abs(difference)),
          })}
        </p>
      )}
    </div>
  );
}
