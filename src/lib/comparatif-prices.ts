/**
 * QatliA's prices as the comparison page (/comparatif-logiciels-plan-de-coupe)
 * shows them, read from the billing catalog and policy, never typed by hand.
 *
 * Kept apart from src/lib/comparatif.ts so the browser part of the page (the
 * price that follows the visitor's currency) does not load the SEO module.
 *
 * Pure module: no React, no env vars, no network.
 */

import { CREDIT_PACKS, PACK_IDS, formatPrice, packPrice, type PackId } from '@/lib/billing/catalog';
import { SIGNUP_FREE_CREDITS } from '@/lib/billing/policy';
import type { AppCurrency } from '@/lib/currency';

/** One pack in the page's price table: Maroc, Europe, other countries. */
export interface PackRow {
  id: PackId;
  name: string;
  credits: number;
  mad: string;
  eur: string;
  usd: string;
}

export function comparatifPackRows(): PackRow[] {
  return PACK_IDS.map((id) => {
    const pack = CREDIT_PACKS[id];
    return {
      id,
      name: pack.name.replace(/^Pack /, ''),
      credits: pack.credits,
      mad: formatPrice(packPrice(pack, 'MAD'), 'MAD'),
      eur: formatPrice(packPrice(pack, 'EUR'), 'EUR'),
      usd: formatPrice(packPrice(pack, 'USD'), 'USD'),
    };
  });
}

/** Cheapest and dearest pack in one currency, e.g. « 50 DH à 300 DH ». */
export function packRange(currency: AppCurrency): string {
  const prices = PACK_IDS.map((id) => packPrice(CREDIT_PACKS[id], currency));
  return `${formatPrice(Math.min(...prices), currency)} à ${formatPrice(Math.max(...prices), currency)}`;
}

/** The QatliA cell of the « Prix » row, in one currency (dirhams in the HTML served without script). */
export function qatliaPriceCell(currency: AppCurrency): string {
  return `${SIGNUP_FREE_CREDITS} crédits offerts à l'inscription, puis packs à achat unique : ${packRange(currency)}`;
}
