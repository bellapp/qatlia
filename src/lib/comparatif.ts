/**
 * The software comparison page « Logiciels de plan de coupe : lequel choisir
 * en 2026 ? », in French, English and Arabic (paths in
 * src/lib/comparatif-path.ts). The texts are Rawaj's: French approved on
 * 2026-12-07, English and Arabic delivered on 2026-12-10 (Arabic in simple
 * standard Arabic, readable in every Arab country).
 *
 * Each FAQ is stated once here: the page renders it and its FAQPage JSON-LD
 * reads it, so the two can never disagree. Every QatliA figure (free credits,
 * credits per analysis; pack prices in src/lib/comparatif-prices.ts) is read
 * from the billing policy and catalog, never typed by hand.
 *
 * Facts about the other software were read on their official sites on
 * 2026-12-06 (COMPARATIF_CHECKED_ON). No competitor price is quoted.
 *
 * Pure module: no React, no env vars, no network.
 */

import type { Metadata } from 'next';
import { SIGNUP_FREE_CREDITS, VISION_CREDIT_COST } from '@/lib/billing/policy';
import { COMPARATIF_PATH, COMPARATIF_PATHS, type ComparatifLocale } from '@/lib/comparatif-path';
import { LANDING_PATHS, SITE_NAME, SITE_URL } from '@/lib/seo';

export { COMPARATIF_PATH, COMPARATIF_PATHS };
export type { ComparatifLocale };

export const COMPARATIF_LOCALES: readonly ComparatifLocale[] = ['fr', 'en', 'ar'];

export const COMPARATIF_TITLES: Record<ComparatifLocale, string> = {
  fr: 'Logiciels de plan de coupe : lequel choisir en 2026 ?',
  en: 'Cut list software compared: which one to choose in 2026?',
  ar: 'برامج مخطط قطع الألواح: أيها تختار في 2026؟',
};
export const COMPARATIF_DESCRIPTIONS: Record<ComparatifLocale, string> = {
  fr: 'Comparatif des logiciels de plan de coupe : saisie, lecture de photo, chants, langues, prix, plateforme. Relevé sur les sites des éditeurs.',
  en: "Cut list and panel cutting software compared: input, photo reading, edge banding, languages, price, platform. Checked on the publishers' websites.",
  ar: 'مقارنة بين برامج مخطط القطع: إدخال القطع، قراءة الصورة، الحواف، اللغات، السعر، المنصة. معلومات مأخوذة من مواقع الشركات.',
};
export const COMPARATIF_TITLE = COMPARATIF_TITLES.fr;
export const COMPARATIF_DESCRIPTION = COMPARATIF_DESCRIPTIONS.fr;

/** The day the other software's sites were read, as the French page prints it. */
export const COMPARATIF_CHECKED_ON = '06/12/2026';
const CHECKED: Record<ComparatifLocale, string> = { fr: COMPARATIF_CHECKED_ON, en: '6 December 2026', ar: COMPARATIF_CHECKED_ON };

export interface FaqEntry {
  question: string;
  answer: string;
}

/** A line whose first words are in bold: « **Coupe guillotine.** Le rapport PDF… ». */
export interface RichLine {
  strong?: string;
  text: string;
}

/** One row of the comparison table. `qatlia: 'price'` is the cell that follows the visitor's currency. */
export interface CriterionRow {
  label: string;
  qatlia: RichLine | 'price';
  cutlist: string;
  maxcut: string;
  opticut: string;
}

export interface ComparatifContent {
  breadcrumbHome: string;
  breadcrumbCurrent: string;
  intro: string;
  howToRead: { title: string; paragraphs: string[] };
  table: { title: string; headers: string[]; rows: CriterionRow[]; note: string };
  photo: { title: string; lead: string; items: string[]; conclusion: string };
  competitors: { title: string; entries: { name: string; detail: string; items: string[] }[] };
  choose: { title: string; items: RichLine[] };
  qatlia: { title: string; intro: string; items: RichLine[] };
  audience: { title: string; items: string[]; note: string };
  pricing: { title: string; intro: string; headers: string[] };
  faqTitle: string;
  cta: { title: string; body: string; signupLabel: string; contactLead: string; emailLead: string };
  footnote: string;
  ogImageAlt: string;
}

/** « 1 crédit », « 1 credit », « رصيد واحد »: the cost of an analysis, read from the policy. */
function credits(count: number, locale: ComparatifLocale): string {
  if (locale === 'en') return `${count} credit${count > 1 ? 's' : ''}`;
  if (locale === 'ar') return count === 1 ? 'رصيد واحد' : `${count} أرصدة`;
  return `${count} crédit${count > 1 ? 's' : ''}`;
}

const SIGNUP_LABEL = `${SITE_URL}/signup`;

