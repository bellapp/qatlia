/**
 * The blog articles: one markdown file per article and per language,
 *
 *   content/blog/<fr|ar|en>/<slug>.md
 *
 * read at build time (the pages are static). The slug is the file name. Each
 * file opens with a header between two `---` lines, one `key: value` per line:
 *
 *   title       the article's title (its H1), at most 110 characters
 *   description the meta description, 50 to 160 characters
 *   date        first publication, YYYY-MM-DD
 *   updated     last update, YYYY-MM-DD, not before `date`
 *   image       the article's image, a path under public/ (e.g. /blog/fiche.webp)
 *   image_alt   what the image shows
 *   article     the article's id, the same in its French, Arabic and English
 *               files: that is how the translations of an article are found
 *
 * The body is markdown, without a `# ` heading (the title is the H1). Raw HTML
 * is shown as text, never run. A file that breaks a rule stops the build with
 * a message naming the file, so a mistake never reaches the site.
 *
 * Server only: it reads the disk.
 */

import fs from 'node:fs';
import path from 'node:path';
import { Marked, type Tokens } from 'marked';
import { BLOG_LANGS, blogPostPath, type BlogLang } from '@/lib/blog/paths';

export interface BlogPost {
  lang: BlogLang;
  slug: string;
  /** Shared by the translations of one article. */
  article: string;
  title: string;
  description: string;
  /** YYYY-MM-DD */
  date: string;
  /** YYYY-MM-DD */
  updated: string;
  image: string;
  imageAlt: string;
  /** The body, rendered to HTML. */
  html: string;
  path: string;
}

const HEADER_FIELDS = ['title', 'description', 'date', 'updated', 'image', 'image_alt', 'article'] as const;
type HeaderField = (typeof HEADER_FIELDS)[number];

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE = /^\/[\w./-]+\.(?:webp|png|jpe?g)$/;

export function blogContentDir(): string {
  return path.join(process.cwd(), 'content', 'blog');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// GitHub-flavoured markdown (tables, lists). Raw HTML in an article is shown
// as text: an article can format, never inject a tag or a script.
const markdown = new Marked({
  gfm: true,
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) {
      return escapeHtml(token.text);
    },
  },
});

function isRealDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Splits a file into its header fields and its markdown body. */
export function parseArticleFile(source: string, file: string): { fields: Record<HeaderField, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(source.replace(/^﻿/, ''));
  if (!match) throw new Error(`${file} : l'en-tête doit être entre deux lignes « --- » au début du fichier.`);

  const fields: Partial<Record<HeaderField, string>> = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const entry = /^([a-z_]+):[ \t]*(.*)$/.exec(line);
    if (!entry) throw new Error(`${file} : ligne d'en-tête illisible « ${line} » (attendu « champ: valeur »).`);
    const key = entry[1] as HeaderField;
    if (!HEADER_FIELDS.includes(key)) {
      throw new Error(`${file} : champ inconnu « ${entry[1]} ». Champs possibles : ${HEADER_FIELDS.join(', ')}.`);
    }
    if (key in fields) throw new Error(`${file} : le champ « ${key} » apparaît deux fois.`);
    let value = entry[2].trim();
    // Optional quotes, as YAML allows: title: "Fiche de débit : la méthode"
    if (value.length >= 2 && /^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    fields[key] = value;
  }

  for (const key of HEADER_FIELDS) {
    if (!fields[key]) throw new Error(`${file} : le champ « ${key} » manque ou est vide.`);
  }
  return { fields: fields as Record<HeaderField, string>, body: match[2] };
}

