'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { INSTALL_BUTTON, InstallCard } from '@/components/InstallCard';
import { useLocale } from '@/components/LocaleProvider';
import { useTyping } from '@/components/WhatsAppContact';
import { closeAndroidCard, endAndroidOffers, readAndroidCardClosed, shouldOfferAndroidApp } from '@/lib/android-app-offer';
import { isHomePage } from '@/lib/iphone-home-screen';
import { isStoreAppDocument, storeAppUrl } from '@/lib/store-app';

const browserStorage = () => window.localStorage;

export function AndroidInstallCardView({ onClose, onInstall }: { onClose: () => void; onInstall: () => void }) {
  const { t } = useLocale();
  return (
    <InstallCard data-testid="android-install-card" data-get-app="" text={t('androidApp.cardText')} onClose={onClose} aboveWhatsApp>
      <a href={storeAppUrl('site_home')} target="_blank" rel="noopener noreferrer" onClick={onInstall} className={INSTALL_BUTTON}>
        {t('androidApp.install')}
      </a>
    </InstallCard>
  );
}

/** Mounted for every page, shown on the home pages of an Android phone until it is closed or followed once. */
export function AndroidInstallCard() {
  const onHomePage = isHomePage(usePathname() ?? '');
  const [shown, setShown] = useState(false);
  const typing = useTyping();

  useEffect(() => {
    const storeApp = isStoreAppDocument();
    // The app shares this storage with the phone's browser, and never opens a
    // home page: noted from any page, so the site stops offering it too.
    if (storeApp) endAndroidOffers(browserStorage);
    setShown(shouldOfferAndroidApp({ userAgent: navigator.userAgent, storeApp, closed: readAndroidCardClosed(browserStorage) }));
  }, []);

  if (!shown || !onHomePage || typing) return null;
  return (
    <AndroidInstallCardView
      onClose={() => {
        closeAndroidCard(browserStorage);
        setShown(false);
      }}
      onInstall={() => {
        endAndroidOffers(browserStorage);
        setShown(false);
      }}
    />
  );
}
