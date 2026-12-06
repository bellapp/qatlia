/**
 * The blog pages: the list of articles and one article, in a fixed language.
 *
 * Server components: the article is HTML from the build, with no script of
 * its own. The wrapper carries the article's lang and dir, so a French
 * article stays left-to-right even for a visitor who chose Arabic for the app.
 */

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { QatlIALogo } from '@/components/QatlIALogo';
import { JsonLd } from '@/components/JsonLd';
import { formatDateTime } from '@/i18n';
import { SIGNUP_FREE_CREDITS } from '@/lib/billing/policy';
import { BLOG_COPY, fillCopy } from '@/lib/blog/copy';
import { blogHomePath, blogIndexPath, type BlogLang } from '@/lib/blog/paths';
import { getNeighbors, getPosts, getVersions, type BlogPost } from '@/lib/blog/posts';
import { blogIndexJsonLd, blogLangsWithPosts, blogPostJsonLd } from '@/lib/blog/seo';

function day(lang: BlogLang, value: string): string {
  return formatDateTime(lang, `${value}T12:00:00Z`, { dateStyle: 'long' });
}

function Shell({ lang, children, languages }: { lang: BlogLang; children: React.ReactNode; languages: { lang: BlogLang; href: string }[] }) {
  const copy = BLOG_COPY[lang];
  return (
    <div lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className="min-h-screen bg-studio-canvas text-slate-700 dark:text-slate-200">
      <header className="border-b border-studio-border/50">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-4 px-4 sm:px-6">
          <Link href={blogHomePath(lang)} className="me-auto flex items-center gap-2" aria-label={copy.home}>
            <span className="text-brand-400">
              <QatlIALogo size="sm" />
            </span>
            <span className="font-display font-extrabold tracking-tight text-slate-900 dark:text-white">QatliA</span>
          </Link>
          <Link href={blogIndexPath(lang)} className="text-sm font-bold text-slate-700 hover:text-amber-700 dark:text-slate-200 dark:hover:text-brand-400">
            {copy.blog}
          </Link>
          {languages.map((other) => (
            <Link
              key={other.lang}
              href={other.href}
              hrefLang={other.lang}
              lang={other.lang}
              className="text-sm text-slate-600 hover:text-amber-700 dark:text-slate-400 dark:hover:text-brand-400"
            >
              {BLOG_COPY[other.lang].langName}
            </Link>
          ))}
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">{children}</main>
    </div>
  );
}

