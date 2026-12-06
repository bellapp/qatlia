const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent } = require('./helpers/render-component');

// The blog: articles are markdown files in content/blog/<fr|ar|en>/, built
// into static pages at /blog, /ar/blog and /en/blog. These tests guard what
// search engines and AI assistants read: the rendered page in each language,
// its JSON-LD, the hreflang links, the sitemap and llms.txt.

const PROJECT_ROOT = path.resolve(__dirname, '..');
const read = (relPath) => fs.readFileSync(path.join(PROJECT_ROOT, relPath), 'utf8');

const posts = loadTsModule(path.join(PROJECT_ROOT, 'src/lib/blog/posts.ts'));
const blogSeo = loadTsModule(path.join(PROJECT_ROOT, 'src/lib/blog/seo.ts'));
const { BLOG_LANGS, blogIndexPath } = loadTsModule(path.join(PROJECT_ROOT, 'src/lib/blog/paths.ts'));
const { SITE_URL } = loadTsModule(path.join(PROJECT_ROOT, 'src/lib/seo.ts'));

const ALL = BLOG_LANGS.flatMap((lang) => posts.getPosts(lang));
const BANNED = /\b(?:la seule|le seul|the only|n°\s?1|number one|le meilleur|la meilleure|the best)\b|الوحيد/i;

test('every language has the demonstration article, and every file passes the checks', () => {
  for (const lang of BLOG_LANGS) {
    assert.ok(posts.getPosts(lang).length >= 1, `no article in ${lang}`);
  }
  const versions = posts.getVersions(posts.getPost('fr', 'ecrire-une-fiche-de-debit'));
  assert.deepEqual(
    versions.map((post) => post.path),
    ['/blog/ecrire-une-fiche-de-debit', '/ar/blog/fiche-de-debit', '/en/blog/write-a-cut-list']
  );
});

test('the lists are newest first', () => {
  for (const lang of BLOG_LANGS) {
    const dates = posts.getPosts(lang).map((post) => post.date);
    assert.deepEqual(dates, [...dates].sort().reverse());
  }
});

test('an unknown slug has no article, and the page answers 404 for it', () => {
  assert.equal(posts.getPost('fr', 'nexiste-pas'), null);
  for (const file of ['src/app/(site)/blog/[slug]/page.tsx', 'src/app/(ar)/ar/blog/[slug]/page.tsx', 'src/app/(en)/en/blog/[slug]/page.tsx']) {
    assert.match(read(file), /export const dynamicParams = false;/, file);
  }
  assert.match(read('src/components/blog/routes.tsx'), /if \(!post\) notFound\(\);/);
});

