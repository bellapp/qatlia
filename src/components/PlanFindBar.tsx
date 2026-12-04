'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Eye, X } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';

interface PlanFindBarProps {
  /** The row number shown in the pieces list (1-based). */
  number: number;
  /** The piece's name, or the list's fallback name. */
  name: string;
  /** How many copies of the piece the plan holds, on all its panels. */
  copies: number;
  /** The panels (sheet indices, 0-based, in order) holding at least one copy. */
  sheets: readonly number[];
  /** The panel on screen (0-based). */
  activeIndex: number;
  /** ◀ (-1) or ▶ (1): the previous or next panel holding the piece. */
  onStep: (step: 1 | -1) => void;
  onClose: () => void;
}

/** « 1 et 2 », « 1, 2 et 3 »: the panel numbers joined the locale's way. */
function joinNumbers(locale: string, numbers: readonly number[]): string {
  const items = numbers.map(String);
  try {
    return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}

/**
 * « Voir sur le plan »: the bar right under the plan toolbar while a piece is
 * located. It names the piece (its row number, its name, how many copies),
 * says which panels hold it and which one is shown, steps through those
 * panels only, and closes the search.
 */
export function PlanFindBar({ number, name, copies, sheets, activeIndex, onStep, onClose }: PlanFindBarProps) {
  const { t, tn, locale } = useLocale();
  const single = sheets.length <= 1;
  const where = single
    ? t('atelier.locate.onPanel', { panel: (sheets[0] ?? activeIndex) + 1 })
    : t('atelier.locate.onPanels', { panels: joinNumbers(locale, sheets.map((sheet) => sheet + 1)), current: activeIndex + 1 });
  const stepClass =
    'shrink-0 w-9 h-9 flex items-center justify-center rounded-lg text-amber-900 dark:text-amber-200 hover:bg-amber-500/20 transition-colors disabled:opacity-30 disabled:pointer-events-none';

  return (
    <div
      role="group"
      data-testid="plan-find-bar"
      aria-label={t('atelier.locate.barAria')}
      className="relative z-10 flex items-center gap-1.5 px-2 sm:px-4 py-1 bg-amber-500/10 border-b border-amber-500/30"
    >
      <Eye className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div className="min-w-0 flex-1" aria-live="polite">
        <p data-testid="plan-find-title" className="text-xs font-bold text-amber-900 dark:text-amber-100 truncate">
          {t('atelier.locate.title', { number, name, copies: tn('atelier.locate.copies', copies) })}
        </p>
        <p data-testid="plan-find-where" className="text-[11px] font-medium text-amber-800 dark:text-amber-300 truncate">
          {where}
        </p>
      </div>
      <button
        type="button"
        data-testid="plan-find-prev"
        onClick={() => onStep(-1)}
        disabled={single}
        aria-label={t('atelier.locate.prev')}
        title={t('atelier.locate.prev')}
        className={stepClass}
      >
        <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
      </button>
      <button
        type="button"
        data-testid="plan-find-next"
        onClick={() => onStep(1)}
        disabled={single}
        aria-label={t('atelier.locate.next')}
        title={t('atelier.locate.next')}
        className={stepClass}
      >
        <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
      </button>
      <button
        type="button"
        data-testid="plan-find-close"
        onClick={onClose}
        aria-label={t('atelier.locate.close')}
        title={t('atelier.locate.close')}
        className="shrink-0 w-9 h-9 flex items-center justify-center rounded-lg text-amber-900 dark:text-amber-200 hover:bg-amber-500/20 transition-colors"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}
