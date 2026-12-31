'use client';

import React, { useEffect } from 'react';
import { ThemeProvider } from '@/components/ThemeProvider';
import { PwaShell } from '@/components/PwaShell';
import { StoreAppGuard } from '@/components/StoreAppGuard';
import { LocaleProvider } from '@/components/LocaleProvider';
import { WhatsAppFloating } from '@/components/WhatsAppContact';
import { IphoneInstallHomeCard } from '@/components/IphoneInstall';
import { AppUpdateBanner } from '@/components/AppUpdateBanner';
import { ReferralAutoAttach } from '@/components/ReferralAutoAttach';
import { DeviceReporter } from '@/components/DeviceReporter';
import { AnalyticsTracker } from '@/components/AnalyticsTracker';
import { AndroidInstallCard } from '@/components/AndroidInstallCard';
import { recordBrowserVisit, withoutTracking } from '@/lib/acquisition';
import { ANALYTICS_WAIT_MS, startAnalytics } from '@/lib/analytics-client';
import type { ArabicVariant, Locale } from '@/i18n';

export function ClientShell({
  children,
  pinnedLocale,
  pinnedVariant,
}: {
  children: React.ReactNode;
  pinnedLocale?: Locale;
  pinnedVariant?: ArabicVariant;
}) {
  // Remembers where a tagged visit came from (e.g. a WhatsApp bot link), for the sign-up.
  // The cookie copy reaches /auth/callback, where a Google sign-up creates the account.
  // Once recorded, the tags leave the address bar: the prospect never reads "utm_source=whatsapp".
  useEffect(() => {
    recordBrowserVisit(window.location.search);
    const clean = withoutTracking(window.location.pathname, window.location.search, window.location.hash);
    let cancelled = false;
    let timer: number | undefined;
    // PostHog sends the first page view with the tags still in the address
    // (src/lib/analytics-client.ts); they leave it once that is done, or after
    // ANALYTICS_WAIT_MS if PostHog is slow to load.
    const waited = new Promise<void>((resolve) => window.setTimeout(resolve, ANALYTICS_WAIT_MS));
    void Promise.race([startAnalytics(), waited]).then(() => {
      if (cancelled || clean === null) return;
      // One tick later: the App Router patches replaceState in its own effect,
      // which runs after this one. With a null state it then keeps its internal
      // history state and moves its own URL too, so the tags do not come back.
      timer = window.setTimeout(() => {
        try {
          window.history.replaceState(null, '', clean);
        } catch {
          // The address keeps its tags; nothing else depends on them.
        }
      }, 0);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <LocaleProvider pinnedLocale={pinnedLocale} pinnedVariant={pinnedVariant}>
      <ThemeProvider>
        <PwaShell>
          <StoreAppGuard>{children}</StoreAppGuard>
          {/* Attaches the account to its parrain while a referral link's code is kept here. */}
          <ReferralAutoAttach />
          {/* Notes which accounts are opened in this browser, for the back office. */}
          <DeviceReporter />
          {/* Audience measurement (PostHog): page changes and the signed-in account. */}
          <AnalyticsTracker />
          {/* On an Android phone, the Google Play app, above the WhatsApp button on the home pages. */}
          <AndroidInstallCard />
          {/* The WhatsApp button, on the pages where it covers nothing (src/lib/whatsapp/site-contact.ts). */}
          <WhatsAppFloating />
          {/* On an iPhone, how to install QatliA, above that button on the home pages. */}
          <IphoneInstallHomeCard />
          {/* A new version is out while this page was left open: offered, never forced. */}
          <AppUpdateBanner />
        </PwaShell>
      </ThemeProvider>
    </LocaleProvider>
  );
}
