/**
 * What each blog page file exports, per language, so /blog, /ar/blog and
 * /en/blog are the same code. Every article page is built at deploy time;
 * an unknown slug is a 404 (the page files set dynamicParams = false).
 */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BlogArticleView, BlogIndexView } from '@/components/blog/BlogViews';
import type { BlogLang } from '@/lib/blog/paths';
import { getPost, getPosts } from '@/lib/blog/posts';
import { blogIndexMetadata, blogPostMetadata } from '@/lib/blog/seo';
// The article body's styles (.blog-prose), loaded by every blog page.
import './blog.css';

type SlugParams = { params: { slug: string } };

export function blogIndexRoute(lang: BlogLang) {
  return {
    metadata: blogIndexMetadata(lang),
    Page: function BlogIndexPage() {
      return <BlogIndexView lang={lang} />;
    },
  };
}

export function blogPostRoute(lang: BlogLang) {
  return {
    generateStaticParams: () => getPosts(lang).map((post) => ({ slug: post.slug })),
    generateMetadata: ({ params }: SlugParams): Metadata => {
      const post = getPost(lang, params.slug);
      return post ? blogPostMetadata(post) : {};
    },
    Page: function BlogPostPage({ params }: SlugParams) {
      const post = getPost(lang, params.slug);
      if (!post) notFound();
      return <BlogArticleView post={post} />;
    },
  };
}