test('a broken header stops the build with the file named', () => {
  const ok = '---\ntitle: T\ndescription: D\ndate: 2026-12-06\nupdated: 2026-12-06\nimage: /x.png\nimage_alt: A\narticle: a\n---\nBody';
  assert.equal(posts.parseArticleFile(ok, 'ok.md').body, 'Body');
  assert.throws(() => posts.parseArticleFile(ok.replace('title: T\n', ''), 'x.md'), /x\.md : le champ « title » manque/);
  assert.throws(() => posts.parseArticleFile(ok.replace('title:', 'titre:'), 'x.md'), /champ inconnu « titre »/);
  assert.throws(() => posts.parseArticleFile('no header', 'x.md'), /l'en-tête doit être entre deux lignes/);
});

test('raw HTML in an article is shown as text, never run', () => {
  const { Marked } = require('marked');
  assert.ok(Marked, 'marked is installed');
  const source = read('src/lib/blog/posts.ts');
  assert.match(source, /html\(token: Tokens\.HTML \| Tokens\.Tag\) \{\s*return escapeHtml\(token\.text\);/);
  for (const post of ALL) assert.doesNotMatch(post.html, /<script|<iframe|on\w+=/i, post.path);
});

for (const lang of BLOG_LANGS) {
  test(`the ${lang} article renders in ${lang}, with its date, its call to action and its JSON-LD`, () => {
    const post = posts.getPosts(lang)[0];
    const html = renderComponent('src/components/blog/BlogViews.tsx', 'BlogArticleView', { post });
    assert.match(html, new RegExp(`<div lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"`));
    assert.ok(html.includes(`<h1`) && html.includes(post.title.replace(/'/g, '&#x27;').replace(/"/g, '&quot;')), 'title as H1');
    assert.match(html, /data-testid="blog-updated"/);
    assert.match(html, new RegExp(`dateTime="${post.updated}"`));
    assert.match(html, /data-testid="blog-cta"[\s\S]*href="\/atelier"/);
    assert.match(html, /<h2>/, 'the markdown body is rendered');
    // The other languages of the article are linked.
    for (const version of posts.getVersions(post).filter((v) => v.lang !== lang)) {
      assert.ok(html.includes(`href="${version.path}"`), `no link to ${version.path}`);
    }
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    assert.deepEqual(blocks.map((b) => b['@type']), ['BlogPosting', 'BreadcrumbList']);
  });

  test(`the ${lang} list renders every ${lang} article`, () => {
    const html = renderComponent('src/components/blog/BlogViews.tsx', 'BlogIndexView', { lang });
    assert.match(html, /data-testid="blog-list"/);
    for (const post of posts.getPosts(lang)) assert.ok(html.includes(`href="${post.path}"`));
  });
}

test('the BlogPosting names the QatliA organization as author and publisher, never a person', () => {
  for (const post of ALL) {
    const [posting, breadcrumb] = blogSeo.blogPostJsonLd(post);
    const json = JSON.stringify(posting);
    assert.equal(posting['@type'], 'BlogPosting');
    assert.equal(posting.inLanguage, post.lang);
    assert.equal(posting.author['@type'], 'Organization');
    assert.equal(posting.author.name, 'QatliA');
    assert.equal(posting.publisher['@type'], 'Organization');
    assert.doesNotMatch(json, /"Person"/);
    assert.equal(posting.dateModified, post.updated);
    assert.equal(posting.url, `${SITE_URL}${post.path}`);
    assert.ok(posting.image[0].startsWith(`${SITE_URL}/`));
    assert.deepEqual(breadcrumb.itemListElement.map((item) => item.position), [1, 2, 3]);
    assert.equal(breadcrumb.itemListElement[2].item, posting.url);
  }
});

test('hreflang lists only the versions that exist, with the French one as x-default', () => {
  const post = posts.getPost('ar', 'fiche-de-debit');
  const { alternates } = blogSeo.blogPostMetadata(post);
  assert.equal(alternates.canonical, '/ar/blog/fiche-de-debit');
  assert.deepEqual(alternates.languages, {
    fr: '/blog/ecrire-une-fiche-de-debit',
    ar: '/ar/blog/fiche-de-debit',
    en: '/en/blog/write-a-cut-list',
    'x-default': '/blog/ecrire-une-fiche-de-debit',
  });
});

test('the sitemap lists every blog list and every article', () => {
  const urls = blogSeo.blogSitemapEntries().map((entry) => entry.url);
  for (const lang of BLOG_LANGS) assert.ok(urls.includes(`${SITE_URL}${blogIndexPath(lang)}`), `no ${lang} list`);
  for (const post of ALL) assert.ok(urls.includes(`${SITE_URL}${post.path}`), `${post.path} is not in the sitemap`);
  assert.match(read('src/app/sitemap.ts'), /\.\.\.blogSitemapEntries\(\)/);
});

test('llms.txt links every article', () => {
  const llms = read('public/llms.txt');
  for (const post of ALL) assert.ok(llms.includes(`${SITE_URL}${post.path})`), `${post.path} is missing from public/llms.txt`);
});

test('no article claims to be the only one or the best', () => {
  for (const post of ALL) {
    assert.doesNotMatch(`${post.title} ${post.description} ${post.html}`, BANNED, post.path);
  }
});

test('the landing links the blog in its footer and its menu', () => {
  const landing = read('src/app/landing-page.tsx');
  assert.equal(landing.match(/<Link href=\{blogHref\}/g).length, 2);
});
