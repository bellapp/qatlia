'use client';

import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import {
  ARABIC_VARIANT_HOMES,
  ARABIC_VARIANT_STORAGE_KEY,
  DEFAULT_ARABIC_VARIANT,
  DEFAULT_LOCALE,
  SELECTABLE_LOCALES,
  LOCALE_COOKIE_NAME,
  LOCALE_STORAGE_KEY,
  dirFor,
  formatNumber,
  isArabicVariant,
  isSelectableLocale,
  translate,
  translatePlural,
  type ArabicVariant,
  type Direction,
  type Locale,
  type PluralTranslationKey,
  type TranslationKey,
  type TranslationVars,
} from '@/i18n';
import { DEFAULT_CURRENCY } from '@/lib/currency';
import { useCurrency } from '@/components/currency-store';

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

interface LocaleContextValue {
  locale: Locale;
  /** Which Arabic, when `locale` is `ar`: Morocco's darija or standard Arabic. */
  variant: ArabicVariant;
  setLocale: (locale: Locale, variant?: ArabicVariant) => void;
  t: (key: TranslationKey, vars?: TranslationVars) => string;
  /** Plural-aware lookup: picks `<key>.one` or `<key>.many` for `count`. */
  tn: (key: PluralTranslationKey, count: number, vars?: TranslationVars) => string;
  /** Locale-aware figure formatting for amounts and counts (never for cm/mm geometry). */
  n: (value: number, options?: Intl.NumberFormatOptions) => string;
  dir: Direction;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  variant: DEFAULT_ARABIC_VARIANT,
  setLocale: () => {},
  t: (key, vars) => translate(DEFAULT_LOCALE, key, { currency: DEFAULT_CURRENCY, ...vars }),
  tn: (key, count, vars) => translatePlural(DEFAULT_LOCALE, key, count, { currency: DEFAULT_CURRENCY, ...vars }),
  n: (value, options) => formatNumber(DEFAULT_LOCALE, value, options),
  dir: dirFor(DEFAULT_LOCALE),
});

export function useLocale() {
  return useContext(LocaleContext);
}