const FR: ComparatifContent = {
  breadcrumbHome: 'Accueil',
  breadcrumbCurrent: 'Comparatif',
  intro:
    "Le bon logiciel dépend de votre façon de travailler : saisir les pièces au clavier, ou partir d'une fiche de débit écrite à la main. Cette page compare quatre logiciels sur six critères.",
  howToRead: {
    title: 'Comment lire ce comparatif',
    paragraphs: [
      `Chaque information sur un autre logiciel vient du site de son éditeur, relevée le ${CHECKED.fr}. Quand l'éditeur ne dit rien sur un point, nous l'écrivons : « non indiqué ». Les fonctions et les tarifs changent : vérifiez sur le site de l'éditeur avant de choisir.`,
      'Les informations sur QatliA sont celles de notre propre service.',
    ],
  },
  table: {
    title: 'Le tableau',
    headers: ['Critère', 'QatliA', 'CutList Optimizer', 'MaxCut', 'OptiCut (OptiCoupe)'],
    rows: [
      {
        label: 'Saisie des pièces',
        qatlia: {
          strong: "Photo d'une fiche de débit",
          text: ', ou tableau au clavier (possible sans compte), import CSV ou Excel (.xlsx), copier-coller depuis un tableur',
        },
        cutlist: 'Tableau, import CSV ou Excel (.xlsx), copier-coller depuis un tableur',
        maxcut: 'Tableau, import CSV ou depuis un tableur, bibliothèque de pièces enregistrées',
        opticut: 'Tableau, import de fichiers texte (CSV Excel…)',
      },
      {
        label: 'Lecture de photo',
        qatlia: { text: 'Oui : fiche de débit manuscrite, plusieurs fiches par analyse' },
        cutlist: 'Non indiqué',
        maxcut: 'Non indiqué',
        opticut: 'Non indiqué',
      },
      {
        label: 'Chants',
        qatlia: { text: 'Lus sur la fiche papier (colonne ou traits en fin de ligne), dessinés en pointillés bleus sur le plan' },
        cutlist: 'Oui : côtés plaqués choisis pièce par pièce, rappelés sur les étiquettes',
        maxcut: 'Oui : chants saisis avec chaque pièce, comptés dans le coût du travail',
        opticut: 'Oui : chaque bord se définit par son matériau ou son épaisseur',
      },
      {
        label: 'Langues',
        qatlia: { text: 'Interface en français, anglais et arabe ; fiches lues en français et en arabe' },
        cutlist: "24 langues sur le site web, dont le français ; pas l'arabe",
        maxcut: "Anglais (d'autres langues traduites par des utilisateurs, sans garantie de l'éditeur)",
        opticut: 'Langues du logiciel non indiquées (site en français, anglais et allemand)',
      },
      {
        label: 'Arabe',
        qatlia: { text: 'Oui : interface en arabe, fiches écrites en arabe lues' },
        cutlist: "Non (24 langues, sans l'arabe)",
        maxcut: 'Non indiqué',
        opticut: 'Non indiqué',
      },
      {
        label: 'Prix',
        qatlia: 'price',
        cutlist: 'Version gratuite limitée en nombre de calculs, puis formules payantes',
        maxcut: 'Édition Community gratuite avec des limites, édition Business payante',
        opticut: 'Prix non publiés ; versions limitées à 50, 200 ou 500 pièces, ou sans limite ; démo gratuite',
      },
      {
        label: 'Plateforme',
        qatlia: { text: 'Dans le navigateur, sur téléphone et ordinateur, sans installation' },
        cutlist: 'Web, Android, iPhone, iPad et Mac',
        maxcut: 'Windows',
        opticut: 'Windows',
      },
    ],
    note: `Relevé le ${CHECKED.fr} sur cutlistoptimizer.com, maxcutsoftware.com et boole.eu. Les tarifs payants de CutList Optimizer et de MaxCut dépendent du pays : consultez-les sur le site de l'éditeur.`,
  },
  photo: {
    title: 'Ce que nous avons vérifié sur la lecture de photo',
    lead: `Relevé le ${CHECKED.fr} sur les sites des éditeurs :`,
    items: [
      'QuickCut et CutList Workspace lisent aussi une liste manuscrite prise en photo.',
      "CutOptima annonce l'import par photo comme « bientôt » disponible.",
      'Cutlistor lit un croquis ou un plan pris en photo.',
    ],
    conclusion: "Lire une photo n'est donc pas propre à QatliA. Si c'est votre seul critère, comparez ces outils.",
  },
  competitors: {
    title: 'Ce que chaque concurrent fait bien',
    entries: [
      {
        name: 'CutList Optimizer',
        detail: ' (Cloptimizer, Portugal)',
        items: [
          'Toutes les fonctions sont utilisables gratuitement, dans une limite de calculs.',
          'Sens du fil réglable pièce par pièce.',
          'Une étiquette par pièce, avec ses dimensions, son matériau et ses chants.',
          'Exports PDF, image, Excel, DXF et SVG.',
          'Utilisable dans le navigateur, sur Android, iPhone, iPad et Mac.',
        ],
      },
      {
        name: 'MaxCut',
        detail: ' (MaxCut Software)',
        items: [
          'Le coût de chaque travail est calculé avant de couper : matière, coupe et chants.',
          'Les plans tiennent compte de la machine : chaque plan doit pouvoir être coupé en atelier.',
          "L'édition gratuite n'a pas de plafond de pièces par projet.",
          'Export DXF vers une commande numérique, devis, étiquettes et rapports.',
        ],
      },
      {
        name: 'OptiCut, appelé OptiCoupe en français',
        detail: ' (Boole & Partners, France)',
        items: [
          'Un algorithme développé et amélioré depuis plus de 30 ans.',
          'Sens du fil et continuité du fil entre plusieurs pièces, stocks et chutes récupérables.',
          'Panneaux et barres, pour le bois, le métal ou le verre.',
          'Étiquettes avec QR-codes et codes-barres, export vers un ERP, pilotage de scies à commande numérique avec la version Pro-PP, lancement depuis PolyBoard.',
        ],
      },
    ],
  },
  choose: {
    title: 'Lequel choisir ?',
    items: [
      { strong: 'Vous saisissez vos pièces au clavier et voulez un outil gratuit sur téléphone ou ordinateur', text: ' : CutList Optimizer.' },
      { strong: 'Vous travaillez sur PC Windows et voulez chiffrer chaque travail', text: ' : MaxCut.' },
      { strong: "Atelier équipé d'une scie à commande numérique ou d'un ERP", text: ' : OptiCut (OptiCoupe).' },
      { strong: 'Vos fiches de débit sont écrites à la main, en français ou en arabe', text: ' : QatliA.' },
    ],
  },
  qatlia: {
    title: 'Ce que fait QatliA',
    intro:
      "QatliA transforme la photo d'une fiche de débit manuscrite en plan de coupe : mesures et chants lus automatiquement, en français et en arabe.",
    items: [
      {
        strong: 'Chants lus sur la fiche papier.',
        text: " Les symboles et les traits en fin de ligne sont reconnus. Le plan dessine les chants en pointillés bleus sur les côtés à plaquer, à l'écran et à l'impression.",
      },
      { strong: 'Plusieurs fiches par analyse', text: " : toutes les pièces d'un chantier dans un même plan." },
      { strong: 'Panneaux à ramage.', text: ' La première mesure suit le sens du fil, vertical ou horizontal.' },
      {
        strong: 'Panneaux à poignée intégrée (profil J).',
        text: ' Chaque pièce est marquée avec ou sans poignée ; le plan place les pièces avec poignée contre un bord profilé du panneau.',
      },
      { strong: 'Coupe guillotine.', text: ' Le rapport PDF donne le plan, les cotes et la nomenclature.' },
      { strong: 'Exports gratuits', text: ' : PDF, DXF, JSON, PNG et devis, plus un export CSV des mesures.' },
      { strong: "Documents au nom de l'atelier", text: ' : logo, nom et téléphone sur le plan de débit et le devis ; ICE et IF en plus sur le devis.' },
      { strong: 'Devis', text: " avec main-d'œuvre (forfait, au mètre de coupe ou par panneau) et chants comptés au prix du mètre saisi." },
    ],
  },
  audience: {
    title: 'Pour qui QatliA convient',
    items: [
      'Les dépôts de panneaux qui font la découpe pour leurs clients et reçoivent des fiches écrites à la main.',
      'Les menuisiers qui ont déjà leur fiche de débit sur papier et veulent un plan sans tout ressaisir.',
      'Les ateliers qui travaillent en français, en arabe ou en anglais.',
    ],
    note: "QatliA s'utilise dans le navigateur, sur téléphone comme sur ordinateur, sans installation. Calculer le plan et lire une photo demandent un compte gratuit.",
  },
  pricing: {
    title: 'Prix de QatliA',
    intro: `L'inscription est gratuite : ${SIGNUP_FREE_CREDITS} crédits offerts, sans carte bancaire. ${credits(VISION_CREDIT_COST, 'fr')} = 1 analyse.`,
    headers: ['Pack', 'Crédits', 'Maroc', 'Europe', 'Autres pays'],
  },
  faqTitle: 'Questions fréquentes',
  cta: {
    title: 'Essayer avec votre fiche',
    body: `Photographiez votre fiche de débit et recevez votre plan de coupe. Inscription gratuite, ${SIGNUP_FREE_CREDITS} crédits offerts, sans carte bancaire : `,
    signupLabel: SIGNUP_LABEL,
    contactLead: 'Une question ? Téléphone et WhatsApp : ',
    emailLead: ' · E-mail : ',
  },
  footnote: `Informations sur les autres éditeurs relevées le ${CHECKED.fr} sur leurs sites officiels.`,
  ogImageAlt: "Plan de découpe optimisé dans l'atelier QatliA",
};

