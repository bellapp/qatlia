'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { analyticsActive, identifyAccount, resetAnalytics, startAnalytics, trackPageview } from '@/lib/analytics-client';

/**
 * Follows the visit for PostHog (src/lib/analytics.ts): a page view on each
 * page change inside the app, and the account once a session is open. The
 * first page view is sent by ClientShell, before the campaign tags leave the
 * address. Renders nothing.
 */
export function AnalyticsTracker() {
  const pathname = usePathname();
  const firstPath = useRef<string | null>(null);

  useEffect(() => {
    if (firstPath.current === null) {
      firstPath.current = pathname;
      return;
    }
    trackPageview(pathname);
  }, [pathname]);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void startAnalytics().then(() => {
      if (cancelled || !analyticsActive()) return;
      try {
        const supabase = createClient();
        const { data } = supabase.auth.onAuthStateChange((event, session) => {
          if (session && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) identifyAccount(session.user);
          else if (event === 'SIGNED_OUT') resetAnalytics();
        });
        unsubscribe = () => data.subscription.unsubscribe();
      } catch {
        // No Supabase configured (local build): visits stay anonymous.
      }
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  return null;
}
