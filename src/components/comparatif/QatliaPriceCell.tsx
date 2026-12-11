'use client';

import { useCurrency } from '@/components/currency-store';
import { COMPARATIF_DEFAULT_CURRENCY, qatliaPriceCell } from '@/lib/comparatif-prices';
import type { ComparatifLocale } from '@/lib/comparatif-path';

/**
 * QatliA's price on the comparison page, in the visitor's currency, the way
 * /credits decides it. The HTML served before the script runs shows the
 * page's own currency: dirhams in French and Arabic, dollars in English.
 */
export function QatliaPriceCell({ locale }: { locale: ComparatifLocale }) {
  const { currency } = useCurrency();
  return <span data-testid="comparatif-qatlia-price">{qatliaPriceCell(currency ?? COMPARATIF_DEFAULT_CURRENCY[locale], locale)}</span>;
}