const EN: ComparatifContent = {
  breadcrumbHome: 'Home',
  breadcrumbCurrent: 'Comparison',
  intro:
    'The right software depends on how you work: typing your parts on a keyboard, or starting from a cut list written by hand. This page compares four tools on six criteria.',
  howToRead: {
    title: 'How to read this comparison',
    paragraphs: [
      `Every piece of information about another tool comes from its publisher's website, checked on ${CHECKED.en}. When the publisher says nothing on a point, we write "not stated". Features and prices change: check the publisher's website before you choose.`,
      'The information about QatliA is about our own service.',
    ],
  },
  table: {
    title: 'The table',
    headers: ['Criterion', 'QatliA', 'CutList Optimizer', 'MaxCut', 'OptiCut'],
    rows: [
      {
        label: 'Entering parts',
        qatlia: {
          strong: 'Photo of a cut list',
          text: ', or a table typed on the keyboard (possible without an account), CSV or Excel (.xlsx) import, copy-paste from a spreadsheet',
        },
        cutlist: 'Table, CSV or Excel (.xlsx) import, copy-paste from a spreadsheet',
        maxcut: 'Table, import from CSV or a spreadsheet, library of saved parts',
        opticut: 'Table, import of text files (CSV, Excel…)',
      },
      {
        label: 'Photo reading',
        qatlia: { text: 'Yes: handwritten cut list, several sheets per analysis' },
        cutlist: 'Not stated',
        maxcut: 'Not stated',
        opticut: 'Not stated',
      },
      {
        label: 'Edge banding',
        qatlia: { text: 'Read on the paper sheet (a column, or strokes at the end of the line), drawn as blue dashed lines on the plan' },
        cutlist: 'Yes: banded sides chosen part by part, shown on the labels',
        maxcut: 'Yes: edging entered with each part, counted in the job cost',
        opticut: 'Yes: each edge is defined by its material or its thickness',
      },
      {
        label: 'Languages',
        qatlia: { text: 'Interface in French, English and Arabic; handwritten lists read in French and Arabic' },
        cutlist: '24 languages on the web version, without Arabic',
        maxcut: 'English (other languages translated by users, not guaranteed by the publisher)',
        opticut: 'Software languages not stated (website in French, English and German)',
      },
      {
        label: 'Arabic',
        qatlia: { text: 'Yes: Arabic interface, cut lists written in Arabic are read' },
        cutlist: 'No (24 languages, without Arabic)',
        maxcut: 'Not stated',
        opticut: 'Not stated',
      },
      {
        label: 'Price',
        qatlia: 'price',
        cutlist: 'Free version limited in number of calculations, then paid plans',
        maxcut: 'Free Community edition with limits, paid Business edition',
        opticut: 'Prices not published; versions limited to 50, 200 or 500 parts, or unlimited; free demo',
      },
      {
        label: 'Platform',
        qatlia: { text: 'In the browser, on phone and computer, nothing to install' },
        cutlist: 'Web, Android, iPhone, iPad and Mac',
        maxcut: 'Windows',
        opticut: 'Windows',
      },
    ],
    note: `Checked on ${CHECKED.en} on cutlistoptimizer.com, maxcutsoftware.com and boole.eu. The paid prices of CutList Optimizer and MaxCut depend on the country: see the publisher's website.`,
  },
  photo: {
    title: 'What we checked about photo reading',
    lead: `Checked on ${CHECKED.en} on the publishers' websites:`,
    items: [
      'QuickCut and CutList Workspace also read a handwritten list from a photo.',
      'CutOptima announces photo import as "coming soon".',
      'Cutlistor reads a sketch or a drawing from a photo.',
    ],
    conclusion: 'Reading a photo is therefore not specific to QatliA. If it is your one criterion, compare these tools.',
  },
  competitors: {
    title: 'What each competitor does well',
    entries: [
      {
        name: 'CutList Optimizer',
        detail: ' (Cloptimizer, Portugal)',
        items: [
          'Every feature can be used for free, within a limit of calculations.',
          'Grain direction set part by part.',
          'A label per part, with its dimensions, material and edge banding.',
          'PDF, image, Excel, DXF and SVG exports.',
          'Works in the browser, on Android, iPhone, iPad and Mac.',
        ],
      },
      {
        name: 'MaxCut',
        detail: ' (MaxCut Software)',
        items: [
          'The cost of each job is calculated before cutting: material, cutting and edging.',
          'Layouts take the machine into account: each layout must be cuttable in the workshop.',
          'The free edition has no cap on parts per project.',
          'DXF export to a CNC machine, quotes, labels and reports.',
        ],
      },
      {
        name: 'OptiCut',
        detail: ' (Boole & Partners, France)',
        items: [
          'An algorithm developed and improved for more than 30 years.',
          'Grain direction and grain continuity across several parts, stock and reusable offcuts.',
          'Panels and bars, for wood, metal or glass.',
          'Labels with QR codes and barcodes, export to an ERP, control of CNC saws with the Pro-PP version, launch from PolyBoard.',
        ],
      },
    ],
  },
  choose: {
    title: 'Which one to choose?',
    items: [
      { strong: 'You type your parts and want a free tool on phone or computer', text: ': CutList Optimizer.' },
      { strong: 'You work on a Windows PC and want to cost every job', text: ': MaxCut.' },
      { strong: 'Your workshop has a CNC saw or an ERP', text: ': OptiCut.' },
      { strong: 'Your cut lists are written by hand, in French or in Arabic', text: ': QatliA.' },
    ],
  },
  qatlia: {
    title: 'What QatliA does',
    intro:
      'QatliA turns the photo of a handwritten cut list into a cutting plan: measurements and edge banding are read automatically, in French and in Arabic.',
    items: [
      {
        strong: 'Edge banding read on the paper sheet.',
        text: ' Symbols and strokes at the end of the line are recognised. The plan draws the edges to band as blue dashed lines, on screen and in print.',
      },
      { strong: 'Several sheets per analysis', text: ': all the parts of a job in one plan.' },
      { strong: 'Panels with a grain pattern.', text: ' The first measurement follows the grain direction, vertical or horizontal.' },
      {
        strong: 'Panels with an integrated handle (J profile).',
        text: ' Each part is marked with or without a handle; the plan places the parts with a handle against a profiled edge of the panel.',
      },
      { strong: 'Guillotine cuts.', text: ' The PDF report gives the plan, the dimensions and the parts list.' },
      { strong: 'Free exports', text: ': PDF, DXF, JSON, PNG and quotation, plus a CSV export of the measurements.' },
      {
        strong: "Documents in the workshop's name",
        text: ': logo, name and phone on the cutting plan and the quotation; the company ID numbers (ICE, IF) on the quotation too.',
      },
      { strong: 'Quotation', text: ' with labour (flat fee, per metre of cut or per panel) and edge banding counted at the price per metre you enter.' },
    ],
  },
  audience: {
    title: 'Who QatliA is for',
    items: [
      'Panel suppliers that cut for their customers and receive lists written by hand.',
      'Cabinet makers who already have their cut list on paper and want a plan without typing it all again.',
      'Workshops that work in French, in Arabic or in English.',
    ],
    note: 'QatliA runs in the browser, on a phone as well as on a computer, with nothing to install. Calculating the plan and reading a photo require a free account.',
  },
  pricing: {
    title: 'QatliA prices',
    intro: `Sign-up is free: ${SIGNUP_FREE_CREDITS} free credits, no bank card. ${credits(VISION_CREDIT_COST, 'en')} = 1 analysis.`,
    headers: ['Pack', 'Credits', 'Morocco', 'Europe', 'Other countries'],
  },
  faqTitle: 'Frequently asked questions',
  cta: {
    title: 'Try it with your own cut list',
    body: `Take a photo of your cut list and get your cutting plan. Free sign-up, ${SIGNUP_FREE_CREDITS} free credits, no bank card: `,
    signupLabel: SIGNUP_LABEL,
    contactLead: 'A question? Phone and WhatsApp: ',
    emailLead: ' · E-mail: ',
  },
  footnote: `Information about other publishers checked on ${CHECKED.en} on their official websites.`,
  ogImageAlt: 'Optimised cutting plan in the QatliA workshop',
};

