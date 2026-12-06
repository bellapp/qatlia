/**
 * The words around an article (header, dates, links, call to action), in the
 * article's own language. A blog page is served in one fixed language, whatever
 * language the visitor chose for the app, so this does not go through the
 * app's locale catalogs.
 *
 * `{date}` and `{free}` are filled in by the page. Arabic wraps `{free}` in a
 * left-to-right isolate so the figure keeps its place in the sentence.
 */

import type { BlogLang } from '@/lib/blog/paths';

export interface BlogCopy {
  /** The language's own name, for the « also in » links. */
  langName: string;
  blog: string;
  home: string;
  indexTitle: string;
  indexDescription: string;
  indexLead: string;
  empty: string;
  readMore: string;
  published: string;
  updated: string;
  alsoIn: string;
  allPosts: string;
  older: string;
  newer: string;
  ctaTitle: string;
  ctaBody: string;
  ctaButton: string;
}

export const BLOG_COPY: Record<BlogLang, BlogCopy> = {
  fr: {
    langName: 'Français',
    blog: 'Blog',
    home: 'Accueil',
    indexTitle: 'Blog QatliA : fiches de débit et plans de coupe',
    indexDescription:
      'Conseils pour menuisiers : écrire une fiche de débit, préparer un plan de coupe, noter les chants et le sens du fil.',
    indexLead: 'Conseils pratiques pour les menuisiers : de la fiche de débit au plan de coupe.',
    empty: 'Aucun article pour le moment.',
    readMore: 'Lire l’article',
    published: 'Publié le {date}',
    updated: 'Mis à jour le {date}',
    alsoIn: 'Aussi en',
    allPosts: 'Tous les articles',
    older: 'Article précédent',
    newer: 'Article suivant',
    ctaTitle: 'Votre prochaine fiche, en plan de coupe',
    ctaBody:
      'Prenez la fiche en photo : QatliA lit les cotes et les chants, puis calcule le plan de coupe. {free} essais offerts à l’inscription, sans carte bancaire.',
    ctaButton: 'Essayer QatliA',
  },
  ar: {
    langName: 'العربية',
    blog: 'المدونة',
    home: 'الرئيسية',
    indexTitle: 'مدونة كاطليا: أوراق القياسات ومخططات القطع',
    indexDescription:
      'نصائح للنجّارين: كيف تكتب ورقة القياسات، كيف تحضّر مخطط القطع، وكيف تسجّل الحواف واتجاه العروق.',
    indexLead: 'نصائح عملية للنجّارين: من ورقة القياسات إلى مخطط القطع.',
    empty: 'لا توجد مقالات حالياً.',
    readMore: 'اقرأ المقال',
    published: 'نُشر في {date}',
    updated: 'آخر تحديث: {date}',
    alsoIn: 'متوفر أيضاً بـ',
    allPosts: 'كل المقالات',
    older: 'المقال السابق',
    newer: 'المقال التالي',
    ctaTitle: 'ورقتك القادمة، مخطط قطع جاهز',
    ctaBody:
      'صوّر الورقة بالهاتف: كاطليا يقرأ القياسات والحواف، ثم يحسب مخطط القطع. ⁦{free}⁩ تجربة مجانية عند التسجيل، بدون بطاقة بنكية.',
    ctaButton: 'جرّب كاطليا',
  },
  en: {
    langName: 'English',
    blog: 'Blog',
    home: 'Home',
    indexTitle: 'QatliA blog: cut lists and cutting plans',
    indexDescription:
      'Tips for woodworkers: writing a cut list, preparing a cutting plan, marking edge banding and grain direction.',
    indexLead: 'Practical tips for woodworkers: from the cut list to the cutting plan.',
    empty: 'No articles yet.',
    readMore: 'Read the article',
    published: 'Published {date}',
    updated: 'Updated {date}',
    alsoIn: 'Also in',
    allPosts: 'All articles',
    older: 'Previous article',
    newer: 'Next article',
    ctaTitle: 'Your next cut list, as a cutting plan',
    ctaBody:
      'Take a photo of the sheet: QatliA reads the measurements and the edge banding, then computes the cutting plan. {free} free tries at sign-up, no credit card.',
    ctaButton: 'Try QatliA',
  },
};

/** Open Graph locale of each language. */
export const BLOG_OG_LOCALE: Record<BlogLang, string> = { fr: 'fr_MA', ar: 'ar_MA', en: 'en_US' };

export function fillCopy(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}
