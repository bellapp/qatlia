/**
 * Audience measurement with PostHog (EU region), decided 2026-12-13 by the
 * owner: see which way visitors come (the Facebook boost, WhatsApp, search),
 * where they drop off before an account exists, and replay what they did on
 * the public pages.
 *
 * Pure rules here; the browser side is src/lib/analytics-client.ts.
 *
 * - Nothing runs in the Play app (store-app.ts) or on a host that is not ours.
 * - No cookie: PostHog keeps its visitor id in this tab's sessionStorage.
 * - /admin sends nothing. The workshop pages (/atelier, /history, /panels,
 *   /account) send page views only: a clicked element's text there can be a
 *   customer's piece list or devis.
 * - Session replay only on the public pages (RECORDED_PATHS), every field masked.
 */

/** The project key: public by design, it ships in every page that loads PostHog. */
export const POSTHOG_KEY = 'phc_tj2e8KSwxNPDomGLwnHPdWBxpq8PVJ6mnmBDJQtcg3Wr';
/** The project lives in PostHog's EU region (eu.posthog.com). */
export const POSTHOG_HOST = 'https://eu.i.posthog.com';

export type AnalyticsEnvironment = 'production' | 'preview';

const PRODUCTION_HOSTS = new Set(['qatlia.ma', 'www.qatlia.ma', 'qatlia.com', 'www.qatlia.com']);

/**
 * Where this page runs, or null when nothing may be measured (a local server,
 * a copy of the site elsewhere). Vercel previews are measured as `preview`,
 * so a pull request can be checked before it ships and filtered out after.
 */
export function analyticsEnvironment(hostname: string): AnalyticsEnvironment | null {
  const host = hostname.toLowerCase();
  if (PRODUCTION_HOSTS.has(host)) return 'production';
  if (host.endsWith('.vercel.app')) return 'preview';
  return null;
}

function normalizedPath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

// /auth/whatsapp: its address carries the one-time login token (src/lib/whatsapp/login-link.ts).
const SILENT_PREFIXES = ['/admin', '/auth/whatsapp'];
const PAGEVIEW_ONLY_PREFIXES = ['/atelier', '/history', '/panels', '/account'];

/** The public pages a session replay may run on; everywhere else it is stopped. */
const RECORDED_PATHS = ['/', '/ar', '/ar-sa', '/en','/signup', '/auth/login', '/privacy', '/terms', '/refund'];
const RECORDED_PREFIXES = [
  '/blog',
  '/ar/blog',
  '/en/blog',
  '/comparatif-logiciels-plan-de-coupe',
  '/ar/cut-list-software-comparison',
  '/en/cut-list-software-comparison',
];

export function recordingAllowed(pathname: string): boolean {
  const path = normalizedPath(pathname);
  return RECORDED_PATHS.includes(path) || RECORDED_PREFIXES.some((prefix) => under(path, prefix));
}

/** PostHog's own events kept on a workshop page; our own events (no `$`) always pass. */
const PAGEVIEW_ONLY_EVENTS = new Set(['$pageview', '$pageleave', '$identify', '$set', '$opt_in']);

/**
 * Pages where PostHog is not even loaded: it would keep their address as the
 * entry page and send it later with the account. /auth/whatsapp holds the
 * one-time login token (src/lib/whatsapp/login-link.ts).
 */
const NO_LOAD_PREFIXES = ['/auth/whatsapp'];

export function analyticsLoadAllowed(pathname: string): boolean {
  const path = normalizedPath(pathname);
  return !NO_LOAD_PREFIXES.some((prefix) => under(path, prefix));
}

/** Whether an event may leave this page (PostHog's `before_send`). */
export function eventAllowed(event: string, pathname: string): boolean {
  const path = normalizedPath(pathname);
  if (SILENT_PREFIXES.some((prefix) => under(path, prefix))) return false;
  if (PAGEVIEW_ONLY_PREFIXES.some((prefix) => under(path, prefix))) {
    return !event.startsWith('$') || PAGEVIEW_ONLY_EVENTS.has(event);
  }
  return true;
}

const CAMPAIGN_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid'];

/**
 * The campaign tags of the address the visitor arrived on. The site takes them
 * off the address bar once saved (ClientShell), so they are given to PostHog
 * from here and do not depend on which runs first.
 */
export function campaignProperties(search: string): Record<string, string> {
  const params = new URLSearchParams(search);
  const out: Record<string, string> = {};
  for (const name of CAMPAIGN_PARAMS) {
    const value = params.get(name)?.trim();
    if (value) out[name] = value.slice(0, 200);
  }
  return out;
}

/** How long after its creation an account's first session counts as its sign-up. */
export const SIGN_UP_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a session belongs to an account created moments ago: the end of the
 * funnel, for a Google sign-up too (it comes back through /auth/callback, with
 * no form on our side to report it).
 */
export function isFreshSignUp(createdAt: string | undefined, now: number): boolean {
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  return Number.isFinite(created) && now - created >= 0 && now - created < SIGN_UP_WINDOW_MS;
}

/** How a Google sign-in started: straight to Google, or through Chrome first. */
export type GoogleStart = 'direct' | 'chrome' | 'blocked' | 'whatsapp_chrome';