const AR: ComparatifContent = {
  breadcrumbHome: 'الرئيسية',
  breadcrumbCurrent: 'المقارنة',
  intro:
    'البرنامج المناسب يتبع طريقة عملك: هل تكتب القطع بلوحة المفاتيح، أم تبدأ من ورقة قياسات مكتوبة باليد؟ هذه الصفحة تقارن أربعة برامج في ستة معايير.',
  howToRead: {
    title: 'كيف تقرأ هذه المقارنة',
    paragraphs: [
      `كل معلومة عن برنامج آخر مأخوذة من موقع الشركة التي تنشره، بتاريخ ${CHECKED.ar}. إذا لم تذكر الشركة شيئًا عن نقطة ما، نكتب: « غير مذكور ». الخصائص والأسعار تتغير: راجع موقع الشركة قبل أن تختار.`,
      'المعلومات عن كاطليا هي معلومات خدمتنا نحن.',
    ],
  },
  table: {
    title: 'الجدول',
    headers: ['المعيار', 'كاطليا (QatliA)', 'CutList Optimizer', 'MaxCut', 'OptiCut'],
    rows: [
      {
        label: 'إدخال القطع',
        qatlia: {
          strong: 'صورة ورقة القياسات',
          text: '، أو جدول يُكتب بلوحة المفاتيح (ممكن بدون حساب)، أو استيراد ملف CSV أو Excel (.xlsx)، أو نسخ ولصق من جدول بيانات',
        },
        cutlist: 'جدول، استيراد CSV أو Excel (.xlsx)، نسخ ولصق من جدول بيانات',
        maxcut: 'جدول، استيراد من CSV أو من جدول بيانات، مكتبة للقطع المحفوظة',
        opticut: 'جدول، استيراد ملفات نصية (CSV، Excel…)',
      },
      {
        label: 'قراءة الصورة',
        qatlia: { text: 'نعم: ورقة قياسات مكتوبة باليد، وعدة أوراق في التحليل الواحد' },
        cutlist: 'غير مذكور',
        maxcut: 'غير مذكور',
        opticut: 'غير مذكور',
      },
      {
        label: 'الحواف',
        qatlia: { text: 'تُقرأ من الورقة (عمود، أو خطوط في آخر السطر)، وتُرسم بخطوط زرقاء متقطعة على المخطط' },
        cutlist: 'نعم: تُختار الجوانب المغطاة قطعة بقطعة، وتظهر على الملصقات',
        maxcut: 'نعم: تُدخل الحواف مع كل قطعة، وتُحسب في تكلفة العمل',
        opticut: 'نعم: تُحدَّد كل حافة بمادتها أو بسمكها',
      },
      {
        label: 'اللغات',
        qatlia: { text: 'الواجهة بالعربية والفرنسية والإنجليزية؛ الأوراق تُقرأ بالعربية والفرنسية' },
        cutlist: '24 لغة في نسخة الويب، ليست العربية منها',
        maxcut: 'الإنجليزية (لغات أخرى ترجمها مستخدمون، دون ضمان من الشركة)',
        opticut: 'لغات البرنامج غير مذكورة (الموقع بالفرنسية والإنجليزية والألمانية)',
      },
      {
        label: 'العربية',
        qatlia: { text: 'نعم: واجهة بالعربية، وتُقرأ الأوراق المكتوبة بالعربية' },
        cutlist: 'لا (24 لغة، ليست العربية منها)',
        maxcut: 'غير مذكور',
        opticut: 'غير مذكور',
      },
      {
        label: 'السعر',
        qatlia: 'price',
        cutlist: 'نسخة مجانية محدودة في عدد الحسابات، ثم عروض مدفوعة',
        maxcut: 'نسخة Community مجانية بحدود، ونسخة Business مدفوعة',
        opticut: 'الأسعار غير منشورة؛ نسخ محدودة في 50 أو 200 أو 500 قطعة، أو بلا حد؛ نسخة تجريبية مجانية',
      },
      {
        label: 'المنصة',
        qatlia: { text: 'في المتصفح، على الهاتف والحاسوب، دون تثبيت' },
        cutlist: 'الويب، Android، iPhone، iPad و Mac',
        maxcut: 'Windows',
        opticut: 'Windows',
      },
    ],
    note: `المعلومات مأخوذة بتاريخ ${CHECKED.ar} من cutlistoptimizer.com و maxcutsoftware.com و boole.eu. الأسعار المدفوعة في CutList Optimizer و MaxCut تتبع البلد: راجعها في موقع الشركة.`,
  },
  photo: {
    title: 'ما تحققنا منه عن قراءة الصورة',
    lead: `معلومات مأخوذة بتاريخ ${CHECKED.ar} من مواقع الشركات:`,
    items: [
      'QuickCut و CutList Workspace يقرآن أيضًا لائحة مكتوبة باليد من صورة.',
      'CutOptima يعلن أن الاستيراد من صورة سيتوفر « قريبًا ».',
      'Cutlistor يقرأ رسمًا أو مخططًا من صورة.',
    ],
    conclusion: 'قراءة الصورة ليست إذن خاصة بكاطليا. إذا كانت هي معيارك الأول، قارن بين هذه الأدوات.',
  },
  competitors: {
    title: 'ما يتقنه كل منافس',
    entries: [
      {
        name: 'CutList Optimizer',
        detail: ' (Cloptimizer، البرتغال)',
        items: [
          'كل الخصائص تُستعمل مجانًا، في حدود عدد من الحسابات.',
          'اتجاه العروق يُضبط قطعة بقطعة.',
          'ملصق لكل قطعة، فيه قياساتها ومادتها وحوافها.',
          'تصدير PDF وصورة و Excel و DXF و SVG.',
          'يعمل في المتصفح، وعلى Android و iPhone و iPad و Mac.',
        ],
      },
      {
        name: 'MaxCut',
        detail: ' (MaxCut Software)',
        items: [
          'تكلفة كل عمل تُحسب قبل القطع: المادة والقطع والحواف.',
          'المخططات تراعي الآلة: كل مخطط يجب أن يكون قابلًا للقطع في الورشة.',
          'النسخة المجانية بلا حد لعدد القطع في المشروع.',
          'تصدير DXF إلى آلة بتحكم رقمي، وعروض أسعار وملصقات وتقارير.',
        ],
      },
      {
        name: 'OptiCut',
        detail: ' (Boole & Partners، فرنسا)',
        items: [
          'خوارزمية تُطوَّر وتُحسَّن منذ أكثر من 30 سنة.',
          'اتجاه العروق واستمرار العروق بين عدة قطع، والمخزون والبواقي القابلة للاستعمال.',
          'ألواح وقضبان، للخشب أو المعدن أو الزجاج.',
          'ملصقات برموز QR ورموز شريطية، تصدير إلى نظام ERP، تشغيل مناشير بتحكم رقمي مع نسخة Pro-PP، وتشغيل من PolyBoard.',
        ],
      },
    ],
  },
  choose: {
    title: 'أيها تختار؟',
    items: [
      { strong: 'تكتب القطع بلوحة المفاتيح وتريد أداة مجانية على الهاتف أو الحاسوب', text: ': CutList Optimizer.' },
      { strong: 'تعمل على حاسوب Windows وتريد حساب تكلفة كل عمل', text: ': MaxCut.' },
      { strong: 'ورشتك فيها منشار بتحكم رقمي أو نظام ERP', text: ': OptiCut.' },
      { strong: 'أوراق قياساتك مكتوبة باليد، بالعربية أو بالفرنسية', text: ': كاطليا.' },
    ],
  },
  qatlia: {
    title: 'ما يفعله كاطليا',
    intro: 'كاطليا يحوّل صورة ورقة القياسات المكتوبة باليد إلى مخطط قطع: القياسات والحواف تُقرأ تلقائيًا، بالعربية والفرنسية.',
    items: [
      {
        strong: 'الحواف تُقرأ من الورقة.',
        text: ' الرموز والخطوط في آخر السطر تُعرَف. المخطط يرسم الحواف بخطوط زرقاء متقطعة على الجوانب التي تُغطى، على الشاشة وعند الطباعة.',
      },
      { strong: 'عدة أوراق في التحليل الواحد', text: ': كل قطع المشروع في مخطط واحد.' },
      { strong: 'ألواح ذات عروق.', text: ' القياس الأول يتبع اتجاه العروق، عموديًا أو أفقيًا.' },
      {
        strong: 'ألواح بمقبض مدمج (شكل J).',
        text: ' كل قطعة تُعلَّم بمقبض أو بدون مقبض؛ المخطط يضع القطع ذات المقبض عند حافة اللوح المشكَّلة.',
      },
      { strong: 'المنشار القاطع.', text: ' تقرير PDF يعطي المخطط والقياسات ولائحة القطع.' },
      { strong: 'تصدير مجاني', text: ': PDF و DXF و JSON و PNG وعرض السعر، مع تصدير CSV للقياسات.' },
      {
        strong: 'وثائق باسم الورشة',
        text: ': الشعار والاسم والهاتف على مخطط القطع وعلى عرض السعر؛ وأرقام تعريف الشركة (ICE و IF) على عرض السعر أيضًا.',
      },
      { strong: 'عرض السعر', text: ' فيه اليد العاملة (مبلغ ثابت، أو بحسب متر القطع، أو على كل لوح)، والحواف محسوبة بسعر المتر الذي تدخله.' },
    ],
  },
  audience: {
    title: 'لمن يصلح كاطليا',
    items: [
      'مستودعات الألواح التي تقطع لعملائها وتستقبل أوراقًا مكتوبة باليد.',
      'النجارون الذين عندهم ورقة القياسات على الورق ويريدون مخططًا دون إعادة كتابة كل شيء.',
      'الورش التي تعمل بالعربية أو بالفرنسية أو بالإنجليزية.',
    ],
    note: 'كاطليا يعمل في المتصفح، على الهاتف كما على الحاسوب، دون تثبيت. حساب المخطط وقراءة الصورة يحتاجان إلى حساب مجاني.',
  },
  pricing: {
    title: 'أسعار كاطليا',
    intro: `التسجيل مجاني: ${SIGNUP_FREE_CREDITS} رصيدًا مجانيًا، دون بطاقة بنكية. ${credits(VISION_CREDIT_COST, 'ar')} = تحليل واحد.`,
    headers: ['الباقة', 'الرصيد', 'المغرب', 'أوروبا', 'باقي البلدان'],
  },
  faqTitle: 'أسئلة متكررة',
  cta: {
    title: 'جرّب بورقتك',
    body: `صوّر ورقة قياساتك واحصل على مخطط القطع. التسجيل مجاني، ${SIGNUP_FREE_CREDITS} رصيدًا مجانيًا، دون بطاقة بنكية: `,
    signupLabel: SIGNUP_LABEL,
    contactLead: 'عندك سؤال؟ الهاتف وواتساب: ',
    emailLead: ' · البريد الإلكتروني: ',
  },
  footnote: `المعلومات عن الشركات الأخرى مأخوذة بتاريخ ${CHECKED.ar} من مواقعها الرسمية.`,
  ogImageAlt: 'مخطط قطع في ورشة كاطليا',
};

