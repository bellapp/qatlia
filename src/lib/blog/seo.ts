/**
 * What search engines and AI assistants read about the blog: each page's
 * metadata (canonical, hreflang, Open Graph), its JSON-LD (BlogPosting and
 * BreadcrumbList) and the sitemap entries.
 *
 * The author and the publisher are always the QatliA organization, never a
 * person. hreflang lists only the translations that exist; x-default is the
 * French version when there is one.
 */

import type { Metadata, MetadataRoute } from 'next';
import { SITE_NAME, SITE_URL } from '@/lib/seo';
import { BLOG_COPY, BLOG_OG_LOCALE } from '@/lib/blog/copy';
import { BLOG_LANGS, blogHomePath, blogIndexPath, type BlogLang } from '@/lib/blog/paths';
import { getPosts, getVersions, type BlogPost } from '@/lib/blog/posts';

const ORGANIZATION_ID = `${SITE_URL}/#organization`;

function absolute(pathname: string): string {
  return `${SITE_URL}${pathname}`;
}

/** hreflang map: one entry per existing version, plus x-default = the French one. */
function languageAlternates(paths: Partial<Record<BlogLang, string>>): Record<string, string> | undefined {
  const entries = BLOG_LANGS.filter((lang) => paths[lang]).map((lang) => [lang, paths[lang] as string]);
  if (entries.length < 2) return undefined;
  const languages = Object.fromEntries(entries) as Record<string, string>;
  if (paths.fr) languages['x-default'] = paths.fr;
  return languages;
}

/** The languages that have at least one article: only their list page is worth indexing. */
export function blogLangsWithPosts(): BlogLang[] {
  return BLOG_LANGS.filter((lang) => getPosts(lang).length > 0);
}

export function blogIndexMetadata(lang: BlogLang): Metadata {
  const copy = BLOG_COPY[lang];
  const paths = Object.fromEntries(blogLangsWithPosts().map((other) => [other, blogIndexPath(other)]));
  return {
    title: copy.indexTitle,
    description: copy.indexDescription,
    alternates: { canonical: blogIndexPath(lang), languages: languageAlternates(paths) },
    // An empty list says nothing: it stays out of the index until it has an article.
    robots: getPosts(lang).length ? undefined : { index: false, follow: true },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      title: copy.indexTitle,
      description: copy.indexDescription,
      url: blogIndexPath(lang),
      locale: BLOG_OG_LOCALE[lang],
    },
  };
}

export function blogPostMetadata(post: BlogPost): Metadata {
  const paths = Object.fromEntries(getVersions(post).map((version) => [version.lang, version.path]));
  const title = `${post.title} | ${SITE_NAME}`;
  return {
    title,
    description: post.description,
    alternates: { canonical: post.path, languages: languageAlternates(paths) },
    openGraph: {
      type: 'article',
      siteName: SITE_NAME,
      title,
      description: post.description,
      url: post.path,
      locale: BLOG_OG_LOCALE[post.lang],
      publishedTime: post.date,
      modifiedTime: post.updated,
      images: [{ url: post.image, alt: post.imageAlt }],
    },
  };
}

const organization = {
  '@type': 'Organization',
  '@id': ORGANIZATION_ID,
  name: SITE_NAME,
  url: `${SITE_URL}/`,
  logo: { '@type': 'ImageObject', url: `${SITE_URL}/icon.svg` },
};

export function blogPostJsonLd(post: BlogPost): Record<string, unknown>[] {
  const copy = BLOG_COPY[post.lang];
  const url = absolute(post.path);
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      '@id': `${url}#article`,
      mainEntityOfPage: url,
      url,
      headline: post.title,
      description: post.description,
      image: [absolute(post.image)],
      datePublished: post.date,
      dateModified: post.updated,
      inLanguage: post.lang,
      author: organization,
      publisher: organization,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: copy.home, item: absolute(blogHomePath(post.lang)) },
        { '@type': 'ListItem', position: 2, name: copy.blog, item: absolute(blogIndexPath(post.lang)) },
        { '@type': 'ListItem', position: 3, name: post.title, item: url },
      ],
    },
  ];
}

export function blogIndexJsonLd(lang: BlogLang): Record<string, unknown>[] {
  const copy = BLOG_COPY[lang];
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Blog',
      '@id': `${absolute(blogIndexPath(lang))}#blog`,
      name: copy.indexTitle,
      description: copy.indexDescription,
      url: absolute(blogIndexPath(lang)),
      inLanguage: lang,
      publisher: organization,
      blogPost: getPosts(lang).map((post) => ({
        '@type': 'BlogPosting',
        headline: post.title,
        url: absolute(post.path),
        datePublished: post.date,
        dateModified: post.updated,
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: copy.home, item: absolute(blogHomePath(lang)) },
        { '@type': 'ListItem', position: 2, name: copy.blog, item: absolute(blogIndexPath(lang)) },
      ],
    },
  ];
}

/** Sitemap entries: each language's list (when it has articles) and every article. */
export function blogSitemapEntries(): MetadataRoute.Sitemap {
  const langs = blogLangsWithPosts();
  const indexLanguages = languageAlternates(Object.fromEntries(langs.map((lang) => [lang, absolute(blogIndexPath(lang))])));
  const entries: MetadataRoute.Sitemap = langs.map((lang) => ({
    url: absolute(blogIndexPath(lang)),
    lastModified: getPosts(lang)
      .map((post) => post.updated)
      .sort()
      .at(-1),
    changeFrequency: 'weekly',
    priority: 0.6,
    ...(indexLanguages ? { alternates: { languages: indexLanguages } } : {}),
  }));
  for (const lang of langs) {
    for (const post of getPosts(lang)) {
      const languages = languageAlternates(
        Object.fromEntries(getVersions(post).map((version) => [version.lang, absolute(version.path)]))
      );
      entries.push({
        url: absolute(post.path),
        lastModified: post.updated,
        changeFrequency: 'monthly',
        priority: 0.6,
        ...(languages ? { alternates: { languages } } : {}),
      });
    }
  }
  return entries;
}
