'use client';

import { useCurrency } from '@/components/currency-store';
import { qatliaPriceCell } from '@/lib/comparatif-prices';

/**
 * QatliA's price on the comparison page, in the visitor's currency, the way
 * /credits decides it. The HTML served before the script runs shows dirhams.
 */
export function QatliaPriceCell() {
  const { currency } = useCurrency();
  return <span data-testid="comparatif-qatlia-price">{qatliaPriceCell(currency ?? 'MAD')}</span>;
}