export const COMPARATIF_CONTENTS: Record<ComparatifLocale, ComparatifContent> = { fr: FR, en: EN, ar: AR };
/** The French text, the first one published. */
export const COMPARATIF_CONTENT = FR;

/**
 * The ways to pay, as /credits offers them: the card only while the owner's
 * switch (CARD_PAYMENT_SHOWN, src/lib/billing/payment-methods.ts) is on.
 * Wafacash is hidden on /credits, so it is never named here.
 */
export function comparatifPayment(cardShown: boolean, locale: ComparatifLocale = 'fr'): string {
  return PAYMENT[locale][cardShown ? 'card' : 'noCard'];
}

const PAYMENT: Record<ComparatifLocale, { card: string; noCard: string }> = {
  fr: {
    card: 'Paiement par carte bancaire (Visa, Mastercard), Apple Pay ou Google Pay. Au Maroc, aussi en dirhams, par virement bancaire ou en espèces chez Cash Plus.',
    noCard: 'Paiement en dirhams, par virement bancaire ou en espèces chez Cash Plus.',
  },
  en: {
    card: 'Pay by bank card (Visa, Mastercard), Apple Pay or Google Pay. In Morocco, also in dirhams, by bank transfer or in cash at Cash Plus.',
    noCard: 'Payment in dirhams, by bank transfer or in cash at Cash Plus, in Morocco.',
  },
  ar: {
    // Non-breaking spaces: a Latin name cut at the end of a right-to-left line reads backwards.
    card: 'الدفع بالبطاقة البنكية (Visa، Mastercard) أو Apple Pay أو Google Pay. في المغرب، يمكن الدفع أيضًا بالدرهم، بالتحويل البنكي أو نقدًا لدى Cash Plus.',
    noCard: 'الدفع بالدرهم، بالتحويل البنكي أو نقدًا لدى Cash Plus، في المغرب.',
  },
};

