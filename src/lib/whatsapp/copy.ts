/**
 * Fixed WhatsApp replies (French and Moroccan Arabic).
 *
 * Pure module: the texts the bot sends without calling the assistant. The demo
 * video link always comes before the site link so WhatsApp builds the video
 * preview from the first URL of the message.
 */

import { CREDIT_PACKS, formatMAD } from '@/lib/billing/catalog';
import { SIGNUP_FREE_CREDITS, VISION_CREDIT_COST } from '@/lib/billing/policy';
import { supportWhatsAppUrl } from '@/lib/support';
import type { NotAListKind } from '@/lib/vision/read-cut-list';

export type Lang = 'fr' | 'ar';

/**
 * The short « comment ça marche » videos, one per language (owner,
 * 28/11/2026). The bot speaks darija and French; the English one is kept for
 * when it speaks English too.
 */
export const DEMO_VIDEOS = {
  ar: 'https://youtube.com/shorts/aPAFVCLU81U',
  fr: 'https://youtube.com/shorts/dHbFsK0vMXU',
  en: 'https://youtube.com/shorts/eC732JD5qOE',
} as const;

/**
 * The long video « QatliA de A à Z » in the reader's language, published on the
 * Qatlia channel (darija on 29/11/2026, French on 30/11/2026): the Démo answer
 * and the assistant give it. The English one (gwDckSTtUB4) is on YouTube only,
 * since the bot speaks darija and French.
 */
export const DETAILED_VIDEOS: Record<Lang, string> = {
  ar: 'https://youtu.be/_74bs_X2cuE',
  fr: 'https://youtu.be/rpPj1KqF14I',
};

/**
 * Short links: each redirects to its page with `utm_source=whatsapp`
 * (next.config.mjs), so a sign-up is still traced back to WhatsApp
 * (src/lib/acquisition.ts) while the prospect never reads the tag; the site
 * then drops it from the address bar (src/components/ClientShell.tsx).
 */
/** The site in the reader's language: the darija texts open the Arabic landing page. */
export const SITE_LINKS: Record<Lang, string> = {
  fr: 'https://qatlia.ma/wa',
  ar: 'https://qatlia.ma/wa/ar',
};

/** The workshop opens without an account: the photo is kept and read right after sign-up. */
export const ATELIER_LINK = 'https://qatlia.ma/wa/atelier';

/**
 * What a list sent after the free read does next, before ATELIER_LINK: in
 * darija the site is « الموقع » (compteabdessadek, 18/12/2026: « ما فهمتش شنو
 * هي ورشة »), the same photo works there as here, and the first tries are
 * free: « رصيد » as in the pricing message (PR #207), never a cost per sheet.
 * French: `SITE_NEXT.fr` follows « Vos autres listes de pièces, », `SITE_VIA_FR`
 * follows « Pour revoir son plan, ou pour vos autres listes de pièces, ».
 */
const FREE_FR = `Créez votre compte, avec ${SIGNUP_FREE_CREDITS} essais gratuits :`;
const SITE_NEXT: Record<Lang, string> = {
  ar: `لائحة البياسات الأخرى، صوّرها فالموقع بحال هنا، ولا كتبها. دير حساب، وعندك ${SIGNUP_FREE_CREDITS} رصيد مجانا:`,
  fr: `en photo ou tapées, se font sur le site, comme ici. ${FREE_FR}`,
};
const SITE_VIA_FR = `en photo ou tapées, passez par le site : ça marche comme ici. ${FREE_FR}`;

/**
 * The purchase page. It opens in the browser even when the Play Store app is
 * installed (the app takes neither /wa nor /credits), and the app has no
 * purchase page.
 */
export const CREDITS_LINK = 'https://qatlia.ma/wa/credits';

/** The Android app on Google Play, live since 15/12/2026 (mobile/android, com.qatlia.app). */
export const PLAY_STORE_LINK = 'https://play.google.com/store/apps/details?id=com.qatlia.app';

const SUPPORT_URL = supportWhatsAppUrl();

/**
 * The text gives the advisor's number (Pelé Grosso, 04/12/2026: the assistant
 * wrote it in its own reply, then the route sent the redirect message too).
 */
export function carriesAdvisorLink(text: string): boolean {
  return text.includes(SUPPORT_URL);
}

// Packs are listed from the catalog so a price change reaches the bot too.
const PACK_LINES_FR = Object.values(CREDIT_PACKS)
  .map((pack) => `• ${pack.credits} crédits : ${formatMAD(pack.priceMAD)}`)
  .join('\n');
const PACK_LINES_AR = Object.values(CREDIT_PACKS)
  .map((pack) => `• ${pack.credits} رصيد بـ ${pack.priceMAD} درهم`)
  .join('\n');

/**
 * A tappable reply button. A menu button's id is the menu digit, so a tap is
 * routed exactly like typing it; a drawing's list has its own ids (drawing-answer.ts).
 */
export interface MenuButton {
  /**
   * `login`: asks for the login link (LOGIN_BUTTON_ID, src/lib/whatsapp/login-link.ts).
   * `link_yes` / `link_no`: answer « link this number to that account? » (link-account.ts).
   * `pdf:<readId>`: sends that read's plan to print (PDF_BUTTON_PREFIX, src/lib/whatsapp/plan-pdf.ts).
   * `comma:<readId>:…`: answers « 195 or 19,5? » (commaButtons, src/lib/whatsapp/comma-question.ts).
   */
  id: '1' | '2' | '3' | 'list_ok' | 'list_edit' | 'login' | 'link_yes' | 'link_no' | `pdf:${string}` | `comma:${string}`;
  title: string;
}

/** Under a piece list proposed from a drawing (src/lib/whatsapp/drawing-pieces.ts). */
export const DRAWING_BUTTONS: Record<Lang, readonly MenuButton[]> = {
  ar: [
    { id: 'list_ok', title: '✅ صحيح' },
    { id: 'list_edit', title: '✏️ بدّل' },
  ],
  fr: [
    { id: 'list_ok', title: "✅ C'est bon" },
    { id: 'list_edit', title: '✏️ Corriger' },
  ],
};

/** WhatsApp caps a reply button title at 20 characters; the greeting is bilingual, so are the titles. */
export const MENU_BUTTON_TITLE_MAX = 20;

export const MENU_BUTTONS: readonly MenuButton[] = [
  { id: '1', title: 'Démo · كيفاش كيخدم' },
  { id: '2', title: 'Tarifs · الأثمنة' },
  { id: '3', title: 'Conseiller · مستشار' },
];

/**
 * The login link (spec 2026-12-19-whatsapp-connexion): nobody types a word,
 * they tap. The id of every button that asks for the link (under a plan, in
 * the menu); a tap comes back as this text (payload.ts buttonText).
 */
export const LOGIN_BUTTON_ID: MenuButton['id'] = 'login';

export const LOGIN_COPY = {
  /** Under each plan of an account, with loginOfferButton. */
  offer: {
    ar: '📂 باش تشوف المشاريع ديالك وتطبع المخطط:',
    fr: '📂 Pour voir vos projets et imprimer le plan :',
  },
  /** The link itself, sent as a button (send.ts sendLinkButton): the address never shows. */
  link: {
    ar: '🔑 هاد الرابط كيدخلك للحساب ديالك. ما تعطيه لحتى واحد.',
    fr: '🔑 Ce lien vous connecte à votre compte. Ne le partagez avec personne.',
  },
  linkButton: { ar: 'افتح الحساب', fr: 'Ouvrir mon compte' },
  /** Asked again within LOGIN_DOUBLE_TAP_MS: the link just sent is still the valid one. */
  justSent: {
    ar: 'صيفطت ليك الرابط قبل شوية، شوف الميساج اللي فوق 👆',
    fr: 'Je viens de vous envoyer le lien, juste au-dessus 👆',
  },
  /** More than LOGIN_LINKS_PER_HOUR: never « look above », that link may be used already. */
  tooMany: {
    ar: 'طلبتي بزاف ديال الروابط. عاود من بعد شوية 🙏',
    fr: 'Trop de liens demandés. Réessayez dans un moment 🙏',
  },
  /** The number's account was opened on the site (Google or e-mail): no link from here (login-link.ts). */
  siteAccount: {
    ar: 'الحساب ديالك تحل فالموقع بـ Google ولا بالإيميل: دخل بيهم من صفحة الدخول.',
    fr: 'Votre compte a été ouvert sur le site avec Google ou un e-mail : connectez-vous avec eux sur la page de connexion.',
  },
  failed: {
    ar: 'ما قدرتش نوجد ليك الرابط فهاد الوقت 🙏 عاود من بعد شوية.',
    fr: 'Je n’ai pas pu préparer votre lien 🙏 Réessayez dans un moment.',
  },
} as const satisfies Record<string, Record<Lang, string>>;

