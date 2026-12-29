'use client';

import React from 'react';
import { X } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';

/** Not orange: that colour is the page's own main action (owner, 28/12/2026). */
export const INSTALL_COLORS =
  'bg-slate-900 text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200';

export const INSTALL_BUTTON = `mt-3 flex min-h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-bold ${INSTALL_COLORS}`;

/** The floating card that offers QatliA on a phone: the same on Android and on an iPhone, but for its button. */
export function InstallCard({ text, onClose, aboveWhatsApp = false, children, ...data }: {
  text: string;
  onClose: () => void;
  /** The home pages have the round WhatsApp button in the corner; the atelier does not. */
  aboveWhatsApp?: boolean;
  children: React.ReactNode;
  'data-testid': string;
  'data-get-app'?: string;
}) {
  const { t } = useLocale();
  const bottom = aboveWhatsApp
    ? 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))]'
    : 'bottom-[calc(1rem+env(safe-area-inset-bottom))]';
  return (
    <div
      {...data}
      className={`fixed inset-x-4 z-40 mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl shadow-black/20 dark:border-studio-border dark:bg-studio-panel print:hidden ${bottom}`}
    >
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={44} height={44} className="shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-slate-900 dark:text-white">QatliA</p>
          <p className="text-sm text-slate-700 dark:text-slate-200">{text}</p>
        </div>
        <button
          type="button"
          aria-label={t('common.close')}
          onClick={onClose}
          className="-me-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 dark:text-slate-400"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      {children}
    </div>
  );
}
