'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Camera, CircleCheck, Mail, MessageCircle, Play, Smartphone } from 'lucide-react';
import { QatlIALogo } from '@/components/QatlIALogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { LocaleSwitcher, useLocale } from '@/components/LocaleProvider';
import { formatNumber, type Locale } from '@/i18n';
import { CREDIT_PACKS, PACK_IDS, formatPrice, packPrice } from '@/lib/billing/catalog';
import { catalogPriceIn, type AppCurrency } from '@/lib/currency';
import { useCurrency } from '@/components/CurrencySwitcher';
import { creditPackLabelKeys } from '@/i18n/domain';
import { SIGNUP_FREE_CREDITS } from '@/lib/billing/policy';
import { FAQ_ORDER, faqVars } from '@/lib/landing-faq';
import { blogIndexPath, isBlogLang } from '@/lib/blog/paths';
import { COMPARATIF_LINK_LABELS, COMPARATIF_PATHS } from '@/lib/comparatif-path';
import { SUPPORT_EMAIL, supportMailto, supportWhatsAppUrl } from '@/lib/support';
import { STORE_APP_URL } from '@/lib/store-app';
import { whatsappLink } from '@/lib/whatsapp/site-contact';
import { formatStatForDisplay, type PublicStats } from '@/lib/stats/display';
import './landing-hero.css';

/**
 * Every figure printed on this page is read from the code or the database
 * that backs it: the sign-up grant, the billing catalog (`CREDIT_PACKS`), the
 * daily key figures (public_stats()), and the one real job the hero shows.
 * Nothing here is a marketing round number.
 */
const FREE_VISION_CREDITS = SIGNUP_FREE_CREDITS;

/**
 * The job the hero demo shows: a real handwritten sheet
 * (public/landing/fiche-887.png) and the plan QatliA computed for it
 * (public/landing/plan-887.webp).
 */
const DEMO_JOB = { lines: 8, pieces: 27, panelHeightCm: 278, panelWidthCm: 208, costMad: 887.09 } as const;

/**
 * The « QatliA de A à Z » tutorial on the @Qatlia YouTube channel, one per
 * language. Played from the start, and only loaded when the visitor clicks.
 */
const TUTORIAL_VIDEOS: Record<Locale, string> = {
  fr: 'rpPj1KqF14I',
  en: 'gwDckSTtUB4',
  ar: '_74bs_X2cuE',
};

/** The four totals shown as « +N »; the offcut value has its own card. */
const KEY_FIGURES = [
  { key: 'users', of: (s: PublicStats) => s.users },
  { key: 'plans', of: (s: PublicStats) => s.plans },
  { key: 'sheets', of: (s: PublicStats) => s.sheetsRead },
  { key: 'offcuts', of: (s: PublicStats) => s.reusableOffcuts },
] as const;

const STEPS = ['one', 'two', 'three', 'four'] as const;

const PROOF = [
  { key: 'photo', tone: 'text-amber-700 dark:text-brand-400' },
  { key: 'edges', tone: 'text-slate-900 dark:text-white' },
  { key: 'pdf', tone: 'text-emerald-700 dark:text-emerald-400' },
] as const;

const VIDEO_CHECKS = ['handwritten', 'edges', 'failed'] as const;

/** Line icons drawn for this page (amber, 18 px), one per feature. */
const FEATURE_ICONS = {
  kerf: <path d="M4 4v16M20 4v16M9 12h6" />,
  grain: <path strokeLinecap="round" d="M3 8c3-2 6 2 9 0s6-2 9 0M3 13c3-2 6 2 9 0s6-2 9 0M3 18c3-2 6 2 9 0s6-2 9 0" />,
  edges: (
    <>
      <rect x="4" y="6" width="16" height="12" strokeDasharray="3 3" />
      <path d="M4 6v12M4 6h16" strokeWidth="3" />
    </>
  ),
  waste: (
    <>
      <rect x="3" y="4" width="18" height="16" />
      <path d="M12 4v16M3 12h9" />
      <path d="M15 15h3v3" strokeDasharray="2 2" />
    </>
  ),
  report: <path strokeLinejoin="round" d="M6 2h9l5 5v15H6zM15 2v5h5M9 13h8M9 17h6" />,
  langs: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </>
  ),
} as const;