/**
 * The Android app, offered once per number (app-offer.ts), with a link button.
 * WhatsApp does not say which phone is there, so the text names Android.
 */
export const APP_OFFER_COPY = {
  text: {
    ar: '📱 خويا، إلا كان التيليفون ديالك أندرويد، حمّل تطبيق QatliA: كتلقى فيه المشاريع ديالك كاملين.',
    fr: "📱 Si votre téléphone est un Android, installez l'application QatliA : vous y retrouvez tous vos projets.",
  },
  button: { ar: 'حمّل التطبيق', fr: "Installer l'appli" },
} as const satisfies Record<string, Record<Lang, string>>;

/** The button under each plan of an account. */
export function loginOfferButton(lang: Lang): MenuButton {
  return { id: LOGIN_BUTTON_ID, title: lang === 'ar' ? '🔑 افتح الحساب ديالي' : '🔑 Ouvrir mon compte' };
}

/**
 * The plan to print (spec 2026-12-20-whatsapp-pdf): the 📄 button under each
 * plan of an account names its read, `pdf:<readId>`, not its code (a plan made
 * again on another panel gets a new code). Never « PDF » in darija.
 */
export const PDF_BUTTON_PREFIX = 'pdf:';

export const PDF_COPY = {
  /** The document's caption. */
  caption: {
    ar: '📄 ها هي ورقة المخطط ديالك: طبعها ولا صيفطها للي كيقطع ليك.',
    fr: '📄 Voici votre plan à imprimer : imprimez-le ou envoyez-le à celui qui coupe.',
  },
  /** The read expired, or is not this number's: the account still has the project (with loginOfferButton). */
  gone: {
    ar: 'هاد المخطط ما بقاش هنا. كتلقاه فالحساب ديالك، فالمشاريع:',
    fr: "Ce plan n'est plus disponible ici. Vous le trouvez dans votre compte, dans vos projets :",
  },
  /** The document could not go: the plan's own link, so the artisan always gets something. */
  fallback(lang: Lang, link: string): string {
    return lang === 'ar' ? `ها هو المخطط ديالك، حلو وطبعو من تما 👇\n${link}` : `Voici votre plan, ouvrez-le pour l'imprimer 👇\n${link}`;
  },
} as const;

export function pdfButton(lang: Lang, readId: string): MenuButton {
  return { id: `${PDF_BUTTON_PREFIX}${readId}`, title: lang === 'ar' ? '📄 ورقة المخطط' : '📄 Plan à imprimer' };
}