function readPost(lang: BlogLang, fileName: string): BlogPost {
  const file = `content/blog/${lang}/${fileName}`;
  const slug = fileName.replace(/\.md$/, '');
  if (!SLUG.test(slug)) {
    throw new Error(`${file} : le nom du fichier (le slug) ne prend que des minuscules sans accent, des chiffres et des tirets.`);
  }

  const { fields, body } = parseArticleFile(fs.readFileSync(path.join(blogContentDir(), lang, fileName), 'utf8'), file);

  if (fields.title.length > 110) throw new Error(`${file} : le titre dépasse 110 caractères.`);
  const { length } = fields.description;
  if (length < 50 || length > 160) throw new Error(`${file} : la description fait ${length} caractères (de 50 à 160).`);
  if (!isRealDay(fields.date)) throw new Error(`${file} : date « ${fields.date} » invalide (AAAA-MM-JJ).`);
  if (!isRealDay(fields.updated)) throw new Error(`${file} : updated « ${fields.updated} » invalide (AAAA-MM-JJ).`);
  if (fields.updated < fields.date) throw new Error(`${file} : updated est avant date.`);
  if (!SLUG.test(fields.article)) throw new Error(`${file} : article « ${fields.article} » : minuscules, chiffres et tirets.`);
  if (!IMAGE.test(fields.image)) throw new Error(`${file} : image « ${fields.image} » : un chemin sous public/, en .webp, .png ou .jpg.`);
  if (!fs.existsSync(path.join(process.cwd(), 'public', fields.image))) {
    throw new Error(`${file} : l'image public${fields.image} n'existe pas.`);
  }
  if (/^# /m.test(body)) throw new Error(`${file} : pas de titre « # » dans le texte, le titre de l'en-tête est le H1. Utilisez « ## ».`);

  return {
    lang,
    slug,
    article: fields.article,
    title: fields.title,
    description: fields.description,
    date: fields.date,
    updated: fields.updated,
    image: fields.image,
    imageAlt: fields.image_alt,
    html: markdown.parse(body, { async: false }) as string,
    path: blogPostPath(lang, slug),
  };
}

/** Newest first: by date, then by last update, then by slug. */
function byNewest(a: BlogPost, b: BlogPost): number {
  return b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated) || a.slug.localeCompare(b.slug);
}

function readLanguage(lang: BlogLang): BlogPost[] {
  const dir = path.join(blogContentDir(), lang);
  if (!fs.existsSync(dir)) return [];
  const posts = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => readPost(lang, name))
    .sort(byNewest);
  const seen = new Map<string, string>();
  for (const post of posts) {
    const other = seen.get(post.article);
    if (other) throw new Error(`content/blog/${lang} : ${other}.md et ${post.slug}.md ont le même article « ${post.article} ».`);
    seen.set(post.article, post.slug);
  }
  return posts;
}

let cache: Record<BlogLang, BlogPost[]> | null = null;

function allPosts(): Record<BlogLang, BlogPost[]> {
  // Read once per build; re-read in development so an edited file shows at once.
  if (cache && process.env.NODE_ENV === 'production') return cache;
  const posts = Object.fromEntries(BLOG_LANGS.map((lang) => [lang, readLanguage(lang)])) as Record<BlogLang, BlogPost[]>;
  cache = posts;
  return posts;
}

/** The articles of one language, newest first. */
export function getPosts(lang: BlogLang): BlogPost[] {
  return allPosts()[lang];
}

export function getPost(lang: BlogLang, slug: string): BlogPost | null {
  return getPosts(lang).find((post) => post.slug === slug) ?? null;
}

/** Every language version of the article, this one included, in BLOG_LANGS order. */
export function getVersions(post: BlogPost): BlogPost[] {
  return BLOG_LANGS.map((lang) => getPosts(lang).find((other) => other.article === post.article)).filter(
    (version): version is BlogPost => Boolean(version)
  );
}

/** The articles just before (older) and just after (newer) this one, in its language. */
export function getNeighbors(post: BlogPost): { older: BlogPost | null; newer: BlogPost | null } {
  const posts = getPosts(post.lang);
  const index = posts.findIndex((other) => other.slug === post.slug);
  return { newer: posts[index - 1] ?? null, older: posts[index + 1] ?? null };
}
