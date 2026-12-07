import { panelCount } from '@/lib/cutting/half-panel';
import type { PluralTranslationKey, TranslationKey } from '@/i18n';

/**
 * The number of panels a plan takes, in words: « 4 panneaux », or with a half
 * panel at the end « 3 panneaux et demi », or « un demi-panneau » alone.
 * `base` is a plural group (`<base>.one` / `<base>.many`); the half texts are
 * `<base>Half` (a plural group counting the whole panels) and `<base>HalfOnly`.
 */
export function panelCountLabel(
  t: (key: TranslationKey) => string,
  tn: (base: PluralTranslationKey, count: number) => string,
  base: PluralTranslationKey,
  sheetsUsed: number,
  hasHalf: boolean,
): string {
  const { whole, half } = panelCount(sheetsUsed, hasHalf);
  if (!half) return tn(base, sheetsUsed);
  return whole === 0
    ? t(`${base}HalfOnly` as TranslationKey)
    : tn(`${base}Half` as PluralTranslationKey, whole);
}
