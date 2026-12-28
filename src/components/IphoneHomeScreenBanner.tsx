'use client';

import React, { useEffect, useState } from 'react';
import { Share, X } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';
import { closeHomeScreenOffer, readHomeScreenClosed, shouldOfferHomeScreen } from '@/lib/iphone-home-screen';

const browserStorage = () => window.localStorage;

export function IphoneHomeScreenBannerView({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  return (
    <div
      data-testid="iphone-home-screen-banner"
      className="flex items-start gap-2 sm:gap-3 px-3 sm:px-4 py-3 rounded-xl border bg-brand-400/10 border-brand-500/40"
    >
      {/* The same drawing as the iPhone's own share button. */}
      <Share className="w-5 h-5 mt-0.5 shrink-0 text-brand-600 dark:text-brand-400" aria-hidden="true" />
      <div className="flex-1 min-w-0 text-sm text-slate-900 dark:text-white">
        <p className="font-bold">{t('iphoneHomeScreen.title')}</p>
        <p className="mt-0.5">{t('iphoneHomeScreen.steps')}</p>
      </div>
      <button
        type="button"
        aria-label={t('common.close')}
        onClick={onClose}
        className="shrink-0 p-2 -mt-1 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Explains the home screen under a plan (src/lib/iphone-home-screen.ts). */
export function IphoneHomeScreenBanner() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const standalone =
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
    setShown(shouldOfferHomeScreen({ userAgent: navigator.userAgent, standalone, closed: readHomeScreenClosed(browserStorage) }));
  }, []);

  if (!shown) return null;
  return (
    <IphoneHomeScreenBannerView
      onClose={() => {
        closeHomeScreenOffer(browserStorage);
        setShown(false);
      }}
    />
  );
}
