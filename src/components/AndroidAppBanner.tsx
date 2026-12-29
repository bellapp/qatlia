'use client';

import React, { useEffect, useState } from 'react';
import { Smartphone, X } from 'lucide-react';
import { INSTALL_COLORS } from '@/components/InstallCard';
import { useLocale } from '@/components/LocaleProvider';
import { closeOffer, readOfferClosed, shouldOfferAndroidApp } from '@/lib/android-app-offer';
import { isStoreAppDocument, storeAppUrl } from '@/lib/store-app';

const browserStorage = () => window.localStorage;

/** The banner itself; closing it and following its link both end the offer. */
export function AndroidAppBannerView({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  return (
    <div
      data-get-app=""
      data-testid="android-app-banner"
      className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 rounded-xl border bg-brand-400/10 border-brand-500/40"
    >
      <Smartphone className="w-4 h-4 shrink-0 text-brand-600 dark:text-brand-400" aria-hidden="true" />
      <p className="flex-1 min-w-0 text-sm font-bold text-slate-900 dark:text-white">{t('androidApp.planOffer')}</p>
      <a
        href={storeAppUrl('site_plan')}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onClose}
        className={`shrink-0 px-3 sm:px-4 py-2 rounded-lg text-xs font-black ${INSTALL_COLORS}`}
      >
        {t('androidApp.install')}
      </a>
      <button
        type="button"
        aria-label={t('common.close')}
        onClick={onClose}
        className="shrink-0 p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Offers the Android app under a plan (src/lib/android-app-offer.ts). */
export function AndroidAppBanner() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const storeApp = isStoreAppDocument();
    // The app shares this storage with the phone's browser: whoever has it is
    // not told to install it on the site either.
    if (storeApp) closeOffer(browserStorage);
    setShown(shouldOfferAndroidApp({ userAgent: navigator.userAgent, storeApp, closed: readOfferClosed(browserStorage) }));
  }, []);

  if (!shown) return null;
  return (
    <AndroidAppBannerView
      onClose={() => {
        closeOffer(browserStorage);
        setShown(false);
      }}
    />
  );
}