const FEATURES = Object.keys(FEATURE_ICONS) as (keyof typeof FEATURE_ICONS)[];

const h2Class = 'text-[28px] sm:text-[32px] leading-[1.15] font-extrabold tracking-[-0.025em] text-slate-900 dark:text-white';
const subClass = 'mt-2.5 text-base leading-relaxed text-slate-600 dark:text-slate-400';
const cardClass = 'rounded-lg border border-slate-200 bg-white dark:border-studio-border dark:bg-studio-panel';
const btnBase = 'inline-flex items-center justify-center gap-2 rounded-md font-mono font-bold whitespace-nowrap transition-colors';
const btnAmber = `${btnBase} bg-amber-700 text-white hover:bg-amber-800 dark:bg-brand-400 dark:text-slate-950 dark:hover:bg-brand-500`;
const btnLine = `${btnBase} bg-white text-slate-900 font-medium ring-1 ring-inset ring-slate-300 hover:bg-slate-100 dark:bg-transparent dark:text-slate-100 dark:ring-studio-border dark:hover:bg-studio-field`;

/** The tutorial in the page's language: a poster first, the YouTube player once clicked. */
function TutorialVideo({ locale }: { locale: Locale }) {
  const { t } = useLocale();
  const videoId = TUTORIAL_VIDEOS[locale];
  const [playing, setPlaying] = useState(false);
  // Switching language mid-video shows the new language's poster.
  useEffect(() => setPlaying(false), [videoId]);

  return (
    <div id="video" className="relative scroll-mt-24 aspect-video lg:aspect-auto lg:min-h-[360px] overflow-hidden bg-slate-900" data-testid="tutorial-video">
      {playing ? (
        <iframe
          className="absolute inset-0 h-full w-full"
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&start=0&rel=0`}
          title={t('video.posterTitle')}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      ) : (
        <>
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label={t('video.play')}
            className="group absolute inset-0 flex flex-col items-center justify-center gap-4 text-center"
          >
            <img src="/landing/video-poster.webp" alt="" className="absolute inset-0 h-full w-full object-cover opacity-20" loading="lazy" />
            <span className="relative flex h-[76px] w-[76px] items-center justify-center rounded-full bg-brand-400 shadow-2xl shadow-black/50 transition-transform group-hover:scale-105">
              <Play className="h-[30px] w-[30px] fill-slate-900 text-slate-900" aria-hidden="true" />
            </span>
            <span className="relative px-6">
              <span className="block text-xl font-bold tracking-[-0.01em] text-white">{t('video.posterTitle')}</span>
              <span className="mt-1.5 block font-mono text-xs text-slate-300">{t('video.posterSub')}</span>
            </span>
          </button>
          <a
            href={`https://www.youtube.com/watch?v=${videoId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="absolute bottom-3.5 start-4 inline-flex items-center gap-2 rounded bg-slate-900/75 px-2.5 py-1.5 font-mono text-[11px] text-white hover:bg-slate-900"
          >
            <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
              <rect width="16" height="12" rx="3" fill="#FF0000" />
              <path d="M6.5 3.5v5l4-2.5z" fill="#FFFFFF" />
            </svg>
            {t('video.youtube')}
          </a>
        </>
      )}
    </div>
  );
}

/**
 * The hero card: the real sheet is photographed, then its cutting plan sweeps in over it.
 * The plan's cost was computed in dirhams; another currency shows it at the
 * catalog rate the atelier uses for panel prices.
 */
