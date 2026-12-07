/**
 * The comparison page « Logiciels de plan de coupe : lequel choisir en 2026 ? »
 * (/comparatif-logiciels-plan-de-coupe), French only for now.
 *
 * Its FAQ is stated once here: the page renders it and its FAQPage JSON-LD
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
import { COMPARATIF_PATH } from '@/lib/comparatif-path';
import { SITE_NAME, SITE_URL } from '@/lib/seo';

export { COMPARATIF_PATH };
export const COMPARATIF_TITLE = 'Logiciels de plan de coupe : lequel choisir en 2026 ?';
export const COMPARATIF_DESCRIPTION =
  'Comparatif des logiciels de plan de coupe : saisie, lecture de photo, chants, langues, prix, plateforme. Relevé sur les sites des éditeurs.';

/** The day the other software's sites were read, as the page prints it. */
export const COMPARATIF_CHECKED_ON = '06/12/2026';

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

const credit = (count: number) => `${count} crédit${count > 1 ? 's' : ''}`;
const checked = COMPARATIF_CHECKED_ON;

/**
 * Every sentence of the page, in French (the text approved on 2026-12-07,
 * Rawaj task #23). Kept out of the page's JSX, as the blog keeps its articles
 * in markdown: the page only lays it out.
 */
export const COMPARATIF_CONTENT = {
  breadcrumbHome: 'Accueil',
  breadcrumbCurrent: 'Comparatif',
  blogLink: 'Blog',
  intro:
    "Le bon logiciel dépend de votre façon de travailler : saisir les pièces au clavier, ou partir d'une fiche de débit écrite à la main. Cette page compare quatre logiciels sur six critères.",
  howToRead: {
    title: 'Comment lire ce comparatif',
    paragraphs: [
      `Chaque information sur un autre logiciel vient du site de son éditeur, relevée le ${checked}. Quand l'éditeur ne dit rien sur un point, nous l'écrivons : « non indiqué ». Les fonctions et les tarifs changent : vérifiez sur le site de l'éditeur avant de choisir.`,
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
    ] as CriterionRow[],
    note: `Relevé le ${checked} sur cutlistoptimizer.com, maxcutsoftware.com et boole.eu. Les tarifs payants de CutList Optimizer et de MaxCut dépendent du pays : consultez-les sur le site de l'éditeur.`,
  },
  photo: {
    title: 'Ce que nous avons vérifié sur la lecture de photo',
    lead: `Relevé le ${checked} sur les sites des éditeurs :`,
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
    ] as RichLine[],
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
      { strong: 'Devis', text: " avec main-d'œuvre (forfait ou au mètre de coupe) et chants comptés au prix du mètre saisi." },
    ] as RichLine[],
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
    intro: `L'inscription est gratuite : ${SIGNUP_FREE_CREDITS} crédits offerts, sans carte bancaire. ${credit(VISION_CREDIT_COST)} = 1 analyse.`,
    headers: ['Pack', 'Crédits', 'Maroc', 'Europe', 'Autres pays'],
  },
  faqTitle: 'Questions fréquentes',
  cta: {
    title: 'Essayer avec votre fiche',
    body: `Photographiez votre fiche de débit et recevez votre plan de coupe. Inscription gratuite, ${SIGNUP_FREE_CREDITS} crédits offerts, sans carte bancaire : `,
    signupLabel: 'https://qatlia.ma/signup',
    contactLead: 'Une question ? Téléphone et WhatsApp : ',
    emailLead: ' · E-mail : ',
  },
  footnote: `Informations sur les autres éditeurs relevées le ${checked} sur leurs sites officiels.`,
  ogImageAlt: "Plan de découpe optimisé dans l'atelier QatliA",
} as const;

/**
 * The ways to pay, as /credits offers them: the card only while the owner's
 * switch (CARD_PAYMENT_SHOWN, src/lib/billing/payment-methods.ts) is on.
 */
export function comparatifPayment(cardShown: boolean): string {
  return cardShown
    ? 'Paiement par carte bancaire (Visa, Mastercard), Apple Pay ou Google Pay. Au Maroc, aussi en dirhams, par virement bancaire ou en espèces chez Cash Plus.'
    : 'Paiement en dirhams, par virement bancaire ou en espèces chez Cash Plus.';
}

/** The FAQ, shown on the page and given word for word to the JSON-LD. */
export function comparatifFaq(cardShown: boolean): readonly FaqEntry[] {
  return [
    ...COMMON_FAQ,
    {
      question: 'Peut-on payer en dirhams ?',
      answer: cardShown
        ? 'Oui, par virement bancaire ou en espèces chez Cash Plus. La carte bancaire est débitée en euros ou en dollars.'
        : 'Oui, par virement bancaire ou en espèces chez Cash Plus.',
    },
  ];
}

const COMMON_FAQ: readonly FaqEntry[] = [
  {
    question: 'Quel logiciel de plan de coupe choisir ?',
    answer:
      'Choisissez selon votre point de départ et votre matériel : pièces saisies au clavier ou fiche manuscrite, ordinateur Windows, téléphone ou navigateur, scie à commande numérique ou non. Testez chaque outil avec une de vos vraies fiches avant de décider.',
  },
  {
    question: 'Quelle alternative à CutList Optimizer, MaxCut ou OptiCoupe ?',
    answer: `Si vos fiches de débit sont écrites à la main, QatliA part de leur photo, lit les mesures et les chants, en français et en arabe. CutList Optimizer, MaxCut et OptiCut n'indiquent pas de lecture de photo sur leurs sites (relevé du ${COMPARATIF_CHECKED_ON}).`,
  },
  {
    question: 'Ces logiciels gèrent-ils les chants ?',
    answer: 'Oui, les quatre. QatliA lit en plus les chants directement sur la fiche papier.',
  },
  {
    question: 'QatliA est-il le seul à lire une photo de fiche ?',
    answer: `Non. QuickCut et CutList Workspace lisent aussi une liste manuscrite en photo, et Cutlistor un croquis (relevé du ${COMPARATIF_CHECKED_ON}).`,
  },
  {
    question: 'Faut-il un compte pour utiliser QatliA ?',
    answer: `On peut saisir ses pièces sans compte. Calculer le plan et lire une photo demandent un compte gratuit : ${SIGNUP_FREE_CREDITS} crédits offerts, sans carte bancaire.`,
  },
  {
    question: 'Combien coûte une analyse ?',
    answer: `${credit(VISION_CREDIT_COST)}. Les exports sont gratuits.`,
  },
];

export function comparatifMetadata(): Metadata {
  return {
    title: COMPARATIF_TITLE,
    description: COMPARATIF_DESCRIPTION,
    alternates: { canonical: COMPARATIF_PATH },
    openGraph: {
      type: 'article',
      siteName: SITE_NAME,
      title: COMPARATIF_TITLE,
      description: COMPARATIF_DESCRIPTION,
      url: COMPARATIF_PATH,
      locale: 'fr_MA',
    },
  };
}

/** FAQPage (the visible questions and answers, word for word) and the breadcrumb. */
export function comparatifJsonLd(faq: readonly FaqEntry[]): Record<string, unknown>[] {
  const url = `${SITE_URL}${COMPARATIF_PATH}`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      url,
      inLanguage: 'fr',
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
        { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: COMPARATIF_TITLE, item: url },
      ],
    },
  ];
}
