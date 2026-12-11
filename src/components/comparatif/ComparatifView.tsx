import type { Metadata } from 'next';
import Link from 'next/link';
import { QatlIALogo } from '@/components/QatlIALogo';
import { JsonLd } from '@/components/JsonLd';
import { QatliaPriceCell } from '@/components/comparatif/QatliaPriceCell';
import {
  COMPARATIF_CONTENTS,
  COMPARATIF_TITLES,
  comparatifFaq,
  comparatifJsonLd,
  comparatifMetadata,
  comparatifPayment,
  type ComparatifLocale,
  type RichLine,
} from '@/lib/comparatif';
import { cardPaymentShown } from '@/lib/billing/payment-methods';
import { comparatifPackRows } from '@/lib/comparatif-prices';
import { blogHomePath, blogIndexPath } from '@/lib/blog/paths';
import { translate } from '@/i18n';
import { SUPPORT_EMAIL, SUPPORT_PHONE_E164, supportMailto, supportWhatsAppUrl } from '@/lib/support';
import { OG_IMAGE } from '@/app/site-shell';
// The article styles of the blog (.blog-prose): same reading comfort, tables included.
import '@/components/blog/blog.css';

/*
 * The software comparison, the same layout in French, English and Arabic.
 * Every sentence lives in src/lib/comparatif.ts (the FAQ there also feeds the
 * JSON-LD); this file only lays the page out.
 */

export function comparatifPageMetadata(locale: ComparatifLocale): Metadata {
  const base = comparatifMetadata(locale);
  return { ...base, openGraph: { ...base.openGraph, images: [{ ...OG_IMAGE, alt: COMPARATIF_CONTENTS[locale].ogImageAlt }] } };
}

function Rich({ line }: { line: RichLine }) {
  return (
    <>
      {line.strong && <strong>{line.strong}</strong>}
      {line.text}
    </>
  );
}

const scroll = 'overflow-x-auto rounded-xl border border-studio-border';

export function ComparatifView({ locale }: { locale: ComparatifLocale }) {
  const c = COMPARATIF_CONTENTS[locale];
  const packs = comparatifPackRows(locale);
  // The page is static: the owner's card switch is read when it is built (each deploy).
  const cardShown = cardPaymentShown(process.env.CARD_PAYMENT_SHOWN);
  const faq = comparatifFaq(cardShown, locale);
  const home = blogHomePath(locale);
  return (
    <div lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'} className="min-h-screen bg-studio-canvas text-slate-700 dark:text-slate-200">
      <JsonLd blocks={comparatifJsonLd(faq, locale)} />
      <header className="border-b border-studio-border/50">
        <div className="mx-auto flex h-14 max-w-4xl items-center gap-4 px-4 sm:px-6">
          <Link href={home} className="me-auto flex items-center gap-2" aria-label={c.breadcrumbHome}>
            <span className="text-brand-400">
              <QatlIALogo size="sm" />
            </span>
            <span className="font-display font-extrabold tracking-tight text-slate-900 dark:text-white">QatliA</span>
          </Link>
          <Link
            href={blogIndexPath(locale)}
            className="text-sm font-bold text-slate-700 hover:text-amber-700 dark:text-slate-200 dark:hover:text-brand-400"
          >
            {translate(locale, 'nav.blog')}
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
        <nav aria-label="Breadcrumb" className="text-xs text-slate-600 dark:text-slate-400">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <li>
              <Link href={home} className="hover:text-amber-700 dark:hover:text-brand-400">
                {c.breadcrumbHome}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="line-clamp-1">
              {c.breadcrumbCurrent}
            </li>
          </ol>
        </nav>

        <article className="blog-prose mt-6" data-testid="comparatif">
          <h1 className="!mt-0 text-3xl font-black leading-tight tracking-[-0.02em] text-slate-900 sm:text-4xl dark:text-white">
            {COMPARATIF_TITLES[locale]}
          </h1>
          <p>{c.intro}</p>

          <h2>{c.howToRead.title}</h2>
          {c.howToRead.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}

          <h2>{c.table.title}</h2>
          <div className={scroll}>
            <table className="!my-0 min-w-[760px]" data-testid="comparatif-table">
              <thead>
                <tr>
                  {c.table.headers.map((header) => (
                    <th key={header} scope="col">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.table.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.qatlia === 'price' ? <QatliaPriceCell locale={locale} /> : <Rich line={row.qatlia} />}</td>
                    <td>{row.cutlist}</td>
                    <td>{row.maxcut}</td>
                    <td>{row.opticut}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm">{c.table.note}</p>

          <h2>{c.photo.title}</h2>
          <p>{c.photo.lead}</p>
          <ul>
            {c.photo.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>{c.photo.conclusion}</p>

          <h2>{c.competitors.title}</h2>
          {c.competitors.entries.map((entry) => (
            <section key={entry.name}>
              <p>
                <strong>{entry.name}</strong>
                {entry.detail}
              </p>
              <ul>
                {entry.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}

          <h2>{c.choose.title}</h2>
          <ul>
            {c.choose.items.map((line) => (
              <li key={line.text}>
                <Rich line={line} />
              </li>
            ))}
          </ul>

          <h2>{c.qatlia.title}</h2>
          <p>{c.qatlia.intro}</p>
          <ul>
            {c.qatlia.items.map((line) => (
              <li key={line.strong}>
                <Rich line={line} />
              </li>
            ))}
          </ul>

          <h2>{c.audience.title}</h2>
          <ul>
            {c.audience.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>{c.audience.note}</p>

          <h2>{c.pricing.title}</h2>
          <p>{c.pricing.intro}</p>
          <div className={scroll}>
            <table className="!my-0" data-testid="comparatif-packs">
              <thead>
                <tr>
                  {c.pricing.headers.map((header) => (
                    <th key={header} scope="col">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {packs.map((pack) => (
                  <tr key={pack.id}>
                    <th scope="row">{pack.name}</th>
                    <td>{pack.credits}</td>
                    <td dir="ltr" className="whitespace-nowrap">{pack.mad}</td>
                    <td dir="ltr" className="whitespace-nowrap">{pack.eur}</td>
                    <td dir="ltr" className="whitespace-nowrap">{pack.usd}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>{comparatifPayment(cardShown, locale)}</p>

          <h2>{c.faqTitle}</h2>
          {faq.map((entry) => (
            <section key={entry.question} data-testid="comparatif-faq">
              <h3>{entry.question}</h3>
              <p>{entry.answer}</p>
            </section>
          ))}

          <h2>{c.cta.title}</h2>
          <p>
            {c.cta.body}
            <Link href="/signup" dir="ltr">
              {c.cta.signupLabel}
            </Link>
          </p>
          <p>
            {c.cta.contactLead}
            <a href={supportWhatsAppUrl()} dir="ltr">
              {SUPPORT_PHONE_E164}
            </a>
            {c.cta.emailLead}
            <a href={supportMailto()} dir="ltr">
              {SUPPORT_EMAIL}
            </a>
          </p>
          <p className="text-sm">
            <em>{c.footnote}</em>
          </p>
        </article>
      </main>
    </div>
  );
}