/** The question about paying, last in the FAQ, as the switch decides. */
const PAYMENT_FAQ: Record<ComparatifLocale, { question: string; card: string; noCard: string }> = {
  fr: {
    question: 'Peut-on payer en dirhams ?',
    card: 'Oui, par virement bancaire ou en espèces chez Cash Plus. La carte bancaire est débitée en euros ou en dollars.',
    noCard: 'Oui, par virement bancaire ou en espèces chez Cash Plus.',
  },
  en: {
    question: 'Which currencies can I pay in?',
    card: 'Bank cards are charged in euros or in US dollars. In Morocco, you can also pay in dirhams, by bank transfer or in cash at Cash Plus.',
    noCard: 'For now, in dirhams: by bank transfer or in cash at Cash Plus, in Morocco.',
  },
  ar: {
    question: 'بأي عملة يمكن الدفع؟',
    card: 'البطاقة البنكية تُخصم باليورو أو بالدولار الأمريكي. في المغرب، يمكن الدفع أيضًا بالدرهم، بالتحويل البنكي أو نقدًا لدى Cash Plus.',
    noCard: 'حاليًا بالدرهم: بالتحويل البنكي أو نقدًا لدى Cash Plus، في المغرب.',
  },
};

/** The FAQ, shown on the page and given word for word to the JSON-LD. */
export function comparatifFaq(cardShown: boolean, locale: ComparatifLocale = 'fr'): readonly FaqEntry[] {
  const payment = PAYMENT_FAQ[locale];
  return [...COMMON_FAQ[locale], { question: payment.question, answer: cardShown ? payment.card : payment.noCard }];
}

