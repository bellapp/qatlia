import { fr, type Catalog } from './messages/fr';
import { en } from './messages/en';
import { ar } from './messages/ar';
import { arMa } from './messages/ar-ma';

export type { Catalog };

/**
 * Which Arabic an Arabic page speaks (owner, 2026-12-14). `ma` is Morocco's:
 * the storefront in darija, at /ar. `std` is standard Arabic for the other
 * Arab countries, at /ar-sa. The `ar` catalog is the standard one and the
 * whole app uses it; `arMa` only replaces some of its strings. One locale,
 * so the direction, the figures and every server path stay the same.
 */
export type ArabicVariant = 'ma' | 'std';
export const ARABIC_VARIANTS: readonly ArabicVariant[] = ['ma', 'std'];
/** Most Arabic accounts are Moroccan: a stored `ar` with no variant is Morocco's. */
export const DEFAULT_ARABIC_VARIANT: ArabicVariant = 'ma';
export const ARABIC_VARIANT_STORAGE_KEY = 'qatlia-arabic';

/** The landing page of each Arabic, where the language switcher sends a visitor. */
export const ARABIC_VARIANT_HOMES = { ma: '/ar', std: '/ar-sa' } as const;

export function isArabicVariant(value: unknown): value is ArabicVariant {
  return typeof value === 'string' && (ARABIC_VARIANTS as readonly string[]).includes(value);
}

export type Locale = 'fr' | 'en' | 'ar';
export type Direction = 'ltr' | 'rtl';

export const LOCALES: readonly Locale[] = ['fr', 'en', 'ar'];

/**
 * The locales actually offered to a visitor. English was withdrawn on 2026-09-19
 * because the quotation document exists in FR and AR only, and offered again on
 * 2026-10-27: software directories (AlternativeTo) require English support. The
 * quotation dialog already asks for the document language (FR or AR) whatever
 * the UI locale, and the cut-plan PDF has its own English catalog.
 *
 * `LOCALES` is the set the app can *render*; this is the set a visitor can pick.
 */
export const SELECTABLE_LOCALES: readonly Locale[] = ['fr', 'en', 'ar'];
export const DEFAULT_LOCALE: Locale = 'fr';
export const RTL_LOCALES: readonly Locale[] = ['ar'];

/** Same name for both, so the early-init script and the provider agree. */
export const LOCALE_STORAGE_KEY = 'qatlia-locale';
export const LOCALE_COOKIE_NAME = 'qatlia-locale';

export const LOCALE_LABELS: Record<Locale, string> = { fr: 'FR', en: 'EN', ar: 'AR' };

/**
 * `catalogs` is deliberately mutable-typed rather than `as const`: French sets
 * the shape via `Catalog`, and `en`/`ar` are annotated with it, so key parity is
 * checked by tsc (missing keys and excess keys both fail to compile).
 */
export const catalogs: Record<Locale, Catalog> = { fr, en, ar };

/** Dotted paths to every leaf string in the catalog, e.g. `stats.waste.label`. */
export type TranslationKey = LeafPaths<Catalog>;

