/**
 * The blog's languages and URLs. French lives at /blog, the others under their
 * language prefix (/ar/blog, /en/blog), each rendered on the server in its own
 * language so search engines index every version.
 *
 * Pure module, safe in client components (the landing links to the blog).
 */

export const BLOG_LANGS = ['fr', 'ar', 'en'] as const;
export type BlogLang = (typeof BLOG_LANGS)[number];

const PREFIX: Record<BlogLang, string> = { fr: '', ar: '/ar', en: '/en' };

export function isBlogLang(value: unknown): value is BlogLang {
  return typeof value === 'string' && (BLOG_LANGS as readonly string[]).includes(value);
}

export function blogIndexPath(lang: BlogLang): string {
  return `${PREFIX[lang]}/blog`;
}

export function blogPostPath(lang: BlogLang, slug: string): string {
  return `${blogIndexPath(lang)}/${slug}`;
}

/** The home page a reader of that language goes back to. There is no English landing URL yet. */
export function blogHomePath(lang: BlogLang): string {
  return lang === 'ar' ? '/ar' : '/';
}
