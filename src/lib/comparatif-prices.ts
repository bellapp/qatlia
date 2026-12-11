/**
 * QatliA's prices as the comparison pages (src/lib/comparatif-path.ts) show
 * them, read from the billing catalog and policy, never typed by hand.
 *
 * Kept apart from src/lib/comparatif.ts so the browser part of the page (the
 * price that follows the visitor's currency) does not load the SEO module.
 *
 * Pure module: no React, no env vars, no network.
 */

import { CREDIT_PACKS, PACK_IDS, formatPrice, packPrice, type PackId } from '@/lib/billing/catalog';
import { SIGNUP_FREE_CREDITS } from '@/lib/billing/policy';
import type { AppCurrency } from '@/lib/currency';
import { translate } from '@/i18n';
import type { ComparatifLocale } from '@/lib/comparatif-path';

/** One pack in the page's price table: Morocco, Europe, other countries. */
export interface PackRow {
  id: PackId;
  name: string;
  credits: number;
  mad: string;
  eur: string;
  usd: string;
}

/** The catalog key of each pack's name, as /credits shows it. */
const PACK_NAME_KEYS: Record<PackId, string> = {
  starter: 'billing.packs.starter.name',
  standard: 'billing.packs.standard.name',
  pro: 'billing.packs.pro.name',
  atelier_max: 'billing.packs.atelierMax.name',
};

/** A pack's name in the table: « Découverte », « Starter », « باقة الانطلاق ». */
function packName(id: PackId, locale: ComparatifLocale): string {
  if (locale === 'fr') return CREDIT_PACKS[id].name.replace(/^Pack /, '');
  const name = translate(locale, PACK_NAME_KEYS[id]);
  // « Starter Pack » reads « Starter » under the « Pack » column; the Arabic name keeps « باقة ».
  return locale === 'en' ? name.replace(/ Pack$/, '') : name;
}

export function comparatifPackRows(locale: ComparatifLocale = 'fr'): PackRow[] {
  return PACK_IDS.map((id) => {
    const pack = CREDIT_PACKS[id];
    return {
      id,
      name: packName(id, locale),
      credits: pack.credits,
      mad: formatPrice(packPrice(pack, 'MAD'), 'MAD'),
      eur: formatPrice(packPrice(pack, 'EUR'), 'EUR'),
      usd: formatPrice(packPrice(pack, 'USD'), 'USD'),
    };
  });
}

const RANGE_WORD: Record<ComparatifLocale, [string, string]> = {
  fr: ['', ' à '],
  en: ['', ' to '],
  ar: ['من ', ' إلى '],
};

/** Cheapest and dearest pack in one currency: « 50 DH à 300 DH », « $4.99 to $29.99 », « من 50 DH إلى 300 DH ». */
export function packRange(currency: AppCurrency, locale: ComparatifLocale = 'fr'): string {
  const prices = PACK_IDS.map((id) => packPrice(CREDIT_PACKS[id], currency));
  const [from, to] = RANGE_WORD[locale];
  return `${from}${formatPrice(Math.min(...prices), currency)}${to}${formatPrice(Math.max(...prices), currency)}`;
}

/** The QatliA cell of the « Prix » row, in one currency. */
export function qatliaPriceCell(currency: AppCurrency, locale: ComparatifLocale = 'fr'): string {
  const range = packRange(currency, locale);
  if (locale === 'en') return `${SIGNUP_FREE_CREDITS} free credits at sign-up, then one-off packs: ${range}`;
  // « رصيدًا » is the form after 11 to 99, as the Arabic home page writes the same figure.
  if (locale === 'ar') return `${SIGNUP_FREE_CREDITS} رصيدًا مجانيًا عند التسجيل، ثم باقات تُشترى مرة واحدة: ${range}`;
  return `${SIGNUP_FREE_CREDITS} crédits offerts à l'inscription, puis packs à achat unique : ${range}`;
}

/**
 * The currency of the price cell before the visitor's own is known (and
 * without JavaScript): dirhams in French and Arabic, dollars in English, as
 * the home pages (LANDING_CURRENCY in src/lib/seo.ts).
 */
export const COMPARATIF_DEFAULT_CURRENCY: Record<ComparatifLocale, AppCurrency> = { fr: 'MAD', ar: 'MAD', en: 'USD' };
