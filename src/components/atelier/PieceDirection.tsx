'use client';

import React, { useId } from 'react';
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

/** The pieces drawn on the small panel of each button: [x, y, width, height]. */
const DRAWN_PIECES: Record<DirectionChoice, [number, number, number, number][]> = {
  optimised: [[4, 4, 10, 32], [16, 4, 20, 8], [16, 14, 20, 8], [16, 24, 9, 12], [27, 24, 9, 12]],
  vertical: [[4, 4, 9, 32], [15, 4, 9, 32], [26, 4, 10, 15], [26, 21, 10, 15]],
  horizontal: [[4, 4, 32, 9], [4, 15, 32, 9], [4, 26, 15, 10], [21, 26, 15, 10]],
};

/** A panel with its pieces: mixed, all standing or all lying. Not mirrored in Arabic. */
function DirectionDrawing({ choice }: { choice: DirectionChoice }) {
  return (
    <svg viewBox="0 0 40 40" className="w-10 h-10 shrink-0" aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {DRAWN_PIECES[choice].map(([x, y, width, height]) => (
        <rect key={`${x}-${y}`} data-piece="" x={x} y={y} width={width} height={height} fill="currentColor" fillOpacity="0.55" />
      ))}
    </svg>
  );
}

/**
 * « Sens des pièces »: the optimised plan, or the long side of the pieces up
 * the panel or across it, with what that choice costs in panels.
 */
export function PieceDirectionPicker({ state, value, busy, sheetsUsed, optimisedSheets, onChange }: PieceDirectionPickerProps) {
  const { t, tn, n } = useLocale();
  const titleId = useId();
  if (state === 'hidden') return null;

  const difference = value === 'optimised' || optimisedSheets === null ? null : sheetsUsed - optimisedSheets;
  const costKey = difference === null
    ? null
    : difference > 0 ? 'atelier.direction.more' : difference < 0 ? 'atelier.direction.less' : 'atelier.direction.same';

  return (
    <div data-testid="piece-direction" className="space-y-1.5">
      <p id={titleId} className="text-xs font-bold text-slate-700 dark:text-slate-200">{t('atelier.direction.label')}</p>
      <div role="group" aria-labelledby={titleId} className="grid grid-cols-3 gap-1.5">
        {DIRECTION_CHOICES.map((choice) => {
          const active = choice === value;
          return (
            <button
              key={choice}
              type="button"
              aria-pressed={active}
              disabled={busy || (state === 'locked' && choice !== 'optimised')}
              onClick={() => onChange(choice)}
              className={`min-w-0 flex flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-2 text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                active
                  ? 'bg-brand-400 border-brand-400 text-slate-950'
                  : 'bg-studio-panel border-studio-border text-slate-700 dark:text-slate-200 hover:border-brand-400/60'
              }`}
            >
              <DirectionDrawing choice={choice} />
              <span className="max-w-full truncate">{t(`atelier.direction.${choice}`)}</span>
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