function HeroDemo({ currency }: { currency: AppCurrency }) {
  const { t, locale } = useLocale();
  const panel = { size: `${DEMO_JOB.panelHeightCm} × ${DEMO_JOB.panelWidthCm}` };
  const cost = formatNumber(locale, catalogPriceIn(DEMO_JOB.costMad, currency), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const unit = t(`currency.unit.${currency}`);

  return (
    <div className={`${cardClass} overflow-hidden border-slate-300 shadow-[0_20px_40px_-24px_rgba(15,23,42,0.35)]`} data-testid="hero-demo">
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-slate-200 bg-slate-100 px-4 py-2 font-mono text-[11px] dark:border-studio-border dark:bg-studio-field">
        <span className="font-bold uppercase text-amber-700 dark:text-brand-400">{t('hero.demo.strip')}</span>
        <span className="font-semibold text-emerald-700 dark:text-emerald-400">{t('hero.demo.noTyping')}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-slate-200 px-4 py-2.5 dark:border-studio-border">
        <span className="flex items-center gap-2 font-mono text-xs font-semibold text-slate-900 dark:text-white">
          <span className="h-2 w-2 rounded-full bg-emerald-700" aria-hidden="true" />
          {t('hero.demo.realResult', panel)}
        </span>
        <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">{t('hero.demo.flow')}</span>
      </div>

      <div className="lp-demo mx-4 my-3 rounded-md border border-slate-300 dark:border-studio-border">
        <div className="lp-scene" dir="ltr">
          <img
            src="/landing/fiche-887.png"
            alt={t('hero.demo.sheetAlt', { lines: DEMO_JOB.lines })}
            width={410}
            height={465}
            className="lp-sheet"
          />
        </div>
        <span className="absolute top-2.5 start-2.5 rounded bg-slate-900/80 px-2 py-1 font-mono text-[10px] font-bold uppercase text-white">
          {t('hero.demo.sheetChip')}
        </span>
        <div className="lp-viewfinder" aria-hidden="true">
          <i className="tl" />
          <i className="tr" />
          <i className="bl" />
          <i className="br" />
          <span className="lp-shutter"><b /></span>
        </div>
        <span className="lp-flash" aria-hidden="true" />
        <div className="lp-reveal">
          <div className="lp-scene" dir="ltr">
            <div className="lp-plan">
              <img
                src="/landing/plan-887.webp"
                alt={t('hero.demo.planAlt', { pieces: DEMO_JOB.pieces })}
                width={897}
                height={1054}
              />
            </div>
          </div>
          <span className="absolute top-2.5 start-2.5 rounded bg-amber-700 px-2 py-1 font-mono text-[10px] font-bold uppercase text-white">
            {t('hero.demo.planChip')}
          </span>
        </div>
        <span className="lp-scanline" aria-hidden="true" />
        <span className="lp-snapped inline-flex items-center gap-2 rounded-full bg-emerald-700 px-3 py-1.5 font-mono text-[11px] font-bold text-white shadow-lg" aria-hidden="true">
          <Camera className="h-[15px] w-[15px]" strokeWidth={2.2} />
          {t('hero.demo.snapped')}
        </span>
      </div>

      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-slate-200 px-4 pb-3.5 pt-2.5 font-mono text-[11px] dark:border-studio-border">
        <span className="text-slate-600 dark:text-slate-400">{t('hero.demo.summary', { lines: DEMO_JOB.lines, pieces: DEMO_JOB.pieces })}</span>
        <span className="font-bold text-amber-700 dark:text-brand-400">{t('hero.demo.cost', { amount: cost, unit })}</span>
      </div>
    </div>
  );
}

/** The daily key figures; a figure the database could not give is left out, and the section with none. */
function KeyFigures({ stats, currency }: { stats: PublicStats; currency: AppCurrency }) {
  const { t, locale } = useLocale();
  const figures = KEY_FIGURES.map((f) => ({ key: f.key, text: formatStatForDisplay(f.of(stats), locale) })).filter(
    (f): f is { key: (typeof KEY_FIGURES)[number]['key']; text: string } => f.text !== null,
  );
  // Counted in dirhams; another currency at the catalog rate, like the panel prices.
  const value = formatStatForDisplay(catalogPriceIn(stats.reusableOffcutValueMad, currency), locale);
  const basis = stats.offcutValueBasis;
  const unit = t(`currency.unit.${currency}`);

  return (
    <section id="chiffres" className="scroll-mt-20 border-b border-slate-200 bg-white dark:border-studio-border dark:bg-studio-panel/40">
      <div className="mx-auto max-w-[1240px] px-6 py-14">
        <h2 className="text-[22px] font-bold tracking-[-0.01em] text-slate-900 dark:text-white">{t('stats.title')}</h2>
        <p className="mt-1.5 font-mono text-xs text-slate-600 dark:text-slate-400">{t('stats.subtitle')}</p>
        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:auto-cols-fr lg:grid-flow-col" data-testid="key-figures">
          {figures.map((f) => (
            <div key={f.key} className={`${cardClass} px-[18px] pb-4 pt-[18px]`}>
              <p className="text-[13px] text-slate-700 dark:text-slate-300">{t(`stats.${f.key}.label`)}</p>
              <p className="mt-2.5 font-mono text-[28px] font-semibold tabular-nums text-slate-900 dark:text-white">{f.text}</p>
              <p className="mt-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">{t(`stats.${f.key}.hint`)}</p>
            </div>
          ))}
          {value && (
            <div className="col-span-2 rounded-lg border border-emerald-700/35 bg-emerald-50 px-[18px] pb-4 pt-[18px] md:col-span-1 dark:border-emerald-400/30 dark:bg-emerald-950/40">
              <p className="text-[13px] text-emerald-900 dark:text-emerald-200">{t('stats.value.label')}</p>
              <p className="mt-2.5 whitespace-nowrap font-mono text-[28px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {value}
                <span className="ms-1.5 text-[15px]">{unit}</span>
              </p>
              <p className="mt-2 font-mono text-[11px] text-emerald-900 dark:text-emerald-200">{t('stats.value.hint')}</p>
            </div>
          )}
        </div>
        {value && (
          <p className="mt-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
            {t('stats.valueNote', {
              price: formatNumber(locale, catalogPriceIn(basis.panelPriceMad, currency)),
              unit,
              size: `${basis.panelHeightCm} × ${basis.panelWidthCm}`,
            })}
          </p>
        )}
      </div>
    </section>
  );
}

/** `homeHref`: where the logo leads — the Arabic page links back to itself, not to /. */
export default function LandingPage({
  homeHref = '/',
  stats = null,
  serverCurrency = 'MAD',
}: {
  homeHref?: string;
  stats?: PublicStats | null;
  /** The page's own currency (`LANDING_CURRENCY`), shown until the visitor's is known. */
  serverCurrency?: AppCurrency;
}) {
  const { t, locale } = useLocale();
  // Every amount in the visitor's currency (from their country, or their
  // choice): pack prices, demo cost, offcut value, FAQ. The server render uses
  // the page's own: dirhams on / and /ar, dollars on /en.
  const currency = useCurrency().currency ?? serverCurrency;
  // Same order and same values as the page's FAQPage JSON-LD (src/lib/seo.ts).
  const faqValues = faqVars(locale, currency);
  const showFigures =
    stats !== null &&
    (KEY_FIGURES.some((f) => formatStatForDisplay(f.of(stats), locale) !== null) ||
      formatStatForDisplay(stats.reusableOffcutValueMad, locale) !== null);

  const navLinks = [
    ...(showFigures ? [{ href: '#chiffres', label: t('nav.keyFigures') }] : []),
    { href: '#comment-ca-marche', label: t('nav.howItWorks') },
    { href: '#tarifs', label: t('nav.pricing') },
    { href: '#faq', label: t('nav.faq') },
  ];
  // The blog in the page's language: /blog, /ar/blog or /en/blog.
  const blogHref = blogIndexPath(isBlogLang(locale) ? locale : 'fr');
  const comparatifLocale = isBlogLang(locale) ? locale : 'fr';

  return (
    <div className="lp-root min-h-screen overflow-x-hidden bg-slate-50 font-body text-slate-900 antialiased dark:bg-studio-canvas dark:text-slate-100">
      {/* Navigation — wraps to two tidy rows on narrow screens instead of
          clipping. The anchor nav only appears from `md` up. */}
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/90 backdrop-blur-xl dark:border-studio-border dark:bg-studio-canvas/80">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2.5 sm:h-16 sm:px-6 sm:py-0">
          <Link href={homeHref} className="me-auto flex shrink-0 items-center gap-2 md:me-6" aria-label={t('nav.brandAria')}>
            <div className="text-brand-400"><QatlIALogo size="md" /></div>
            <span className="font-mono text-lg font-bold tracking-[-0.02em] text-slate-900 dark:text-white">
              Qatli<span className="text-amber-700 dark:text-brand-400">A</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-7 md:me-auto md:flex">
            {navLinks.map((link) => (
              <a key={link.href} href={link.href} className="text-sm font-medium text-slate-600 transition-colors hover:text-amber-700 dark:text-slate-300 dark:hover:text-brand-400">
                {link.label}
              </a>
            ))}
            {/* From lg only: at md the row has no room left for a fifth entry. */}
            <Link href={blogHref} className="hidden text-sm font-medium text-slate-600 transition-colors hover:text-amber-700 lg:inline dark:text-slate-300 dark:hover:text-brand-400">
              {t('nav.blog')}
            </Link>
          </nav>
          <Link href="/auth/login" className="whitespace-nowrap text-xs font-medium text-slate-600 transition-colors hover:text-slate-900 sm:text-sm dark:text-slate-300 dark:hover:text-white">
            {t('nav.login')}
          </Link>
          <LocaleSwitcher />
          <ThemeToggle className="hidden sm:inline-flex" />
          <Link href="/atelier" className={`${btnAmber} ms-auto shrink-0 px-3.5 py-2 text-xs sm:ms-0`}>
            <span className="sm:hidden">{t('nav.tryFreeShort')}</span>
            <span className="hidden sm:inline">{t('nav.tryFree')}</span>
          </Link>
        </div>
      </header>

      {/* Hero — the promise on one side, the proof on the other: the real
          sheet photographed and turned into its cutting plan. On a phone the
          demo comes right under the title, so it shows on the first screen
          without scrolling; from lg the text is one column beside it. */}
      <section className="border-b border-slate-200 bg-slate-50 dark:border-studio-border dark:bg-studio-canvas">
        <div className="mx-auto grid max-w-[1240px] gap-6 px-6 pb-16 pt-8 sm:gap-10 sm:pb-20 sm:pt-[72px] lg:grid-cols-2 lg:grid-rows-[auto_auto] lg:gap-x-14 lg:gap-y-0">
          <div className="lg:col-start-1 lg:row-start-1 lg:self-end">
            <span className="inline-flex items-center rounded border border-amber-700/30 bg-[#FDF3E7] px-3 py-1 font-mono text-xs font-semibold text-amber-700 dark:bg-brand-400/10 dark:text-brand-400">
              {t('hero.badge')}
            </span>
            <h1 className="mt-4 text-[36px] sm:mt-6 font-extrabold leading-[1.04] tracking-[-0.035em] text-slate-900 sm:text-5xl lg:text-[44px] xl:text-5xl dark:text-white">
              {t('hero.titleLead')}
              <br />
              <span className="text-amber-700 xl:whitespace-nowrap dark:text-brand-400">{t('hero.titleHighlight')}</span>
            </h1>
          </div>
          <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center">
            <HeroDemo currency={currency} />
          </div>
          <div className="lg:col-start-1 lg:row-start-2 lg:self-start">
            <p className="max-w-[520px] text-lg lg:mt-6 leading-relaxed text-slate-600 dark:text-slate-400">{t('hero.subtitle')}</p>
            <div className="mt-8 flex flex-wrap gap-2.5">
              <Link href="/atelier" className={`${btnAmber} px-4 py-3 text-[13px]`}>
                <Camera className="h-[18px] w-[18px]" aria-hidden="true" />
                {t('hero.ctaPrimary')}
              </Link>
              <a href="#video" className={`${btnLine} px-4 py-3 text-[13px]`}>
                <Play className="h-4 w-4 fill-amber-700 text-amber-700 dark:fill-brand-400 dark:text-brand-400" aria-hidden="true" />
                {t('hero.ctaVideo')}
              </a>
              <a href={STORE_APP_URL} target="_blank" rel="noopener noreferrer" className={`${btnLine} px-4 py-3 text-[13px]`}>
                <Smartphone className="h-[18px] w-[18px] text-amber-700 dark:text-brand-400" aria-hidden="true" />
                {t('androidApp.cta')}
              </a>
            </div>
            <p className="mt-3 text-[13px] text-slate-600 dark:text-slate-400">{t('hero.note', { count: FREE_VISION_CREDITS })}</p>
            <dl className="mt-8 grid max-w-[520px] grid-cols-3 gap-4 border-t border-slate-300 pt-5 dark:border-studio-border">
              {PROOF.map((p) => (
                <div key={p.key} className="flex flex-col-reverse">
                  <dt className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">{t(`hero.proof.${p.key}.label`)}</dt>
                  <dd className={`font-mono text-lg font-bold sm:text-xl ${p.tone}`}>{t(`hero.proof.${p.key}.value`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {showFigures && stats && <KeyFigures stats={stats} currency={currency} />}

      {/* How it works — the tutorial first, then the four steps it walks through. */}
      <section id="comment-ca-marche" className="scroll-mt-20 border-b border-slate-200 dark:border-studio-border">
        <div className="mx-auto max-w-[1240px] px-6 py-20 sm:py-[88px]">
          <h2 className={h2Class}>{t('steps.title')}</h2>
          <p className={subClass}>{t('steps.subtitle')}</p>
          <div className={`${cardClass} mt-9 grid overflow-hidden border-slate-300 lg:grid-cols-[1.15fr_1fr]`}>
            <TutorialVideo locale={locale} />
            <div className="flex flex-col justify-center px-6 py-8 sm:px-9 sm:py-10">
              <h3 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-slate-900 sm:text-[26px] dark:text-white">{t('video.title')}</h3>
              <p className="mt-4 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">{t('video.body')}</p>
              <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
                {VIDEO_CHECKS.map((key) => (
                  <li key={key} className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CircleCheck className="h-4 w-4" strokeWidth={2.4} aria-hidden="true" />
                    {t(`video.checks.${key}`)}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <ol className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="steps-list">
            {STEPS.map((step) => (
              <li key={step} className={`${cardClass} px-[22px] pb-6 pt-[22px]`}>
                <span className="font-mono text-xs font-bold text-amber-700 dark:text-brand-400">{t(`steps.${step}.tag`)}</span>
                <h3 className="mt-3.5 text-[17px] font-bold text-slate-900 dark:text-white">{t(`steps.${step}.title`)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{t(`steps.${step}.desc`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="fonctionnalites" className="scroll-mt-20 border-b border-slate-200 bg-white dark:border-studio-border dark:bg-studio-panel/40">
        <div className="mx-auto max-w-[1240px] px-6 py-20 sm:py-[88px]">
          <h2 className={h2Class}>{t('features.title')}</h2>
          <p className={subClass}>{t('features.subtitle')}</p>
          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((key) => (
              <article key={key} className="rounded-lg border border-slate-200 bg-slate-50 p-6 dark:border-studio-border dark:bg-studio-panel">
                <span className="flex h-[34px] w-[34px] items-center justify-center rounded-md bg-amber-700/10 text-amber-700 dark:bg-brand-400/10 dark:text-brand-400" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    {FEATURE_ICONS[key]}
                  </svg>
                </span>
                <h3 className="mt-4 text-[17px] font-bold text-slate-900 dark:text-white">{t(`features.${key}.title`)}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{t(`features.${key}.desc`)}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing — prices and allowances are read from src/lib/billing/catalog.ts,
          in the visitor's currency, so a card can never quote an amount the
          checkout does not charge. The highlighted pack is the catalog's. */}
      <section id="tarifs" className="scroll-mt-20 border-b border-slate-200 dark:border-studio-border">
        <div className="mx-auto max-w-[1240px] px-6 py-20 sm:py-[88px]">
          <h2 className={h2Class}>{t('pricing.title')}</h2>
          <p className={subClass}>{t('pricing.subtitle')}</p>
          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="pricing-packs">
            {PACK_IDS.map((id) => {
              const pack = CREDIT_PACKS[id];
              const labels = creditPackLabelKeys(id);
              const price = packPrice(pack, currency);
              const perAnalysis = Math.round((price / pack.credits) * 100) / 100;
              return (
                <article
                  key={id}
                  className={`flex flex-col rounded-lg bg-white dark:bg-studio-panel ${
                    pack.highlight
                      ? 'border-2 border-amber-700 p-[22px] shadow-[0_16px_32px_-20px_rgba(180,83,9,0.45)] dark:border-brand-400'
                      : 'border border-slate-200 p-6 dark:border-studio-border'
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className={`font-mono text-xs font-bold uppercase ${pack.highlight ? 'text-amber-700 dark:text-brand-400' : 'text-slate-600 dark:text-slate-400'}`}>
                      {t(labels.name)}
                    </span>
                    {pack.highlight && (
                      <span className="rounded bg-amber-700 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-white dark:bg-brand-400 dark:text-slate-950">
                        {t('pricing.popular')}
                      </span>
                    )}
                  </span>
                  <p className="mt-4 font-mono text-[34px] font-semibold leading-none tabular-nums text-slate-900 dark:text-white" dir="ltr" translate="no">
                    {formatPrice(price, currency)}
                  </p>
                  <p className="mt-2 font-mono text-xs text-slate-600 dark:text-slate-400">
                    {t('pricing.perAnalysis', { count: pack.displayCredits, price: formatPrice(perAnalysis, currency) })}
                  </p>
                  <p className="mt-3.5 min-h-[44px] flex-grow text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    {t(labels.description, { count: pack.credits })}
                  </p>
                  <Link href="/credits" className={`${pack.highlight ? btnAmber : btnLine} mt-5 px-3.5 py-2.5 text-[13px]`}>
                    {t('pricing.packCta')}
                  </Link>
                </article>
              );
            })}
          </div>
          <div className={`${cardClass} mt-4 flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-5`}>
            <span className="font-mono text-xs font-bold uppercase text-emerald-700 dark:text-emerald-400">{t('pricing.freeName')}</span>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">{t('pricing.freeLine', { count: FREE_VISION_CREDITS })}</p>
            <Link href="/signup" className={`${btnLine} px-3.5 py-2 text-[13px] sm:ms-auto`}>
              {t('pricing.freeCta')}
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ — verifiable answers only: every entry describes real app behaviour. */}
      <section id="faq" className="scroll-mt-20 border-b border-slate-200 bg-white dark:border-studio-border dark:bg-studio-panel/40">
        <div className="mx-auto grid max-w-[1240px] gap-10 px-6 py-20 sm:py-[88px] lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
          <div>
            <h2 className={h2Class}>{t('faq2.title')}</h2>
            <p className={subClass}>{t('faq2.subtitle')}</p>
            <p className="mt-5 flex flex-wrap gap-2.5">
              <a href={supportWhatsAppUrl(t('support.prefill'))} target="_blank" rel="noopener noreferrer" className={`${btnLine} px-3.5 py-2 text-[13px]`}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                WhatsApp
              </a>
              <a href={supportMailto()} dir="ltr" className={`${btnLine} px-3.5 py-2 text-[13px]`}>
                <Mail className="h-4 w-4" aria-hidden="true" />
                {SUPPORT_EMAIL}
              </a>
            </p>
          </div>
          <div className="border-b border-slate-200 dark:border-studio-border">
            {FAQ_ORDER.map((i) => (
              <div key={i} className="border-t border-slate-200 py-5 dark:border-studio-border">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{t(`faq2.q${i}`, faqValues)}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{t(`faq2.a${i}`, faqValues)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1240px] px-6 py-16 sm:py-[72px]">
        <div className="flex flex-col gap-8 rounded-xl bg-slate-900 p-8 sm:p-12 lg:flex-row lg:items-center lg:justify-between lg:gap-10 dark:bg-[#0B1424] dark:ring-1 dark:ring-studio-border">
          <div>
            <h2 className="text-[28px] font-extrabold leading-[1.15] tracking-[-0.025em] text-white sm:text-[32px]">{t('finalCta.title')}</h2>
            <p className="mt-3 max-w-[560px] text-base leading-relaxed text-slate-300">{t('finalCta.body', { count: FREE_VISION_CREDITS })}</p>
          </div>
          <div className="flex flex-none flex-wrap gap-3">
            <Link href="/atelier" className={`${btnBase} bg-brand-400 px-5 py-3 text-sm text-slate-900 hover:bg-brand-500`}>
              {t('finalCta.button')}
            </Link>
            <a
              href={whatsappLink('general', locale)}
              target="_blank"
              rel="noopener noreferrer"
              className={`${btnBase} px-5 py-3 text-sm text-white ring-1 ring-inset ring-white/30 hover:bg-white/10`}
            >
              {t('finalCta.whatsapp')}
            </a>
          </div>
        </div>
      </section>

      {/* Footer — the legal row is what Creem's store review looks for. */}
      <footer className="border-t border-slate-200 bg-white dark:border-studio-border dark:bg-studio-panel/40">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-4 px-6 py-6 font-mono text-xs text-slate-600 md:flex-row md:items-center md:justify-between dark:text-slate-400">
          <span suppressHydrationWarning>
            © {new Date().getFullYear()} {t('footer.brand')} (qatlia.ma) · {t('footer.tagline')}
          </span>
          <nav aria-label={t('legal.otherDocs')} className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href={blogHref} className="hover:text-amber-700 dark:hover:text-brand-400">{t('nav.blog')}</Link>
            {/* The software comparison, in the page's language. */}
            <Link href={COMPARATIF_PATHS[comparatifLocale]} className="hover:text-amber-700 dark:hover:text-brand-400">
              {COMPARATIF_LINK_LABELS[comparatifLocale]}
            </Link>
            <a href={STORE_APP_URL} target="_blank" rel="noopener noreferrer" className="hover:text-amber-700 dark:hover:text-brand-400">{t('androidApp.link')}</a>
            <Link href="/terms" className="hover:text-amber-700 dark:hover:text-brand-400">{t('legal.nav.terms')}</Link>
            <Link href="/privacy" className="hover:text-amber-700 dark:hover:text-brand-400">{t('legal.nav.privacy')}</Link>
            <Link href="/refund" className="hover:text-amber-700 dark:hover:text-brand-400">{t('legal.nav.refund')}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
