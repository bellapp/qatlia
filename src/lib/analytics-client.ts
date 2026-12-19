import type { PostHog } from 'posthog-js';
import {
  POSTHOG_HOST,
  POSTHOG_KEY,
  analyticsEnvironment,
  analyticsLoadAllowed,
  campaignProperties,
  eventAllowed,
  isFreshSignUp,
  recordingAllowed,
  type GoogleStart,
} from '@/lib/analytics';
import { isSocialAppBrowser } from '@/lib/open-in-chrome';
import { isStoreAppDocument } from '@/lib/store-app';

/*
 * The browser side of src/lib/analytics.ts. PostHog is loaded on demand, so the
 * landing page does not wait for it; every call here does nothing until it has
 * loaded, and nothing at all where it may not run.
 */

let client: PostHog | null = null;
let loading: Promise<PostHog | null> | null = null;

/** The longest the address keeps its campaign tags while PostHog loads (ClientShell). */
export const ANALYTICS_WAIT_MS = 2500;

/** A tag set once per account, so its sign-up is counted once. */
const SIGN_UP_SEEN_KEY = 'qatlia-signup-counted';

async function load(pathname: string, search: string): Promise<PostHog | null> {
  try {
    const env = analyticsEnvironment(window.location.hostname);
    if (!env || isStoreAppDocument()) return null;
    const { default: posthog } = await import('posthog-js');
    posthog.init(POSTHOG_KEY, {
      api_host: POSTHOG_HOST,
      defaults: '2026-08-30',
      // No cookie: the visitor id lives in this tab only.
      persistence: 'sessionStorage',
      person_profiles: 'identified_only',
      // Page views are sent from here, the first one with the campaign tags.
      capture_pageview: false,
      capture_pageleave: true,
      // Replay starts only on the public pages (syncRecording).
      disable_session_recording: true,
      session_recording: { maskAllInputs: true },
      // No surveys: one script less to download on a phone.
      disable_surveys: true,
      before_send: (event) => (event && eventAllowed(event.event, window.location.pathname) ? event : null),
    });
    posthog.register({ env, in_app: isSocialAppBrowser(navigator.userAgent) });
    const campaign = campaignProperties(search);
    if (Object.keys(campaign).length > 0) posthog.register_once(campaign);
    client = posthog;
    posthog.capture('$pageview');
    syncRecording(pathname);
    return posthog;
  } catch {
    return null;
  }
}

/**
 * Loads PostHog once and sends the first page view. Resolves when that page
 * view is captured, or at once where nothing is measured.
 */
export function startAnalytics(): Promise<void> {
  // The login link's page: not loaded at all (its address holds the token).
  if (!analyticsLoadAllowed(window.location.pathname)) return Promise.resolve();
  if (!loading) loading = load(window.location.pathname, window.location.search);
  return loading.then(() => undefined);
}

/** Whether PostHog is loaded on this page (false in the app, locally, or before it loads). */
export function analyticsActive(): boolean {
  return client !== null;
}

function syncRecording(pathname: string): void {
  if (!client) return;
  const allowed = recordingAllowed(pathname);
  if (allowed && !client.sessionRecordingStarted()) client.startSessionRecording();
  else if (!allowed && client.sessionRecordingStarted()) client.stopSessionRecording();
}

/** A page change inside the app (the App Router keeps the shell mounted). */
export function trackPageview(pathname: string): void {
  if (!client) return;
  syncRecording(pathname);
  client.capture('$pageview');
}

/** A Google sign-in started, and which way it went. */
export function trackGoogleStart(start: GoogleStart, surface: 'modal' | 'login'): void {
  client?.capture('google_sign_in_started', { start, surface });
}

/** The email sign-up form was sent and the account created. */
export function trackEmailSignUp(surface: 'modal' | 'login', confirmed: boolean): void {
  client?.capture('email_sign_up_submitted', { surface, confirmed });
}

/**
 * A session is open: the visits are tied to the account (its Supabase id only,
 * never the email). An account created in the last day counts its sign-up once.
 */
export function identifyAccount(user: { id: string; created_at?: string; app_metadata?: { provider?: string } }): void {
  if (!client) return;
  client.identify(user.id);
  if (!isFreshSignUp(user.created_at, Date.now())) return;
  try {
    if (window.localStorage.getItem(SIGN_UP_SEEN_KEY) === user.id) return;
    window.localStorage.setItem(SIGN_UP_SEEN_KEY, user.id);
  } catch {
    // No storage: the sign-up may be counted again in another tab.
  }
  client.capture('sign_up_completed', { method: user.app_metadata?.provider ?? 'email' });
}

/** Signed out: the next visits in this tab are a new, anonymous visitor. */
export function resetAnalytics(): void {
  client?.reset();
}