function Breadcrumb({ lang, current }: { lang: BlogLang; current?: string }) {
  const copy = BLOG_COPY[lang];
  return (
    <nav aria-label="Breadcrumb" className="text-xs text-slate-600 dark:text-slate-400">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <li>
          <Link href={blogHomePath(lang)} className="hover:text-amber-700 dark:hover:text-brand-400">
            {copy.home}
          </Link>
        </li>
        <li aria-hidden="true">/</li>
        <li>
          {current ? (
            <Link href={blogIndexPath(lang)} className="hover:text-amber-700 dark:hover:text-brand-400">
              {copy.blog}
            </Link>
          ) : (
            <span aria-current="page">{copy.blog}</span>
          )}
        </li>
        {current && (
          <>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="line-clamp-1">
              {current}
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}

export function BlogIndexView({ lang }: { lang: BlogLang }) {
  const copy = BLOG_COPY[lang];
  const posts = getPosts(lang);
  const languages = blogLangsWithPosts()
    .filter((other) => other !== lang)
    .map((other) => ({ lang: other, href: blogIndexPath(other) }));

  return (
    <Shell lang={lang} languages={languages}>
      <JsonLd blocks={blogIndexJsonLd(lang)} />
      <Breadcrumb lang={lang} />
      <h1 className="mt-6 text-3xl font-black tracking-[-0.02em] text-slate-900 sm:text-4xl dark:text-white">{copy.indexTitle}</h1>
      <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-slate-400">{copy.indexLead}</p>

      {posts.length === 0 ? (
        <p className="mt-10 text-sm text-slate-600 dark:text-slate-400">{copy.empty}</p>
      ) : (
        <ul className="mt-10 space-y-4" data-testid="blog-list">
          {posts.map((post) => (
            <li key={post.slug} className="rounded-xl border border-studio-border bg-studio-panel p-5 sm:p-6">
              <h2 className="text-lg font-bold leading-snug text-slate-900 dark:text-white">
                <Link href={post.path} className="hover:text-amber-700 dark:hover:text-brand-400">
                  {post.title}
                </Link>
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{post.description}</p>
              <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <time dateTime={post.updated}>{fillCopy(copy.updated, { date: day(lang, post.updated) })}</time>
                <Link href={post.path} className="font-bold text-amber-700 hover:underline dark:text-brand-400">
                  {copy.readMore}
                </Link>
              </p>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

export function BlogArticleView({ post }: { post: BlogPost }) {
  const { lang } = post;
  const copy = BLOG_COPY[lang];
  const { older, newer } = getNeighbors(post);
  const languages = getVersions(post)
    .filter((version) => version.lang !== lang)
    .map((version) => ({ lang: version.lang, href: version.path }));
  // Arrows point the way the text reads.
  const Back = lang === 'ar' ? ArrowRight : ArrowLeft;
  const Forward = lang === 'ar' ? ArrowLeft : ArrowRight;

  return (
    <Shell lang={lang} languages={languages}>
      <JsonLd blocks={blogPostJsonLd(post)} />
      <article data-testid="blog-article">
        <Breadcrumb lang={lang} current={post.title} />
        <h1 className="mt-6 text-3xl font-black leading-tight tracking-[-0.02em] text-slate-900 sm:text-4xl dark:text-white">{post.title}</h1>
        <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          {post.date !== post.updated && <time dateTime={post.date}>{fillCopy(copy.published, { date: day(lang, post.date) })}</time>}
          <time dateTime={post.updated} data-testid="blog-updated">
            {fillCopy(copy.updated, { date: day(lang, post.updated) })}
          </time>
        </p>

        {/* eslint-disable-next-line @next/next/no-img-element -- a static image of the article, no resizing needed */}
        <img
          src={post.image}
          alt={post.imageAlt}
          className="mt-8 max-h-[440px] w-full rounded-xl border border-studio-border bg-white object-contain"
          loading="eager"
          decoding="async"
        />

        <div className="blog-prose mt-8" dangerouslySetInnerHTML={{ __html: post.html }} />
      </article>

      <aside className="mt-12 rounded-xl border border-amber-700/30 bg-[#FDF3E7] p-6 dark:border-brand-400/30 dark:bg-brand-400/10" data-testid="blog-cta">
        <p className="text-lg font-bold text-slate-900 dark:text-white">{copy.ctaTitle}</p>
        <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{fillCopy(copy.ctaBody, { free: SIGNUP_FREE_CREDITS })}</p>
        <Link
          href="/atelier"
          className="mt-4 inline-flex items-center rounded-md bg-amber-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-800 dark:bg-brand-400 dark:text-slate-950 dark:hover:bg-brand-300"
        >
          {copy.ctaButton}
        </Link>
      </aside>

      {(older || newer) && (
        <nav aria-label={copy.allPosts} className="mt-10 grid gap-3 sm:grid-cols-2" data-testid="blog-neighbors">
          {newer ? (
            <Link href={newer.path} className="rounded-xl border border-studio-border p-4 hover:border-amber-700 dark:hover:border-brand-400">
              <span className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Back className="h-3.5 w-3.5" aria-hidden="true" />
                {copy.newer}
              </span>
              <span className="mt-1 block text-sm font-bold text-slate-900 dark:text-white">{newer.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {older && (
            <Link href={older.path} className="rounded-xl border border-studio-border p-4 text-end hover:border-amber-700 dark:hover:border-brand-400">
              <span className="flex items-center justify-end gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                {copy.older}
                <Forward className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="mt-1 block text-sm font-bold text-slate-900 dark:text-white">{older.title}</span>
            </Link>
          )}
        </nav>
      )}

      <p className="mt-8 text-sm">
        <Link href={blogIndexPath(lang)} className="font-bold text-amber-700 hover:underline dark:text-brand-400">
          {copy.allPosts}
        </Link>
      </p>
    </Shell>
  );
}