const COMMON_FAQ: Record<ComparatifLocale, readonly FaqEntry[]> = {
  fr: [
    {
      question: 'Quel logiciel de plan de coupe choisir ?',
      answer:
        'Choisissez selon votre point de départ et votre matériel : pièces saisies au clavier ou fiche manuscrite, ordinateur Windows, téléphone ou navigateur, scie à commande numérique ou non. Testez chaque outil avec une de vos vraies fiches avant de décider.',
    },
    {
      question: 'Quelle alternative à CutList Optimizer, MaxCut ou OptiCoupe ?',
      answer: `Si vos fiches de débit sont écrites à la main, QatliA part de leur photo, lit les mesures et les chants, en français et en arabe. CutList Optimizer, MaxCut et OptiCut n'indiquent pas de lecture de photo sur leurs sites (relevé du ${CHECKED.fr}).`,
    },
    {
      question: 'Ces logiciels gèrent-ils les chants ?',
      answer: 'Oui, les quatre. QatliA lit en plus les chants directement sur la fiche papier.',
    },
    {
      question: 'QatliA est-il le seul à lire une photo de fiche ?',
      answer: `Non. QuickCut et CutList Workspace lisent aussi une liste manuscrite en photo, et Cutlistor un croquis (relevé du ${CHECKED.fr}).`,
    },
    {
      question: 'Faut-il un compte pour utiliser QatliA ?',
      answer: `On peut saisir ses pièces sans compte. Calculer le plan et lire une photo demandent un compte gratuit : ${SIGNUP_FREE_CREDITS} crédits offerts, sans carte bancaire.`,
    },
    {
      question: 'Combien coûte une analyse ?',
      answer: `${credits(VISION_CREDIT_COST, 'fr')}. Les exports sont gratuits.`,
    },
  ],
  en: [
    {
      question: 'Which cut list software should I choose?',
      answer:
        'Choose from where you start and from your equipment: parts typed on a keyboard or a handwritten list, a Windows computer, a phone or a browser, a CNC saw or not. Test each tool with one of your real cut lists before you decide.',
    },
    {
      question: 'What is an alternative to CutList Optimizer, MaxCut or OptiCut?',
      answer: `If your cut lists are written by hand, QatliA starts from their photo and reads the measurements and the edge banding, in French and in Arabic. CutList Optimizer, MaxCut and OptiCut do not state photo reading on their websites (checked on ${CHECKED.en}).`,
    },
    {
      question: 'Do these tools handle edge banding?',
      answer: 'Yes, all four. QatliA also reads the edge banding directly on the paper sheet.',
    },
    {
      question: 'Do other tools read a photo of a cut list?',
      answer: `Yes. QuickCut and CutList Workspace also read a handwritten list from a photo, and Cutlistor reads a sketch (checked on ${CHECKED.en}).`,
    },
    {
      question: 'Do I need an account to use QatliA?',
      answer: `You can enter your parts without an account. Calculating the plan and reading a photo require a free account: ${SIGNUP_FREE_CREDITS} free credits, no bank card.`,
    },
    {
      question: 'How much does an analysis cost?',
      answer: `${credits(VISION_CREDIT_COST, 'en')}. Exports are free.`,
    },
  ],
  ar: [
    {
      question: 'أي برنامج لمخطط القطع أختار؟',
      answer:
        'اختر بحسب نقطة بدايتك ومعداتك: قطع تُكتب بلوحة المفاتيح أو ورقة مكتوبة باليد، حاسوب Windows أو هاتف أو متصفح، منشار بتحكم رقمي أو لا. جرّب كل أداة بورقة حقيقية من أوراقك قبل أن تقرر.',
    },
    {
      question: 'ما البديل عن CutList Optimizer أو MaxCut أو OptiCut؟',
      answer: `إذا كانت أوراق قياساتك مكتوبة باليد، فكاطليا يبدأ من صورتها ويقرأ القياسات والحواف، بالعربية والفرنسية. CutList Optimizer و MaxCut و OptiCut لا تذكر قراءة الصورة في مواقعها (بتاريخ ${CHECKED.ar}).`,
    },
    {
      question: 'هل تدعم هذه البرامج الحواف؟',
      answer: 'نعم، الأربعة كلها. وكاطليا يقرأ الحواف مباشرة من الورقة.',
    },
    {
      question: 'هل توجد برامج أخرى تقرأ صورة ورقة القياسات؟',
      answer: `نعم. QuickCut و CutList Workspace يقرآن أيضًا لائحة مكتوبة باليد من صورة، و Cutlistor يقرأ رسمًا (بتاريخ ${CHECKED.ar}).`,
    },
    {
      question: 'هل أحتاج إلى حساب لاستعمال كاطليا؟',
      answer: `يمكن إدخال القطع بدون حساب. حساب المخطط وقراءة الصورة يحتاجان إلى حساب مجاني: ${SIGNUP_FREE_CREDITS} رصيدًا مجانيًا، دون بطاقة بنكية.`,
    },
    {
      question: 'كم يكلف التحليل؟',
      answer: `${credits(VISION_CREDIT_COST, 'ar')}. والتصدير مجاني.`,
    },
  ],
};