type LeafPaths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${LeafPaths<T[K]>}`;
}[keyof T & string];

export type TranslationVars = Record<string, string | number>;

/**
 * Every catalog group that carries a `one`/`many` pair, e.g.
 * `atelier.cutOrder.count`. Derived from the catalog itself, so a plural group
 * can only be referenced once both forms exist in French.
 */
type PluralBase<T> = T extends `${infer Base}.one` ? Base : never;
export type PluralTranslationKey = PluralBase<TranslationKey>;

export type PluralForm = 'one' | 'many';

/**
 * BCP-47 tags used for number formatting. Moroccan Arabic is pinned to the
 * Latin numbering system (`-u-nu-latn`): Morocco writes figures with Western
 * digits, and a dimension or a MAD amount must read identically to the cm/mm
 * values the optimizer works with, whatever ICU data the browser ships.
 */
export const INTL_LOCALES: Record<Locale, string> = {
  fr: 'fr-FR',
  en: 'en',
  ar: 'ar-MA-u-nu-latn',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/**
 * Stricter than `isLocale`: a preference is only honoured while the locale is
 * still offered. A visitor who stored `en` before it was withdrawn therefore
 * lands back on French instead of being stranded on a language the switcher no
 * longer lists.
 */
export function isSelectableLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SELECTABLE_LOCALES as readonly string[]).includes(value);
}

export function dirFor(locale: Locale): Direction {
  return RTL_LOCALES.includes(locale) ? 'rtl' : 'ltr';
}

function lookup(catalog: Catalog, key: string): string | null {
  let node: unknown = catalog;
  for (const segment of key.split('.')) {
    if (typeof node !== 'object' || node === null) return null;
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === 'string' ? node : null;
}

/** Replaces `{name}` with the supplied value; unsupplied tokens are left as-is. */
function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
  );
}

/**
 * Resolves a dotted key. A key that is somehow absent from the active locale
 * falls back to the French value rather than leaking the raw key into the UI;
 * returning the key is only the last resort for a key that exists nowhere.
 */
export function translate(locale: Locale, key: string, vars?: TranslationVars, variant?: ArabicVariant): string {
  const template = (locale === 'ar' && variant === 'ma' ? lookup(arMa as Catalog, key) : null)
    ?? lookup(catalogs[locale] ?? catalogs[DEFAULT_LOCALE], key)
    ?? lookup(catalogs[DEFAULT_LOCALE], key)
    ?? key;
  return interpolate(template, vars);
}

/**
 * Which of the two catalog forms a count selects.
 *
 * French keeps zero singular ("0 ligne ignorée"), English and Arabic do not.
 * Arabic's full CLDR rules distinguish zero/one/two/few/many; the workshop copy
 * is written so a one/other split reads correctly (the plural forms use the
 * counted-noun singular Arabic pairs with numbers, e.g. "3 قطع"), which keeps
 * the catalog reviewable by a translator instead of hiding six variants.
 */
export function pluralForm(locale: Locale, count: number): PluralForm {
  const n = Math.abs(count);
  if (locale === 'fr') return n > 1 ? 'many' : 'one';
  return n === 1 ? 'one' : 'many';
}

/**
 * Resolves a plural group (`<base>.one` / `<base>.many`) for `count`, with the
 * count itself always available to the template as `{count}`.
 */
export function translatePlural(
  locale: Locale,
  base: string,
  count: number,
  vars?: TranslationVars,
  variant?: ArabicVariant
): string {
  return translate(locale, `${base}.${pluralForm(locale, count)}`, { count, ...vars }, variant);
}

/**
 * Locale-aware figure formatting for customer-facing amounts and counts.
 *
 * Canonical geometry is never routed through here: cut-plan coordinates and
 * cm/mm dimension inputs stay in the fixed `toFixed(1)` form (see
 * src/lib/units.ts) so a plan reads the same in every locale.
 */
export function formatNumber(locale: Locale, value: number, options?: Intl.NumberFormatOptions): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(INTL_LOCALES[locale] ?? INTL_LOCALES[DEFAULT_LOCALE], options).format(value);
}

/**
 * Locale-aware date/time formatting for customer-facing timestamps (a saved
 * project, a credit movement).
 *
 * Arabic goes through `ar-MA-u-nu-latn` like every other figure, so a Moroccan
 * artisan reads Western digits in an Arabic sentence. A timestamp that does not
 * parse renders as an em dash rather than as "Invalid Date".
 */
export function formatDateTime(
  locale: Locale,
  value: string | number | Date,
  options: Intl.DateTimeFormatOptions
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(INTL_LOCALES[locale] ?? INTL_LOCALES[DEFAULT_LOCALE], options).format(date);
}

/**
 * Runs before the body paints so the document direction and language are right
 * on the first frame, including for a returning Arabic visitor. It reads only
 * the persisted preference and only accepts the offered codes, so nothing from
 * storage or cookies can reach the DOM unvalidated — and a withdrawn locale
 * resolves to the default here exactly as it does in the provider.
 */
export const localeInitScript = `(function(){try{var a=${JSON.stringify(SELECTABLE_LOCALES)};var k=${JSON.stringify(
  LOCALE_STORAGE_KEY
)};var l=null;try{l=window.localStorage.getItem(k);}catch(e){}
if(a.indexOf(l)<0){var m=document.cookie.match(new RegExp('(?:^|; )'+k+'=([^;]*)'));l=m?decodeURIComponent(m[1]):null;}
if(a.indexOf(l)<0){l=${JSON.stringify(DEFAULT_LOCALE)};}
var d=document.documentElement;d.lang=l;d.dir=(l==='ar')?'rtl':'ltr';}catch(e){}})();`;
