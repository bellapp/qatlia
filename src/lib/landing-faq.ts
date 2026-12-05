/**
 * The landing FAQ: which questions it shows, in which order, and the values
 * its answers quote. Shared by the page and its FAQPage JSON-LD (src/lib/seo.ts)
 * so the two cannot drift apart.
 *
 * Pure module: no React, no env vars, no network.
 */

import { packLadder } from '@/lib/billing/catalog';
import { SIGNUP_FREE_CREDITS } from '@/lib/billing/policy';

/**
 * Catalog keys faq2.q{n} / faq2.a{n}, in the order the page shows them: the
 * buyer's questions (which software, can it read a handwritten sheet, price,
 * Arabic) first, then the workshop ones.
 */
export const FAQ_ORDER = [7, 8, 9, 10, 5, 1, 2, 3, 4, 6] as const;

/** The values the answers quote: pack prices (MAD) and credits, free allowance. */
export function faqVars(): { prices: string; credits: string; free: number } {
  return { ...packLadder(), free: SIGNUP_FREE_CREDITS };
}