// Applying the preference in a layout effect keeps it off the painted frame
// after hydration; on the server there is nothing to apply.
const useApplyEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function readPersistedLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isSelectableLocale(stored)) return stored;
  } catch {
    // Private-mode storage access can throw; the cookie mirror still applies.
  }
  const match = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE_NAME}=([^;]*)`));
  const fromCookie = match ? decodeURIComponent(match[1]) : null;
  return isSelectableLocale(fromCookie) ? fromCookie : DEFAULT_LOCALE;
}

function persistLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore: the cookie below is the fallback carrier of the preference.
  }
  document.cookie = `${LOCALE_COOKIE_NAME}=${locale}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; samesite=lax`;
}

function readPersistedVariant(): ArabicVariant {
  try {
    const stored = window.localStorage.getItem(ARABIC_VARIANT_STORAGE_KEY);
    if (isArabicVariant(stored)) return stored;
  } catch {
    // Same as the locale: the cookie mirror still applies.
  }
  const match = document.cookie.match(new RegExp(`(?:^|; )${ARABIC_VARIANT_STORAGE_KEY}=([^;]*)`));
  const fromCookie = match ? decodeURIComponent(match[1]) : null;
  return isArabicVariant(fromCookie) ? fromCookie : DEFAULT_ARABIC_VARIANT;
}

function persistVariant(variant: ArabicVariant): void {
  try {
    window.localStorage.setItem(ARABIC_VARIANT_STORAGE_KEY, variant);
  } catch {
    // Ignore: the cookie below carries it.
  }
  document.cookie = `${ARABIC_VARIANT_STORAGE_KEY}=${variant}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; samesite=lax`;
}

function applyDocumentLocale(locale: Locale): void {
  const root = document.documentElement;
  root.lang = locale;
  root.dir = dirFor(locale);
}

/** Where the default-locale site lives; a page pinned to another locale sends a
 *  visitor here when they pick a different language. */
const DEFAULT_LOCALE_HOME = '/';

export function LocaleProvider({
  children,
  pinnedLocale,
  pinnedVariant,
}: {
  children: React.ReactNode;
  /** Set by a route served in one language (`/ar`): its server HTML is already in
   *  that locale, so the stored preference must never override it after hydration. */
  pinnedLocale?: Locale;
  /** Which Arabic a pinned Arabic route speaks: `ma` at /ar, `std` at /ar-sa. */
  pinnedVariant?: ArabicVariant;
}) {
  // The server renders the default locale (or the pinned one), so the first client
  // render must too; an unpinned page adopts the stored preference right after hydration.
  const [locale, setLocaleState] = useState<Locale>(pinnedLocale ?? DEFAULT_LOCALE);
  const [variant, setVariantState] = useState<ArabicVariant>(pinnedVariant ?? DEFAULT_ARABIC_VARIANT);

  useApplyEffect(() => {
    if (pinnedLocale) {
      // The atelier and sign-up pages this one links to then open in the same language.
      persistLocale(pinnedLocale);
      if (pinnedVariant) persistVariant(pinnedVariant);
      return;
    }
    const persisted = readPersistedLocale();
    setLocaleState(persisted);
    setVariantState(readPersistedVariant());
    applyDocumentLocale(persisted);
  }, [pinnedLocale, pinnedVariant]);

  const setLocale = useCallback((next: Locale, nextVariant?: ArabicVariant) => {
    persistLocale(next);
    const arabic = next === 'ar' ? (nextVariant ?? DEFAULT_ARABIC_VARIANT) : null;
    if (arabic) persistVariant(arabic);
    if (pinnedLocale && (next !== pinnedLocale || (arabic !== null && pinnedVariant !== undefined && arabic !== pinnedVariant))) {
      // This URL only exists in the pinned language: each Arabic has its own
      // landing page, the other languages live on the main site.
      window.location.assign(arabic ? ARABIC_VARIANT_HOMES[arabic] : DEFAULT_LOCALE_HOME);
      return;
    }
    setLocaleState(next);
    if (arabic) setVariantState(arabic);
    applyDocumentLocale(next);
  }, [pinnedLocale, pinnedVariant]);

  // The account currency (ISO code) fills every `{currency}` a string carries
  // unless the caller passes its own: one currency for the whole account.
  const currency = useCurrency().currency ?? DEFAULT_CURRENCY;

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      variant,
      setLocale,
      t: (key: TranslationKey, vars?: TranslationVars) => translate(locale, key, { currency, ...vars }, variant),
      tn: (key: PluralTranslationKey, count: number, vars?: TranslationVars) =>
        translatePlural(locale, key, count, { currency, ...vars }, variant),
      n: (value: number, options?: Intl.NumberFormatOptions) => formatNumber(locale, value, options),
      dir: dirFor(locale),
    }),
    [locale, variant, setLocale, currency]
  );

  // The provider is always mounted: no subtree ever renders outside the context.
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/**
 * What the switcher lists: each locale, with Arabic offered twice (owner,
 * 2026-12-14): Morocco's darija (`ary`) and standard Arabic (`ar`).
 */
type LanguageOption = Exclude<Locale, 'ar'> | 'ary' | 'ar';
const LANGUAGE_OPTIONS: readonly LanguageOption[] = SELECTABLE_LOCALES.flatMap((l): LanguageOption[] =>
  l === 'ar' ? ['ary', 'ar'] : [l]
);

function optionOf(locale: Locale, variant: ArabicVariant): LanguageOption {
  if (locale !== 'ar') return locale;
  return variant === 'ma' ? 'ary' : 'ar';
}

/** Inline SVG country flags — emoji flags render as letter pairs (FR/GB/MA)
 *  on Windows Chrome, so real vector flags are the only cross-platform option.
 *  Standard Arabic belongs to no one country: it shows the letter ع instead. */
function LocaleFlag({ locale, className = '' }: { locale: LanguageOption; className?: string }) {
  // Each rendered UK flag needs its own clipPath id: the list shows several flags at once.
  const clipId = `uk-clip-${useId().replace(/:/g, '')}`;
  if (locale === 'fr') {
    return (
      <svg viewBox="0 0 3 2" className={className} aria-hidden="true">
        <rect width="1" height="2" fill="#0055A4" />
        <rect x="1" width="1" height="2" fill="#FFFFFF" />
        <rect x="2" width="1" height="2" fill="#EF4135" />
      </svg>
    );
  }
  if (locale === 'en') {
    return (
      <svg viewBox="0 0 60 30" className={className} aria-hidden="true">
        <clipPath id={clipId}>
          <rect width="60" height="30" rx="3" />
        </clipPath>
        <g clipPath={`url(#${clipId})`}>
          <rect width="60" height="30" fill="#012169" />
          <path d="M0,0 60,30 M60,0 0,30" stroke="#FFFFFF" strokeWidth="6" />
          <path d="M0,0 60,30 M60,0 0,30" stroke="#C8102E" strokeWidth="3.6" />
          <path d="M30,0 V30 M0,15 H60" stroke="#FFFFFF" strokeWidth="10" />
          <path d="M30,0 V30 M0,15 H60" stroke="#C8102E" strokeWidth="6" />
        </g>
      </svg>
    );
  }
  if (locale === 'ar') {
    return (
      <svg viewBox="0 0 60 42" className={className} aria-hidden="true">
        <rect width="60" height="42" rx="4" fill="#0F766E" />
        <text x="30" y="31" textAnchor="middle" fontSize="28" fontWeight="700" fill="#FFFFFF" fontFamily="sans-serif">ع</text>
      </svg>
    );
  }
  // Morocco: red field with green pentagram
  return (
    <svg viewBox="0 0 60 42" className={className} aria-hidden="true">
      <rect width="60" height="42" rx="4" fill="#C1272D" />
      <path
        d="M30 12 L32.35 20.45 L26 15.55 L34 15.55 L27.65 20.45 Z"
        fill="none"
        stroke="#006233"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
      <path
        d="M30 12 L33.6 24.4 L23.4 17.2 L36.6 17.2 L26.4 24.4 Z"
        fill="none"
        stroke="#006233"
        strokeWidth="1.6"
        strokeLinejoin="miter"
        strokeDasharray="0"
      />
    </svg>
  );
}

