'use client';

import { useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { createDeviceReporter } from '@/lib/device';

/**
 * Tells the server which account is open in this browser (src/lib/device.ts),
 * once a day per account and again when the account changes. A visitor who is
 * not signed in sends nothing. Renders nothing.
 */
export function DeviceReporter() {
  useEffect(() => {
    const report = createDeviceReporter(
      async () => (await fetch('/api/device', { method: 'POST', credentials: 'same-origin' })).ok,
      () => window.localStorage,
    );
    let unsubscribe: (() => void) | undefined;
    try {
      // INITIAL_SESSION gives the session already open when the page loads.
      const { data } = createClient().auth.onAuthStateChange((_event, session) => {
        void report(session?.user?.id ?? null);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      // No Supabase configured (local build): no account to report.
    }
    return () => unsubscribe?.();
  }, []);

  return null;
}