const PDF_TAP = /^pdf:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** The read id a 📄 tap names (the tap comes back as the button's id), or null for any other text. */
export function pdfTapReadId(text: string | null): string | null {
  return PDF_TAP.exec((text ?? '').trim())?.[1] ?? null;
}

/** A size as the artisans write it (« 19,5 »), kept left to right inside darija. */
const sizeText = (value: number) => String(value).replace('.', ',');
const isolated = (lang: Lang, text: string) => (lang === 'ar' ? `\u2066${text}\u2069` : text);
/** A message stays short: a sheet with more doubtful lines than this shows the first ones. */
const COMMA_LINES_MAX = 6;

/**
 * « 195 or 19,5? » before the plan (src/lib/whatsapp/comma-question.ts): the
 * line as it was read, to find it on the sheet, and one thing to do.
 */
export const COMMA_COPY = {
  question(lang: Lang, lines: readonly { height: number; width: number }[], values: readonly number[]): string {
    const shown = lines.slice(0, COMMA_LINES_MAX).map((line) => isolated(lang, `${sizeText(line.height)} × ${sizeText(line.width)}`));
    if (values.length === 1) {
      const [read, tenth] = [values[0], values[0] / 10].map((value) => isolated(lang, sizeText(value)));
      return lang === 'ar'
        ? `✍️ قبل ما نصيفط ليك المخطط، شوف هاد السطر فالورقة ديالك:\n${shown[0]}\nواش ${read} ولا ${tenth}؟`
        : `✍️ Avant d'envoyer votre plan, regardez cette ligne sur votre feuille :\n${shown[0]}\nC'est ${read} ou ${tenth} ?`;
    }
    return lang === 'ar'
      ? `✍️ قبل ما نصيفط ليك المخطط، شوف هاد القياسات فالورقة ديالك:\n${shown.join('\n')}\nواش صحيحين؟`
      : `✍️ Avant d'envoyer votre plan, regardez ces mesures sur votre feuille :\n${shown.join('\n')}\nElles sont justes ?`;
  },
  /** « ✏️ » tapped: a size alone, never the whole list again. */
  edit: {
    ar: `كتب ليا غير القياس الصحيح، مثلا: ${isolated('ar', '19,5')}`,
    fr: 'Écrivez-moi seulement la bonne mesure, par exemple : 19,5',
  },
  /**
   * « One is wrong », of several (Hermano Madira, 29/12/2026: of five, and he
   * sent the photo again): which one, with commaChoices.
   */
  which: {
    ar: 'شكون فيهم اللي غالط؟ ختارو من هنا 👇',
    fr: 'Laquelle est fausse ? Choisissez-la ici 👇',
  },
  /** The button that opens the list of the sizes, above WhatsApp's three buttons (20 characters at most). */
  listButton: { ar: 'شوف القياسات', fr: 'Voir les mesures' },
  /** The wrong one chosen: its line, and its right size, with editOneButtons. */
  editOne(lang: Lang, line: { height: number; width: number }, read: number): string {
    const [row, wrong, tenth] = [`${sizeText(line.height)} × ${sizeText(line.width)}`, sizeText(read), sizeText(read / 10)].map((text) => isolated(lang, text));
    return lang === 'ar'
      ? `السطر ${row}:\nشنو القياس الصحيح بلاصة ${wrong}؟\nإلا كان ${tenth} كليكي عليه، وإلا كتب ليا القياس.`
      : `Ligne ${row} :\nquelle est la bonne mesure à la place de ${wrong} ?\nSi c'est ${tenth}, appuyez dessus, sinon écrivez-la.`;
  },
  /** The same photo sent again while its plan waits for the answer: before the question, asked again. */
  sameSheet: {
    ar: 'هادي نفس الورقة اللي قريت 👍 بقا ليا غير الجواب ديالك:',
    fr: "C'est la feuille que j'ai déjà lue 👍 Il me manque seulement votre réponse :",
  },
  /** A voice note in answer to it: the size in writing, never guessed from what was said. */
  editVoice: {
    ar: `ما قدرتش ناخد القياس من الأوديو 🙏 كتبو ليا بالأرقام، مثلا: ${isolated('ar', '19,5')}`,
    fr: 'Je ne peux pas prendre la mesure dans un vocal 🙏 Écrivez-la en chiffres, par exemple : 19,5',
  },
  /** The first line of the plan made again. */
  fixed(lang: Lang, read: number, right: number): string {
    const [from, to] = [read, right].map((value) => isolated(lang, sizeText(value)));
    return lang === 'ar' ? `✅ صلحتها: ${to} بلاصة ${from}.` : `✅ Corrigé : ${to} au lieu de ${from}.`;
  },
  /** The first line of the plan sent without an answer. */
  unanswered(lang: Lang, values: readonly number[]): string {
    const list = isolated(lang, values.slice(0, COMMA_LINES_MAX).map(sizeText).join(' · '));
    return lang === 'ar'
      ? `✍️ حسبت المخطط كيفما قريت الورقة: ${list}. إلا كان شي قياس غالط، كتب ليا الصحيح ونعاود ليك المخطط.`
      : `✍️ Plan fait avec ce que j'ai lu : ${list}. Si une mesure est fausse, écrivez-moi la bonne et je refais le plan.`;
  },
  /** An answer that changes nothing, once the plan went out. */
  above: {
    ar: '👍 مزيان. المخطط ديالك راه الفوق 👆',
    fr: '👍 Parfait. Votre plan est juste au-dessus 👆',
  },
} as const;

/** The answers to the question, each naming its read: a late tap finds its sheet, whatever came after. */
export function commaButtons(lang: Lang, readId: string, values: readonly number[]): MenuButton[] {
  const id = (answer: string): MenuButton['id'] => `comma:${readId}:${answer}`;
  if (values.length === 1) {
    const [value] = values;
    return [
      { id: id('ok'), title: sizeText(value) },
      { id: id(`${value}>${value / 10}`), title: sizeText(value / 10) },
      { id: id('edit'), title: lang === 'ar' ? '✏️ قياس آخر' : '✏️ Autre mesure' },
    ];
  }
  return [
    { id: id('ok'), title: lang === 'ar' ? '✅ صحيحين' : '✅ Tout est juste' },
    { id: id('edit'), title: lang === 'ar' ? '✏️ كاينة غالطة' : '✏️ Une est fausse' },
  ];
}

/** A size of the sheet: its line and which side. It stays the same one once corrected, unlike its value. */
export interface SizeSpot {
  line: number;
  field: 'height' | 'width';
}

export const spotText = ({ line, field }: SizeSpot): string => `${line}${field === 'height' ? 'h' : 'w'}`;
const toSpot = (line: string, side: string): SizeSpot => ({ line: Number(line), field: side.toLowerCase() === 'h' ? 'height' : 'width' });

export function parseSpot(text: string | undefined): SizeSpot | null {
  const spot = /^(\d{1,3})([hw])$/.exec(text ?? '');
  return spot ? toSpot(spot[1], spot[2]) : null;
}

/** WhatsApp takes ten rows in a list. */
const COMMA_CHOICES_MAX = 10;

/**
 * « Which one is wrong? »: each doubtful size by its line, as in the question.
 * No two titles alike (WhatsApp refuses them): a doubtful size is on the sheet
 * once (doubts.ts), and a line with its two sizes in doubt names the size first.
 */
export function commaChoices(
  lang: Lang,
  readId: string,
  pieces: readonly { height: number; width: number }[],
  doubts: readonly SizeSpot[],
): MenuButton[] {
  return doubts.slice(0, COMMA_CHOICES_MAX).map((spot) => {
    const piece = pieces[spot.line];
    const row = `${sizeText(piece.height)} × ${sizeText(piece.width)}`;
    const both = doubts.filter((other) => other.line === spot.line).length > 1;
    const size = sizeText(piece[spot.field]);
    const text = both ? `${size} (${row})` : row;
    const title = [isolated(lang, text), text].find((option) => option.length <= MENU_BUTTON_TITLE_MAX) ?? size;
    return { id: `comma:${readId}:line:${spotText(spot)}`, title };
  });
}

/** Under « its right size? »: the size with its comma, in one tap. */
export function editOneButtons(readId: string, spot: SizeSpot, read: number): MenuButton[] {
  return [{ id: `comma:${readId}:line:${spotText(spot)}>${read / 10}`, title: sizeText(read / 10) }];
}

const COMMA_TAP =
  /^comma:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(ok|edit|(\d{3,4})>(\d{2,3}(?:\.\d)?)|line:(\d{1,3})([hw])(?:>(\d{1,3}(?:\.\d{1,2})?))?)$/i;

/** `line`: the wrong size chosen, `to` its right one when it was tapped too. */
export type CommaTap = 'ok' | 'edit' | { from: number; to: number } | (SizeSpot & { to: number | null });

/** The answer a tap gives (it comes back as the button's id), or null for any other text. */
export function parseCommaTap(text: string | null): { readId: string; answer: CommaTap } | null {
  const tap = COMMA_TAP.exec((text ?? '').trim());
  if (!tap) return null;
  const answer = tap[2].toLowerCase();
  if (answer === 'ok' || answer === 'edit') return { readId: tap[1], answer };
  if (tap[5] !== undefined) return { readId: tap[1], answer: { ...toSpot(tap[5], tap[6]), to: tap[7] === undefined ? null : Number(tap[7]) } };
  return { readId: tap[1], answer: { from: Number(tap[3]), to: Number(tap[4]) } };
}

/** Words around the ask that change nothing (« بغيت pdf عافاك », « le pdf svp »). */
const PDF_ASK_FILLERS: ReadonlySet<string> = new Set([
  'بغيت', 'عطيني', 'صيفط', 'صيفطو', 'صيفطها', 'ليا', 'لي', 'عافاك', 'خويا', 'ديال', 'ديالي', 'هاد',
  'bghit', 'sifet', 'lia', '3afak', 'le', 'la', 'un', 'une', 'mon', 'en', 'svp', 'stp', 'je', 'veux', 'voudrais', 'fichier',
]);

/** What is left of the ask once its fillers are gone. */
const PDF_ASKS: ReadonlySet<string> = new Set([
  'pdf', 'plan pdf', 'pdf plan', 'المخطط pdf', 'pdf المخطط', 'مخطط pdf', 'تحميل pdf', 'télécharger pdf', 'telecharger pdf',
  'بي دي اف', 'بي دي إف', 'ورقة المخطط', 'طبع', 'طبع المخطط', 'نطبع', 'نطبع المخطط', 'طباعة', 'الطباعة',
  'imprimer', 'imprimer plan', 'imprimer pdf', 'plan à imprimer', 'plan a imprimer',
]);

/**
 * The plan to print asked in a few words instead of the 📄 tap (الرزاق,
 * 21/12/2026: « Pdf », answered with the login link). Anything more (« pdf
 * غالط ») goes to the assistant, which can say `print`.
 */
export function isPdfRequest(text: string | null): boolean {
  if (!text || pdfTapReadId(text)) return false;
  // Latin (accents too) and Arabic letters, digits: the rest parts words.
  const words = text.toLowerCase().replace(/[^a-zà-öø-ÿ\dء-غف-ي]+/g, ' ').trim().split(' ');
  return PDF_ASKS.has(words.filter((word) => !PDF_ASK_FILLERS.has(word)).join(' '));
}

/**
 * The menu of a number that has an account: the account in place of the demo
 * (three buttons at most; someone with an account knows how it works).
 */
export function accountMenu(buttons: readonly MenuButton[]): MenuButton[] {
  return buttons.map((button) => (button.id === '1' ? { id: LOGIN_BUTTON_ID, title: '🔑 Compte · حسابي' } : button));
}

/**
 * Linking a site account and this number (spec 2026-12-19-whatsapp-connexion
 * §3, src/lib/whatsapp/link-account.ts): « ربط CODE », then ✅ / ❌.
 */
export const LINK_COPY: {
  confirm: (lang: Lang, masked: string) => string;
  confirmMerge: (lang: Lang, masked: string, projects: number) => string;
  yes: Record<Lang, string>;
  no: Record<Lang, string>;
  linked: Record<Lang, string>;
  merged: Record<Lang, string>;
  already: Record<Lang, string>;
  invalid: Record<Lang, string>;
  cancelled: Record<Lang, string>;
  /** The number's ✅ is its half: the signed-in account confirms on the site. */
  onSite: Record<Lang, string>;
  otherAccount: Record<Lang, string>;
  failed: Record<Lang, string>;
} = {
  confirm: (lang, masked) =>
    lang === 'ar' ? `🔗 غادي نربط هاد الرقم مع الحساب ${masked}. واخا؟` : `🔗 Je relie ce numéro au compte ${masked}. D’accord ?`,
  confirmMerge: (lang, masked, projects) =>
    lang === 'ar'
      ? `🔗 هاد الرقم عندو حساب فيه ${projects} مشروع. غادي نجمعهم فالحساب ${masked}. واخا؟`
      : `🔗 Ce numéro a déjà un compte avec ${projects} projet(s). Je les réunis dans le compte ${masked}. D’accord ?`,
  yes: { ar: '✅ واخا', fr: '✅ Oui' },
  no: { ar: '❌ لا', fr: '❌ Non' },
  linked: { ar: '✅ تربط الرقم مع الحساب ديالك.', fr: '✅ Ce numéro est relié à votre compte.' },
  merged: {
    ar: '✅ تجمعو الحسابات. لقيتي المشاريع ديالك فالحساب ديالك.',
    fr: '✅ Comptes réunis : vos projets sont dans votre compte.',
  },
  already: { ar: 'هاد الرقم مربوط ديجا مع هاد الحساب 👍', fr: 'Ce numéro est déjà relié à ce compte 👍' },
  invalid: {
    ar: 'هاد الكود ما بقاش صالح. طلب واحد جديد من الحساب ديالك فالموقع.',
    fr: 'Ce code n’est plus valable. Demandez-en un nouveau depuis votre compte sur le site.',
  },
  cancelled: { ar: 'واخا، ما ربطت والو.', fr: 'D’accord, rien n’a été relié.' },
  onSite: {
    ar: '✅ مزيان. رجع لصفحة الحساب فالموقع وورك على « تأكيد » باش يتربط الرقم.',
    fr: '✅ Merci. Revenez sur la page de votre compte et appuyez sur « Confirmer » pour relier ce numéro.',
  },
  otherAccount: {
    ar: `هاد الرقم مربوط بحساب آخر. كتب للمستشار ديالنا باش نعاونوك:\n👉 ${SUPPORT_URL}`,
    fr: `Ce numéro est relié à un autre compte. Écrivez à notre conseiller pour qu’il vous aide :\n👉 ${SUPPORT_URL}`,
  },
  failed: {
    ar: 'ما قدرتش نربط الرقم فهاد الوقت 🙏 عاود من بعد شوية.',
    fr: 'Je n’ai pas pu relier ce numéro 🙏 Réessayez dans un moment.',
  },
};

/**
 * The greeting opens on the one thing to do right here: send the photo of the
 * cut list (the bot reads it, src/lib/whatsapp/photo.ts), or a voice note when
 * they are heard. In the 80 ad conversations of 14-20/11/2026, 59 % left after
 * a long greeting that only pointed at the site.
 */
const GREETING_INVITE: Record<Lang, { hello: string; photo: string; voice: string }> = {
  ar: {
    hello: 'مرحبا بيك فـ QatliA 👋',
    // Never seconds (28/11/2026: the plans came 24 to 46 s after the photo): under a minute.
    photo: '📸 صيفط ليا هنا تصويرة ورقة القياسات ديالك، ونرجع ليك مخطط التقطيع فأقل من دقيقة.',
    voice: '🎤 ولا صيفط ليا أوديو وسولني اللي بغيتي.',
  },
  fr: {
    hello: 'Bonjour, bienvenue chez QatliA 👋',
    photo: "📸 Envoyez-moi ici la photo de votre fiche de débit : le plan de coupe arrive en moins d'une minute.",
    voice: '🎤 Ou posez votre question par message vocal.',
  },
};

const GREETING_DEMO: Record<Lang, string> = {
  ar: `🎥 شوف كيفاش كيخدم: ${DEMO_VIDEOS.ar}`,
  fr: `🎥 Démo : ${DEMO_VIDEOS.fr}`,
};
const GREETING_DEMO_SHORT: Record<Lang, string> = {
  ar: `🎥 الفيديو: ${DEMO_VIDEOS.ar}`,
  fr: `🎥 Vidéo : ${DEMO_VIDEOS.fr}`,
};

const GREETING_BUTTONS: Record<Lang, string> = {
  ar: 'ولا ختار من التحت 👇',
  fr: 'Ou choisissez ci-dessous 👇',
};
const GREETING_TYPED: Record<Lang, string> = {
  ar: 'ولا جاوب بـ 1 / 2 / 3:\n1️⃣ كيفاش كيخدم\n2️⃣ الأثمنة\n3️⃣ مستشار',
  fr: 'Ou répondez :\n1️⃣ Comment ça marche\n2️⃣ Tarifs\n3️⃣ Parler à un conseiller',
};
const GREETING_TYPED_BOTH = `1️⃣ Comment ça marche · كيفاش كيخدم
2️⃣ Tarifs · الأثمنة
3️⃣ Conseiller · مستشار
Répondez 1, 2 ou 3 · جاوب بـ 1 / 2 / 3`;

/**
 * The first-contact greeting. `bilingual` when the first message says nothing
 * sure about the reader (the French pre-filled text follows the phone, and many
 * darija speakers have a French phone): both languages, the contact's first.
 * `text` goes with the MENU_BUTTONS; `plain` is its typed 1/2/3 version.
 */
export function greeting(input: { lang: Lang; bilingual: boolean; voice: boolean }): { text: string; plain: string } {
  const invite = (lang: Lang): string => {
    const { hello, photo, voice } = GREETING_INVITE[lang];
    return [hello, photo, ...(input.voice ? [voice] : [])].join('\n');
  };
  if (!input.bilingual) {
    const head = `${invite(input.lang)}\n${GREETING_DEMO[input.lang]}`;
    return { text: `${head}\n${GREETING_BUTTONS[input.lang]}`, plain: `${head}\n${GREETING_TYPED[input.lang]}` };
  }
  const other: Lang = input.lang === 'ar' ? 'fr' : 'ar';
  // Both videos, the contact's language first: WhatsApp previews the first link.
  // Short labels: the greeting in two languages must stay short.
  const head = `${invite(input.lang)}\n\n${invite(other)}\n\n${GREETING_DEMO_SHORT[input.lang]}\n${GREETING_DEMO_SHORT[other]}`;
  return {
    text: `${head}\n👇 ${GREETING_BUTTONS.fr.replace(' 👇', '')} · ${GREETING_BUTTONS.ar.replace(' 👇', '')}`,
    plain: `${head}\n${GREETING_TYPED_BOTH}`,
  };
}

const SITE_QUESTION: Record<Lang, { ask: string; voice: string }> = {
  ar: {
    ask: 'مرحبا 👋\nشنو نقدر نعاونك فيه؟ كتب ليا السؤال ديالك هنا',
    voice: '، ولا قولو ليا بأوديو 🎤',
  },
  fr: {
    ask: 'Bonjour 👋\nEn quoi puis-je vous aider ? Écrivez-moi votre question ici',
    voice: ', ou envoyez un vocal 🎤',
  },
};

/**
 * The answer to the site button's message sent alone (Wafae, 25/11/2026:
 * « j'ai une question sur QatliA » got the ad's greeting and the example
 * sheet). Someone on the site, perhaps a customer: ask the question, not the
 * sheet. One language, the one chosen on the site. `text` goes with the
 * MENU_BUTTONS; `plain` is its typed 1/2/3 version.
 */
export function siteQuestion(input: { lang: Lang; voice: boolean }): { text: string; plain: string } {
  const { ask, voice } = SITE_QUESTION[input.lang];
  const head = `${ask}${input.voice ? voice : '.'}`;
  return { text: `${head}\n${GREETING_BUTTONS[input.lang]}`, plain: `${head}\n${GREETING_TYPED[input.lang]}` };
}

const DEFAULT_GREETING = greeting({ lang: 'fr', bilingual: true, voice: true });

/**
 * The Démo answer: the photo sent here, the plan, the short video of the
 * reader's language, and the detailed one once it is published.
 */
export function howItWorksText(lang: Lang, detailedVideo: string = DETAILED_VIDEOS[lang]): string {
  const detailed = detailedVideo
    ? `\n${lang === 'ar' ? `📺 الشرح الكامل: ${detailedVideo}` : `📺 Explication détaillée : ${detailedVideo}`}`
    : '';
  if (lang === 'ar') {
    return `ساهلة 👇
📸 صوّر ورقة القياسات ديالك بالتيليفون وصيفطها ليا هنا.
✅ نرجع ليك مخطط التقطيع: شحال من بانو وكيفاش تقطعهم.
🎥 شوف الفيديو: ${DEMO_VIDEOS.ar}${detailed}`;
  }
  return `C'est simple 👇
📸 Prenez en photo votre fiche de débit avec votre téléphone et envoyez-la-moi ici.
✅ Je vous renvoie le plan de coupe : combien de panneaux, et comment les couper.
🎥 Vidéo d'explication : ${DEMO_VIDEOS.fr}${detailed}`;
}

/**
 * A fixed answer in both languages, the reader's first, for a contact whose
 * language nothing says yet (the ad's French text follows the phone, not the
 * person: alihfhug1468, 28/11/2026, got the prices in darija only).
 */
export function inBothLangs(texts: Record<Lang, string>, first: Lang, separator = '\n\n'): string {
  const other: Lang = first === 'ar' ? 'fr' : 'ar';
  return `${texts[first]}${separator}${texts[other]}`;
}

const MENU_AGAIN_FR = 'Re-bonjour 👋 Envoyez-moi la photo de votre fiche 📸, ou choisissez ci-dessous 👇';
const MENU_AGAIN_AR = 'مرحبا بيك مرة أخرى 👋 صيفط ليا تصويرة الورقة 📸، ولا ختار من التحت 👇';

export const COPY: {
  /** The bilingual first-contact greeting, French first (see greeting() for every variant), sent with the MENU_BUTTONS. */
  greeting: string;
  /** The same greeting as plain text with a typed 1/2/3 menu, used when the button message cannot be sent. */
  greetingPlain: string;
  /** Short menu for a contact already greeted who comes back through the ad, sent with the MENU_BUTTONS. */
  menuAgain: string;
  /** The same as plain text with a typed 1/2/3 menu. */
  menuAgainPlain: string;
  /** menuAgain in darija only, for a contact whose greeting is darija only (router.ts decide, step 5). */
  menuAgainAr: string;
  /** The same as plain text with a typed 1/2/3 menu. */
  menuAgainArPlain: string;
  howItWorks: Record<Lang, string>;
  /** Démo tapped while the contact's photo is being read: its plan is on the way, no photo explanation. */
  planComing: Record<Lang, string>;
  pricing: Record<Lang, string>;
  advisor: Record<Lang, string>;
  /** Redirect mode: the advisor answers on another number, given here once, with no delay promised. */
  advisorRedirect: Record<Lang, string>;
  redirect: Record<Lang, string>;
  imageHint: Record<Lang, string>;
  mediaHandoff: Record<Lang, string>;
  /** Photos sent as an album that never came through: the sheets one by one. */
  albumMissing: Record<Lang, string>;
  /** A message WhatsApp did not deliver (unsupported, not an album), with nothing else around it: send it again. */
  unsupported: Record<Lang, string>;
  /** How to open the free account, when the assistant failed on that question. */
  signup: Record<Lang, string>;
  /** A voice note the bot could not hear (download, format, transcription, daily cap). */
  voiceUnclear: Record<Lang, string>;
  fallback: Record<Lang, string>;
  /** A bare « ok » after the greeting, before any photo: the one reminder (route.ts, ACK_NUDGE_KIND). */
  ackNudge: Record<Lang, string>;
} = {
  greeting: DEFAULT_GREETING.text,

  greetingPlain: DEFAULT_GREETING.plain,

  menuAgain: `${MENU_AGAIN_FR}

${MENU_AGAIN_AR}`,

  menuAgainPlain: `${MENU_AGAIN_FR}
1️⃣ Comment ça marche
2️⃣ Tarifs
3️⃣ Parler à un conseiller

${MENU_AGAIN_AR}
جاوب بـ 1 / 2 / 3`,

  menuAgainAr: MENU_AGAIN_AR,

  menuAgainArPlain: `${MENU_AGAIN_AR}
1️⃣ كيفاش كيخدم
2️⃣ الأثمنة
3️⃣ مستشار
جاوب بـ 1 / 2 / 3`,

  // Written for carpenters not at ease with technology: one thing to do, in
  // everyday words (tests/whatsapp-simple-messages.test.js).
  howItWorks: { fr: howItWorksText('fr'), ar: howItWorksText('ar') },

  // Mohsine, 28/11/2026: Démo tapped during his read got « Prenez en photo
  // votre fiche… », and his plan came 9 s later. No delay promised.
  planComing: {
    fr: `📸 Je lis votre fiche : son plan de coupe arrive ici.`,
    ar: `📸 راني كنقرا الورقة ديالك: المخطط ديالها غادي يوصلك هنا.`,
  },

  // « pour commencer », not « at sign-up »: since 19/12/2026 the first sheet
  // sent here makes the account, and on the site the sign-up gives them too.
  pricing: {
    fr: `💰 Tarifs
🎁 ${SIGNUP_FREE_CREDITS} crédits gratuits pour commencer.
${VISION_CREDIT_COST} crédit = 1 fiche lue + son plan de coupe.

Packs, sans abonnement :
${PACK_LINES_FR}

👉 ${SITE_LINKS.fr}`,
    ar: `💰 الأثمنة
🎁 ${SIGNUP_FREE_CREDITS} رصيد مجانا باش تبدا.
${VISION_CREDIT_COST} رصيد = 1 ديبتاج: ورقة وحدة كتقرا + مخطط التقطيع ديالها.

الباقات، بلا اشتراك:
${PACK_LINES_AR}

👉 ${SITE_LINKS.ar}`,
  },

  // No delay promised: the advisor is not always there.
  advisor: {
    fr: `Avec plaisir ! Un conseiller vous répond dès qu'il est disponible 🙏 Dites-nous ce que vous fabriquez (cuisines, placards…), par écrit ou en vocal.`,
    ar: `مرحبا! مستشار غادي يجاوبك ملي يكون متوفر 🙏 قول لينا شنو كتصاوب (كوزينات، بلاكارات…)، بالكتابة ولا بأوديو.`,
  },

  // « بسم الله », 23/11/2026: « مستشار غادي يتواصل معاك دابا » at 8 am, nobody
  // came. The advisor is on another number: say so, and promise no delay.
  advisorRedirect: {
    fr: `Avec plaisir ! 🙏 Notre conseiller répond sur ce numéro :
👉 ${SUPPORT_URL}
Écrivez-lui là-bas, il vous répond dès qu'il est disponible.`,
    ar: `مرحبا! 🙏 المستشار ديالنا كيجاوب فهاد الرقم:
👉 ${SUPPORT_URL}
كتب ليه تما، وغادي يجاوبك ملي يكون متوفر.`,
  },

  redirect: {
    fr: `Écrivez directement à notre conseiller ici : ${SUPPORT_URL}`,
    ar: `كتب للمستشار ديالنا مباشرة هنا: ${SUPPORT_URL}`,
  },

  imageHint: {
    fr: `Merci pour la photo ! Pour avoir le plan de coupe, ouvrez ce lien et reprenez dedans la photo de votre fiche 👇
👉 ${ATELIER_LINK}`,
    ar: `شكرا على الصورة! باش تاخد مخطط التقطيع، حل هاد الرابط وعاود صوّر فيه الورقة ديالك 👇
👉 ${ATELIER_LINK}`,
  },

  mediaHandoff: {
    fr: `Je ne peux pas ouvrir ce message 🙏 Envoyez-moi plutôt la photo de votre fiche de débit, ou écrivez-moi. Un conseiller peut aussi vous répondre.`,
    ar: `ما قدرتش نحل هاد الرسالة 🙏 صيفط ليا تصويرة ورقة القياسات، ولا كتب ليا. ومستشار يقدر يجاوبك حتى هو.`,
  },

  // « الحمد لله », 01/12/2026: his album of photos never reached the bot.
  albumMissing: {
    fr: `Vos photos ne me sont pas arrivées 🙏 Envoyez chaque feuille à part, l'une après l'autre 📸`,
    ar: `التصاور ما وصلاتنيش 🙏 صيفط كل ورقة بوحدها، وحدة من بعد وحدة 📸`,
  },

  // Youness Bouzbaira, 14/12/2026: « Message type unknown » (a photo to view
  // once, a poll…) and no answer at all. Nothing about the advisor: it is our side.
  unsupported: {
    fr: `Ce message ne m'est pas arrivé 🙏 Renvoyez-le-moi en photo normale, ou écrivez-le-moi ici.`,
    ar: `هاد الرسالة ما وصلاتنيش 🙏 عاود صيفطها ليا كتصويرة عادية، ولا كتبها ليا هنا.`,
  },

  // Imad, 14/12/2026: « كفاش ندير حساب فابور », the assistant failed, and only
  // « the advisor will answer you » came. The atelier asks for the sign-up.
  signup: {
    fr: `Pour créer votre compte gratuit, ouvrez ce lien et inscrivez-vous 👇
👉 ${ATELIER_LINK}`,
    ar: `باش تدير حساب مجاني، حل هاد الرابط وتسجل 👇
👉 ${ATELIER_LINK}`,
  },

  voiceUnclear: {
    fr: `Je n'ai pas bien entendu votre vocal 🙏 Envoyez-moi la photo de votre fiche de débit, ou écrivez votre question : un conseiller peut aussi vous répondre.`,
    ar: `ما سمعتش مزيان الأوديو ديالك 🙏 صيفط ليا تصويرة ورقة القياسات، ولا كتب ليا سؤالك. والمستشار يقدر يجاوبك حتى هو.`,
  },

  fallback: {
    fr: `Merci pour votre message ! Notre conseiller vous répond dès qu'il est disponible.`,
    ar: `شكرا على رسالتك! المستشار ديالنا غادي يجاوبك ملي يكون متوفر.`,
  },

  // Abd Rafik « Ok », 🥰🥰 « Oki », Abou adam « شكرا » (11-12/12/2026): greeted,
  // shown the example, never a photo, and no answer. The measures typed here
  // get the plan too (typed-list.ts). « معاك », never « دابا ».
  ackNudge: {
    fr: `📸 Quand vous avez votre fiche, prenez-la en photo et envoyez-la-moi ici. Pas de fiche sous la main ? Écrivez-moi les mesures ici, par exemple : 60x40x2`,
    ar: `📸 ملي تكون عندك الورقة، صوّرها وصيفطها ليا هنا. ما عندكش الورقة معاك؟ كتب ليا القياسات هنا، بحال: 60x40x2`,
  },
};

/**
 * The bilingual greeting (both hellos in one message, see greeting()): the
 * fixed answers that follow it come in both languages too, until the contact's
 * own words say theirs.
 */
export function isBilingualGreeting(text: string): boolean {
  return text.includes(GREETING_INVITE.fr.hello) && text.includes(GREETING_INVITE.ar.hello);
}

/**
 * The last line of the prices, for a number that can still have its free read
 * (24/11/2026: three prospects read the prices and wrote nothing more). The
 * webhook adds it: a number already read would have its photo refused.
 */
export const PRICING_TRY: Record<Lang, string> = {
  fr: `📸 Envie d'essayer gratuitement ? Envoyez-moi ici la photo de votre fiche de débit, je vous montre le plan.`,
  ar: `📸 بغيتي تجرب فابور؟ صيفط ليا هنا تصويرة ورقة القياسات ديالك، ونوريك المخطط.`,
};

/**
 * Texts of the WhatsApp accounts (spec 2026-12-19-whatsapp-comptes): the
 * balance under each plan, the free credits of a new account, and the empty
 * balance. Only the balance, never what an action costs. `noCredits` sends to
 * the advisor until the payment in the bot (PR 2) replaces it.
 */
export const ACCOUNT_COPY: {
  balance: (lang: Lang, credits: number) => string;
  created: Record<Lang, string>;
  noCredits: Record<Lang, string>;
} = {
  balance: (lang, credits) =>
    lang === 'ar' ? `💳 بقا ليك ⁦${credits}⁩ رصيد.` : `💳 Il vous reste ${credits} crédit${credits === 1 ? '' : 's'}.`,
  created: {
    ar: `🎁 درنا ليك حساب فيه ${SIGNUP_FREE_CREDITS} رصيد مجانا.`,
    fr: `🎁 Votre compte QatliA est créé, avec ${SIGNUP_FREE_CREDITS} crédits offerts.`,
  },
  noCredits: {
    ar: `سالا الرصيد ديالك 🙏 باش تزيد الرصيد، كتب للمستشار ديالنا:\n👉 ${SUPPORT_URL}`,
    fr: `Votre solde est épuisé 🙏 Pour recharger vos crédits, écrivez à notre conseiller :\n👉 ${SUPPORT_URL}`,
  },
};

/**
 * Texts of the photo reading (plan 2026-11-19): the bot reads a photographed
 * cut list once per number. The result itself is built in photo-summary.ts.
 */
/** After a drawing or a photo of furniture: what to type, with one carcass as the example. */
const PIECES_HOW_TO: Record<Lang, string> = {
  fr: `Pour chaque caisson, n'oubliez pas :
• les 2 côtés
• le dessus et le dessous
• les étagères et les portes s'il y en a
Tapez-les ici, toutes dans un seul message : longueur x largeur x nombre
Exemple pour un caisson :
72x56x2 (les côtés)
56x56x2 (le dessus et le dessous)
56x54x1 (une étagère)`,
  ar: `لكل صندوق، ما تنساش:
• الجناب (جوج)
• الفوق والتحت
• الرفوف والأبواب إلا كانو
كتبهم ليا هنا كاملين فـ ميساج واحد: الطول x العرض x العدد
مثلا لصندوق واحد:
72x56x2 (الجناب)
56x56x2 (الفوق والتحت)
56x54x1 (رف)`,
};

export const PHOTO_COPY: {
  /** Sent as soon as the read starts, with no time (most take under a minute, a read again more). */
  reading: Record<Lang, string>;
  /** After "je lis", the read failed: always sent, so the prospect is never left with "je lis" alone. */
  unreadable: Record<Lang, string>;
  /**
   * The photo was a drawing of the furniture or the furniture itself, not a
   * list (23/11/2026: a kitchen sketch, a fitted kitchen, a cupboard, all told
   * to take the photo again). The pieces typed in one message get the plan.
   * Another image ("other") is told it is not a list.
   */
  notAList: Record<NotAListKind, Record<Lang, string>>;
  /** Another image instead of a list: the caption of the example sheet sent in answer. */
  otherExample: Record<Lang, string>;
  /**
   * The photo read shut for the day (too many failed reads): the measurements
   * typed here still get the plan. Never the site, never « take it again ».
   */
  typeMeasurements: Record<Lang, string>;
  /** The read stopped on our side (out of time, download, provider) and starts again: never "send it again". */
  retrying: Record<Lang, string>;
  /** The read and its read again failed: the pieces typed here get the plan; never « send the photo again ». */
  ourFault: Record<Lang, string>;
  /** « ✏️ بدّل » under the piece list proposed from a drawing (drawing-answer.ts). */
  drawingEdit: Record<Lang, string>;
  /** After the plan, when other photos came during its read (one read per number). */
  others: Record<Lang, string>;
  /**
   * A number whose photo was already read: its link while valid, and the
   * atelier for the next ones. `typed`: it was measurements typed here, never a sheet.
   */
  already: (lang: Lang, link: string | null, typed?: boolean) => string;
  /** Another photo from a number told `already` in the last day: one short line, never the same long text again. */
  alreadyAgain: Record<Lang, string>;
  /** A list read but over the bot's limit (MAX_BOT_PIECES): it was read, so never the unreadable text. */
  tooBig: (lang: Lang, pieceCount: number) => string;
  /** The bot's own example sheet sent back (src/lib/whatsapp/example-sheet.ts): the free read stays theirs. */
  example: Record<Lang, string>;
  /** The example sent back by a number that has its plan already: never « send your own sheet » again. */
  exampleAfterPlan: (lang: Lang, link: string | null) => string;
  /**
   * The first line of the plan made again with a list sent soon after it
   * (src/lib/whatsapp/follow-up.ts): the new list took the plan's place, or
   * its pieces were added to it.
   */
  followUp: Record<'replaced' | 'added', Record<Lang, string>>;
  /**
   * A photo sent soon after the plan could not be read: the plan's link, as it
   * is now (another list may have changed the plan meanwhile: never « your
   * plan stays the same »). Then the one thing to do, while the plan still
   * takes a list: `again`, the photo is at fault, take it again; `type`, the
   * failure is ours, the pieces typed here (never « send it again », N,
   * 28/11/2026); `none`, nothing more can be merged.
   */
  followUpFailed: (lang: Lang, link: string, next: 'again' | 'type' | 'none') => string;
  /** The first line of the plan of one more sheet, made for someone in a hurry (src/lib/whatsapp/urgent.ts). */
  urgent: Record<Lang, string>;
} = {
  // عصام أمير, 17/12/2026: his client with him, his second sheet sent to the atelier.
  urgent: {
    fr: `🤝 Une fiche de plus, faite ici pour vous aider. Les prochaines se font dans l'atelier.`,
    ar: `🤝 ورقة زايدة حسبتها ليك هنا باش نعاونك. الأوراق الجايين كيتحسبو فالموقع.`,
  },
  // ,🤷 and Brahim, 15-16/12/2026: the sheet corrected, or its rest, sent minutes
  // after the plan. « القياسات », for a photo as for measures typed.
  followUp: {
    replaced: {
      fr: `🔄 Plan refait avec vos nouvelles mesures.`,
      ar: `🔄 المخطط تعاود بالقياسات الجداد.`,
    },
    added: {
      fr: `➕ Nouvelles mesures ajoutées à votre plan.`,
      ar: `➕ القياسات الجداد تزادو على المخطط ديالك.`,
    },
  },
  followUpFailed: (lang, link, next) => {
    if (lang === 'ar') {
      const head = `ما قدرتش نقرا هاد التصويرة 😕 المخطط ديالك هنا 👉 ${link}`;
      if (next === 'again') return `${head}\nعاود صوّرها من قريب، مسطحة وكاملة، وعاود صيفطها ليا هنا.`;
      if (next === 'type') return `${head}\nكتب ليا البياسات هنا: الطول x العرض x العدد.\nمثلا: 60x40x2`;
      return head;
    }
    const head = `Je n'ai pas réussi à lire cette photo 😕 Votre plan est ici 👉 ${link}`;
    if (next === 'again') return `${head}\nReprenez-la de près, bien à plat, avec toute la feuille, et renvoyez-la-moi ici.`;
    if (next === 'type') return `${head}\nÉcrivez-moi les pièces ici : longueur x largeur x nombre.\nExemple : 60x40x2`;
    return head;
  },
  // Lakbir, 09/12/2026: his plan at 21:56, the example sent back at 22:46, told
  // to photograph his own sheet, already read.
  exampleAfterPlan: (lang, link) => {
    if (lang === 'ar') return link ? `هادي غير مثال ديالنا 🙂 المخطط ديالك وصلك من قبل 👉 ${link}` : `هادي غير مثال ديالنا 🙂 المخطط ديالك وصلك من قبل.`;
    return link ? `Ça, c'est notre exemple 🙂 Votre plan vous a déjà été envoyé 👉 ${link}` : `Ça, c'est notre exemple 🙂 Votre plan vous a déjà été envoyé plus haut.`;
  },
  example: {
    fr: `Ça, c'est notre exemple 🙂 Prenez en photo votre fiche à vous avec votre téléphone, et envoyez-la-moi ici.`,
    ar: `هادي غير مثال ديالنا 🙂 صوّر الورقة ديالك نتا بالتيليفون، وصيفطها ليا هنا.`,
  },
  // No time: a read started again takes over a minute (relecture du 08/12/2026: 1 min 30 to 1 min 42).
  reading: {
    fr: '📸 Je lis votre fiche…',
    ar: '📸 كنقرا الورقة ديالك…',
  },
  unreadable: {
    fr: `Je n'ai pas réussi à lire cette fiche 😕 Reprenez la photo de près, bien à plat, avec toute la feuille, et renvoyez-la-moi ici.`,
    ar: `ما قدرتش نقرا هاد الورقة 😕 عاود صوّرها من قريب، مسطحة وكاملة، وعاود صيفطها ليا هنا.`,
  },
  // The owner, 05/12/2026: counting the pieces of a design is the carpenter's
  // job. The bot reminds him the pieces of a carcass, and never computes them.
  notAList: {
    // 11/12/2026: gentler (« عندك نتا » alone read as « not my problem »), and
    // the whole list of one carcass as the example, not a single line.
    drawing: {
      fr: `J'ai bien vu le dessin du meuble 👍 Pour faire le plan de coupe, il me faut la liste des pièces. C'est vous qui savez comment vous montez le meuble, alors c'est vous qui la faites.
${PIECES_HOW_TO.fr}`,
      ar: `شفت الرسم ديال الماوبل 👍 باش نوجد ليك مخطط التقطيع، خاصني لائحة القطع. نتا اللي عارف كيفاش كتركب الماوبل، داكشي علاش حساب القطع عندك نتا.
${PIECES_HOW_TO.ar}`,
    },
    furniture: {
      fr: `J'ai bien vu la photo du meuble 👍 Pour faire le plan de coupe, il me faut la liste des pièces. C'est vous qui savez comment vous montez le meuble, alors c'est vous qui la faites.
${PIECES_HOW_TO.fr}`,
      ar: `شفت التصويرة ديال الماوبل 👍 باش نوجد ليك مخطط التقطيع، خاصني لائحة القطع. نتا اللي عارف كيفاش كتركب الماوبل، داكشي علاش حساب القطع عندك نتا.
${PIECES_HOW_TO.ar}`,
    },
    // daoulasimo4, 06/12/2026: a medical analysis was told « take it again,
    // closer ». Sent only when the example sheet (otherExample) cannot go out.
    other: {
      fr: `Cette image n'est pas une liste de pièces 🙂 Envoyez-moi la photo de la feuille où vous avez noté les mesures : longueur × largeur × nombre.`,
      ar: `هادي ماشي لائحة البياسات 🙂 صيفط ليا تصويرة الورقة اللي كاتب فيها القياسات: الطول × العرض × العدد.`,
    },
  },
  // mohammed, 20/12/2026: told « open this link and take the photo again there ».
  typeMeasurements: {
    fr: `📝 Pour avoir votre plan de coupe, écrivez-moi les mesures ici en un seul message : longueur x largeur x nombre (par ex. 180x60x2).`,
    ar: `📝 باش نخرج ليك مخطط التقطيع، كتب ليا القياسات هنا فميساج واحد: الطولxالعرضxالعدد (مثلا 180x60x2).`,
  },
  otherExample: {
    fr: `Cette image n'est pas une liste de pièces 🙂 Envoyez-moi la photo de la feuille où vous avez noté les mesures (longueur × largeur × nombre), comme celle-ci.`,
    ar: `هادي ماشي لائحة البياسات 🙂 صيفط ليا تصويرة الورقة اللي كاتب فيها القياسات (الطول × العرض × العدد)، بحال هادي.`,
  },
  // N, 28/11/2026: « صيفط ليا نفس التصويرة مرة أخرى » after a read out of
  // time. A sheet already sent is never asked for again: it is read again on
  // our side (photo-retry.ts), and the pieces typed get the plan when that fails too.
  // عمر, 08/12/2026: told his photo had no problem, then « ما قدرتش نقرا »: the
  // read again can still fail, so nothing about the photo, and an answer, not a plan.
  retrying: {
    fr: `La lecture prend plus de temps que prévu 🙏 Inutile de la renvoyer : je la relis, et la réponse arrive ici.`,
    ar: `القراية طوّلات شوية 🙏 ما تعاودش تصيفطها: غادي نعاود نقراها، والجواب يوصلك هنا.`,
  },
  // حمدالله and D-EBRAHIM, 28/11/2026: « our team sends you the plan », and
  // nobody did. The pieces typed in one message get the plan (typed-list.ts).
  drawingEdit: {
    fr: `Tapez ici la liste corrigée, dans un seul message : longueur x largeur x nombre`,
    ar: `كتب ليا القطع مصححين هنا فـ ميساج واحد: الطول x العرض x العدد`,
  },
  ourFault: {
    fr: `Je n'ai pas réussi à lire votre fiche 🙏 Écrivez-moi les pièces ici : longueur x largeur x nombre.
Exemple : 60x40x2`,
    ar: `ما قدرتش نقرا الورقة ديالك 🙏 كتب ليا البياسات هنا: الطول x العرض x العدد.
مثلا: 60x40x2`,
  },
  others: {
    fr: `📄 Vous avez envoyé plusieurs photos : ce plan est celui d'une seule photo. Les autres se lisent dans l'atelier, après votre inscription gratuite :\n👉 ${ATELIER_LINK}`,
    ar: `📄 صيفطتي كتر من تصويرة: هاد المخطط ديال تصويرة وحدة. الأخرين صوّرهم فالموقع، من بعد ما تدير حساب مجاني:\n👉 ${ATELIER_LINK}`,
  },
  // رشيد, 03/12/2026: the same sheet sent again 12 days later, its link
  // expired, got « the other sheets »: without the link, it may be the same one.
  // مراد لحموشي, 05/12/2026: his drawings, sent after his free read, got
  // « الأوراق الأخرى صوّرهم فالورشة », as if the workshop read drawings: it
  // takes lists of pieces, photographed or typed.
  // 08/12/2026: measurements typed here, then a photo got « الورقة الأولى
  // ديالك تقرات », though no sheet had been sent.
  // compteabdessadek and Islam, 18/12/2026: a second list, told « صوّرها ولا
  // كتبها فالورشة ». « ما فهمتش شنو هي ورشة »: the site is « الموقع », the
  // same photo works there as here, and the first tries are free (owner, 19/12).
  already: (lang, link, typed = false) => {
    if (typed) {
      if (lang === 'ar') {
        return link
          ? `القياسات ديالك تحسبو 👉 ${link}\n${SITE_NEXT.ar}\n👉 ${ATELIER_LINK}`
          : `القياسات ديالك تحسبو من قبل 👍 باش تشوف المخطط ديالها من جديد، ولا ${SITE_NEXT.ar}\n👉 ${ATELIER_LINK}`;
      }
      return link
        ? `Vos mesures sont déjà calculées 👉 ${link}\nVos autres listes de pièces, ${SITE_NEXT.fr}\n👉 ${ATELIER_LINK}`
        : `Vos mesures ont déjà été calculées 👍 Pour revoir leur plan, ou pour vos autres listes de pièces, ${SITE_VIA_FR}\n👉 ${ATELIER_LINK}`;
    }
    // Morad Drissi, Salam, mohamex, الحمدلله (14/12/2026): new sheets, told
    // « الورقة ديالك تقرات من قبل » as if the same one came back. Only the
    // first sheet was read: the text says that, link or not.
    if (lang === 'ar') {
      if (!link) {
        return `الورقة الأولى ديالك تقرات من قبل 👍 باش تشوف المخطط ديالها من جديد، ولا ${SITE_NEXT.ar}\n👉 ${ATELIER_LINK}`;
      }
      return `الورقة الأولى ديالك تقرات 👉 ${link}\n${SITE_NEXT.ar}\n👉 ${ATELIER_LINK}`;
    }
    if (!link) {
      return `Votre première fiche a déjà été lue 👍 Pour revoir son plan, ou pour vos autres listes de pièces, ${SITE_VIA_FR}\n👉 ${ATELIER_LINK}`;
    }
    return `Votre première fiche est déjà lue 👉 ${link}\nVos autres listes de pièces, ${SITE_NEXT.fr}\n👉 ${ATELIER_LINK}`;
  },
  // ✌️✌️✌️✌️, 13-14/12/2026: the same long text three times; mohamex twice in 33 minutes.
  alreadyAgain: {
    fr: `📄 Cette fiche, prenez-la en photo sur le site, comme ici. Créez votre compte, avec ${SIGNUP_FREE_CREDITS} essais gratuits :\n👉 ${ATELIER_LINK}`,
    ar: `📄 هاد الورقة صوّرها فالموقع بحال هنا. دير حساب، وعندك ${SIGNUP_FREE_CREDITS} رصيد مجانا:\n👉 ${ATELIER_LINK}`,
  },
  tooBig: (lang, pieceCount) =>
    lang === 'ar'
      ? `✅ قريت الورقة ديالك: ${pieceCount} قطعة. هادي بزاف على الواتساب: صوّرها فالموقع ويتوجد المخطط ديالها كامل:\n👉 ${ATELIER_LINK}`
      : `✅ J'ai lu votre fiche : ${pieceCount} pièces. C'est trop pour WhatsApp : prenez-la en photo dans l'atelier, le plan s'y fait en entier :\n👉 ${ATELIER_LINK}`,
};

/**
 * A photo of a real cut list, sent right after the greeting: many prospects do
 * not know what "ورقة القياسات" is, and some send a drawing of the furniture
 * instead (owner, 20/11/2026). Served from public/ (the middleware skips .jpg);
 * it carries the sRGB color profile YCloud requires. Since 12/12/2026 a
 * simpler, clearer sheet (7 lines, whole cm, owner), under a new name so that
 * no cache serves the old picture (example-sheet.ts knows both).
 */
export const EXAMPLE_FICHE_URL = 'https://qatlia.ma/whatsapp/exemple-fiche-simple.jpg';

const EXAMPLE_CAPTION: Record<Lang, string> = {
  ar: '📸 بحال هادي: لائحة البياسات (الطول × العرض × العدد). صوّرها بالتيليفون وصيفطها ليا هنا.',
  fr: '📸 Comme celle-ci : la liste des pièces (longueur × largeur × nombre). Prenez-la en photo avec votre téléphone et envoyez-la-moi ici.',
};

/**
 * A panel size typed while the photo is read: its plan is made on it
 * (src/lib/whatsapp/photo.ts). عمر, 08/12/2026: his went unanswered.
 */
export function panelNoted(lang: Lang, panel: { height: number; width: number }): string {
  const [h, w] = [Math.round(panel.height), Math.round(panel.width)];
  return lang === 'ar'
    ? `✅ مفهوم، اللوحة ديالك ${h}×${w}. المخطط غادي يتحسب عليها.`
    : `✅ Noté : votre panneau fait ${h} × ${w} cm. Le plan sera fait sur ce panneau.`;
}

/** The example's caption, in the greeting's languages: the contact's first when both. */
export function exampleCaption(lang: Lang, bilingual: boolean): string {
  if (!bilingual) return EXAMPLE_CAPTION[lang];
  const other: Lang = lang === 'ar' ? 'fr' : 'ar';
  return `${EXAMPLE_CAPTION[lang]}\n${EXAMPLE_CAPTION[other]}`;
}
