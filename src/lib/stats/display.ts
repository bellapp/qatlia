/**
 * The landing page's key figures (migration 026, public_stats()) and how they
 * are shown. Pure, and safe to import from a client component: the database
 * read lives in ./public-stats.ts, which is server-only.
 */

import { formatNumber, type Locale } from '@/i18n';

/** All-time totals, read once a day (see getPublicStats). */
export interface PublicStats {
  /** Accounts created. */
  users: number;
  /** Saved cutting plans, one per job (re-runs of the same cut list counted once). */
  plans: number;
  /** Every saved plan, re-runs included. */
  planSaves: number;
  /** Cut-list photos read (atelier scans and WhatsApp reads). */
  sheetsRead: number;
  /** Reusable offcuts left by the latest plan of each job. */
  reusableOffcuts: number;
  /** Their area in m², capped per panel at what its pieces leave free. */
  reusableOffcutM2: number;
  /** Their value in MAD at the average panel price (AVERAGE_PANEL_PRICE_MAD), floored. */
  reusableOffcutValueMad: number;
  /** What that value is based on, printed under it: the average panel's price and size. */
  offcutValueBasis: { panelPriceMad: number; panelHeightCm: number; panelWidthCm: number };
  /** When the database computed these figures (ISO timestamp). */
  computedAt: string;
}

/**
 * A figure rounded down for a « + » display, never overstating it: exact
 * under 10, then to the ten up to 999, then to two significant digits
 * (7 → 7, 85 → 80, 347 → 340, 1234 → 1200, 45678 → 45000). Zero, a negative
 * or a non-number gives null, so the page can leave the figure out.
 */
export function roundDownForDisplay(n: number): number | null {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const whole = Math.floor(n);
  if (whole <= 0) return null;
  if (whole < 10) return whole;
  const digits = String(whole).length;
  const step = 10 ** Math.max(1, digits - 2);
  return Math.floor(whole / step) * step;
}

/** Left-to-right isolate: keeps « +80 » from showing as « 80+ » in an Arabic sentence. */
const ltr = (text: string) => `⁦${text}⁩`;

/**
 * The figure as the page prints it, in the visitor's locale (thousands
 * separator from Intl, Western digits in Arabic): « +80 », « +1 200 »; under
 * 10 the exact number without « + »; null when the figure should be hidden.
 */
export function formatStatForDisplay(n: number, locale: Locale): string | null {
  const rounded = roundDownForDisplay(n);
  if (rounded === null) return null;
  const text = rounded < 10 ? formatNumber(locale, rounded) : `+${formatNumber(locale, rounded)}`;
  return locale === 'ar' ? ltr(text) : text;
}
