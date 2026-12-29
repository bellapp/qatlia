'use client';

import React, { useState } from 'react';
import { Share, X } from 'lucide-react';
import { INSTALL_COLORS } from '@/components/InstallCard';
import { useLocale } from '@/components/LocaleProvider';
import { IphoneInstallGuide, browserStorage, useHomeScreenOffer } from '@/components/IphoneInstall';
import { closeHomeScreenOffer, readHomeScreenClosed } from '@/lib/iphone-home-screen';

export function IphoneHomeScreenBannerView({ onClose, onHow }: { onClose: () => void; onHow: () => void }) {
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
        <button
          type="button"
          onClick={onHow}
          className={`mt-2 min-h-11 px-4 rounded-lg text-sm font-black ${INSTALL_COLORS}`}
        >
          {t('iphoneHomeScreen.how')}
        </button>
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

/** Offers the home screen under a plan (src/lib/iphone-home-screen.ts). */
export function IphoneHomeScreenBanner() {
  const [shown, hide] = useHomeScreenOffer(readHomeScreenClosed);
  const [guide, setGuide] = useState(false);

  if (!shown) return null;
  return (
    <>
      <IphoneHomeScreenBannerView
        onHow={() => setGuide(true)}
        onClose={() => {
          closeHomeScreenOffer(browserStorage);
          hide();
        }}
      />
      {guide && <IphoneInstallGuide onClose={() => setGuide(false)} />}
    </>
  );
}
