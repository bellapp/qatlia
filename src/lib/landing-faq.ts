/**
 * The landing FAQ: which questions it shows, in which order, and the values
 * its answers quote. Shared by the page and its FAQPage JSON-LD (src/lib/seo.ts)
 * so the two cannot drift apart.
 *
 * Pure module: no React, no env vars, no network.
 */

import { CREDIT_PACKS, PACK_IDS, packLadder, packPrice } from '@/lib/billing/catalog';
import { SIGNUP_FREE_CREDITS } from '@/lib/billing/policy';
import type { AppCurrency } from '@/lib/currency';
import { formatNumber, translate, type Locale } from '@/i18n';

/**
 * Catalog keys faq2.q{n} / faq2.a{n}, in the order the page shows them: the
 * buyer's questions (which software, can it read a handwritten sheet, price,
 * Arabic) first, then the workshop ones.
 */
export const FAQ_ORDER = [7, 8, 9, 10, 5, 1, 2, 3, 4, 6] as const;

/**
 * The values the answers quote: pack prices in one currency (the visitor's on
 * the page, the page's own in its JSON-LD) with its unit, credits, free
 * allowance. Prices are the ones charged (`packPrice`), never a conversion.
 */
export function faqVars(
  locale: Locale = 'fr',
  currency: AppCurrency = 'MAD'
): { prices: string; unit: string; credits: string; free: number } {
  const amounts = PACK_IDS.map((id) => packPrice(CREDIT_PACKS[id], currency));
  const digits = amounts.every(Number.isInteger) ? 0 : 2;
  const prices = amounts
    .map((amount) => formatNumber(locale, amount, { minimumFractionDigits: digits, maximumFractionDigits: digits }))
    .join(' / ');
  return {
    prices,
    unit: translate(locale, `currency.unit.${currency}`),
    credits: packLadder().credits,
    free: SIGNUP_FREE_CREDITS,
  };
}
