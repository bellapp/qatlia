/**
 * The software comparison page, in French, English and Arabic
 * (src/lib/comparatif.ts). A module of its own so client pages can link to it
 * cheaply.
 */

export type ComparatifLocale = 'fr' | 'en' | 'ar';

export const COMPARATIF_PATHS: Record<ComparatifLocale, string> = {
  fr: '/comparatif-logiciels-plan-de-coupe',
  en: '/en/cut-list-software-comparison',
  ar: '/ar/cut-list-software-comparison',
};

/** The French page, the first one published. */
export const COMPARATIF_PATH = COMPARATIF_PATHS.fr;

/** The footer link of each home page. */
export const COMPARATIF_LINK_LABELS: Record<ComparatifLocale, string> = {
  fr: 'Comparatif des logiciels',
  en: 'Software comparison',
  ar: 'مقارنة البرامج',
};