type ListPosition = { top: number; minWidth: number; left?: number; right?: number };

/** Select-only combobox (WAI-ARIA pattern): a native <select> cannot show the
 *  flags inside its options, so the list is rendered by hand. Focus stays on the
 *  button; the highlighted option is exposed through aria-activedescendant.
 *  The list is portalled to <body> with fixed positioning: headers host the
 *  switcher inside overflow-x-auto rows, which would clip an absolute popup. */
/**
 * `compact`: on a phone (below `sm`) only the flag shows, the language name
 * stays for screen readers. Asked for by the atelier header, where the toolbar
 * has ~91px at 360px wide; every other screen keeps the name.
 */
export function LocaleSwitcher({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  const { locale, variant, setLocale, t, dir } = useLocale();
  const current = optionOf(locale, variant);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<ListPosition | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-option-${index}`;

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = buttonRef.current;
      if (!button) return;
      const r = button.getBoundingClientRect();
      // Align the list with the button's leading edge: left in LTR, right in RTL.
      setPosition(
        dir === 'rtl'
          ? { top: r.bottom + 4, minWidth: r.width, right: document.documentElement.clientWidth - r.right }
          : { top: r.bottom + 4, minWidth: r.width, left: r.left }
      );
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, dir]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!buttonRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const openList = () => {
    setActive(Math.max(0, LANGUAGE_OPTIONS.indexOf(current)));
    setOpen(true);
  };

  const choose = (next: LanguageOption) => {
    if (next === 'ary') setLocale('ar', 'ma');
    else if (next === 'ar') setLocale('ar', 'std');
    else setLocale(next);
    setOpen(false);
  };

  // Enter and Space are handled on keydown (and Space's keyup click is cancelled)
  // so the button's native click never toggles the list a second time.
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const last = LANGUAGE_OPTIONS.length - 1;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((i) => Math.min(last, i + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case 'Home':
        e.preventDefault();
        setActive(0);
        break;
      case 'End':
        e.preventDefault();
        setActive(last);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(LANGUAGE_OPTIONS[active]);
        break;
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  };

  return (
    <div className={`inline-flex ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        role="combobox"
        data-testid="locale-switcher"
        aria-label={t('nav.languageAria')}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => {
          if (e.key === ' ') e.preventDefault();
        }}
        className="flex items-center gap-2 border border-slate-300 dark:border-studio-border hover:border-slate-400 dark:hover:border-studio-border-hover rounded-lg py-1 ps-2 pe-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/50 cursor-pointer transition-colors"
      >
        <LocaleFlag locale={current} className="w-5 h-3.5 rounded-[2px] shadow-sm shrink-0" />
        <span lang={locale} className={compact ? 'max-sm:sr-only' : undefined}>{t(`language.${current}`)}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && position && createPortal(
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          dir={dir}
          aria-label={t('nav.languageAria')}
          style={position}
          className="fixed w-max rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-studio-border shadow-lg shadow-black/10 dark:shadow-black/40 py-1 z-[100]"
        >
          {LANGUAGE_OPTIONS.map((candidate, index) => {
            const selected = candidate === current;
            return (
              <li
                key={candidate}
                id={optionId(index)}
                role="option"
                aria-selected={selected}
                data-locale={candidate}
                lang={candidate === 'ary' ? 'ar-MA' : candidate}
                // mousedown would blur the button before the click lands.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(candidate)}
                className={`flex items-center gap-2 px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                  index === active ? 'bg-slate-100 dark:bg-white/5' : ''
                } ${selected ? 'font-bold text-brand-600 dark:text-brand-400' : 'text-slate-700 dark:text-slate-200'}`}
              >
                <LocaleFlag locale={candidate} className="w-5 h-3.5 rounded-[2px] shadow-sm shrink-0" />
                <span className="flex-1">{t(`language.${candidate}`)}</span>
                <Check className={`w-3.5 h-3.5 ${selected ? '' : 'invisible'}`} aria-hidden="true" />
              </li>
            );
          })}
        </ul>,
        document.body
      )}
    </div>
  );
}