const OG_LOCALES: Record<ComparatifLocale, string> = { fr: 'fr_MA', en: 'en_US', ar: 'ar_MA' };

/** hreflang: each version lists the three, the French one as the default. */
export const COMPARATIF_ALTERNATES = {
  fr: COMPARATIF_PATHS.fr,
  en: COMPARATIF_PATHS.en,
  ar: COMPARATIF_PATHS.ar,
  'x-default': COMPARATIF_PATHS.fr,
};

export function comparatifMetadata(locale: ComparatifLocale = 'fr'): Metadata {
  const path = COMPARATIF_PATHS[locale];
  return {
    title: COMPARATIF_TITLES[locale],
    description: COMPARATIF_DESCRIPTIONS[locale],
    alternates: { canonical: path, languages: COMPARATIF_ALTERNATES },
    openGraph: {
      type: 'article',
      siteName: SITE_NAME,
      title: COMPARATIF_TITLES[locale],
      description: COMPARATIF_DESCRIPTIONS[locale],
      url: path,
      locale: OG_LOCALES[locale],
    },
  };
}

/** FAQPage (the visible questions and answers, word for word) and the breadcrumb. */
export function comparatifJsonLd(faq: readonly FaqEntry[], locale: ComparatifLocale = 'fr'): Record<string, unknown>[] {
  const url = `${SITE_URL}${COMPARATIF_PATHS[locale]}`;
  const home = `${SITE_URL}${LANDING_PATHS[locale]}`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      url,
      inLanguage: locale,
      mainEntity: faq.map((entry) => ({
        '@type': 'Question',
        name: entry.question,
        acceptedAnswer: { '@type': 'Answer', text: entry.answer },
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: COMPARATIF_CONTENTS[locale].breadcrumbHome, item: home },
        { '@type': 'ListItem', position: 2, name: COMPARATIF_TITLES[locale], item: url },
      ],
    },
  ];
}
