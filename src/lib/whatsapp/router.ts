/**
 * Decision router for inbound WhatsApp messages.
 *
 * Pure: given the event, the contact state, the clock and the handoff mode, it
 * says what to do (stay silent, send a fixed reply, or ask the assistant). All
 * side effects (sending, persisting, calling the model) belong to the caller.
 */

import type { HandoffMode } from '@/lib/whatsapp/config';
import { COPY, MENU_BUTTONS, PRICING_TRY, exampleCaption, greeting, inBothLangs, siteQuestion, type Lang, type MenuButton } from '@/lib/whatsapp/copy';
import type { InboundEvent } from '@/lib/whatsapp/payload';
import { readPanelSize } from '@/lib/whatsapp/panel-size';
import { isSiteMessage, isSiteReferral, typedBeyondSiteMessage } from '@/lib/whatsapp/site-contact';

export const HANDOFF_HOURS = 24;
export const MAX_ASSISTANT_REPLIES_PER_DAY = 20;

export interface ContactState {
  waId: string;
  lang: Lang;
  greetedAt: Date | null;
  handoffUntil: Date | null;
}

/** Reply buttons sent under the text, and the plain text to send instead if the button message fails. */
export interface Menu {
  buttons: readonly MenuButton[];
  fallbackText: string;
}

export type Decision =
  | { action: 'silent' }
  /** `greeting`: the first-contact greeting, which only one delivery of a burst may send (claimGreeting). */
  /** `exampleCaption`: once the text is out, the example cut list (EXAMPLE_FICHE_URL) goes with this caption. */
  /** `thenAssistant`: once the greeting is out, the assistant answers the message (a first contact asking something). */
  /** `advisorLink`: the text carries the advisor's number (redirect mode); the route logs it as such. */
  /**
   * `withoutLink`: the same answer without the advisor's number, sent instead
   * when it went to this contact lately (ahmadbao299, 11/12/2026: twice in 3
   * minutes). Absent on the advisor button: an explicit ask always gets it.
   */
  /** `freeTry`: the route ends the text with this line when the number can still have its free read. */
  | {
      action: 'send';
      text: string;
      markGreeted: boolean;
      handoff: boolean;
      menu?: Menu;
      greeting?: true;
      exampleCaption?: string;
      thenAssistant?: true;
      advisorLink?: true;
      withoutLink?: string;
      freeTry?: string;
    }
  | { action: 'assistant' }
  /** A photo: the webhook tries to read it as a cut list (src/lib/whatsapp/photo.ts). */
  | { action: 'photo' }
  /** A voice note: the webhook transcribes it and answers it like a text (src/lib/whatsapp/voice.ts). */
  | { action: 'voice' }
  /** An album: the webhook waits for its photos, and asks for them one by one when none came. */
  | { action: 'album' }
  /** A message WhatsApp did not deliver (not an album): the webhook asks for it again when nothing came with it. */
  | { action: 'unsupported' };

const ARABIC_LETTER = /[؀-ۿ]/;
const LATIN_LETTERS = /[A-Za-zÀ-ÖØ-öø-ÿ]/g;
const MIN_LATIN_LETTERS = 3;

// Darija written in Latin letters (22/11/2026: « Slm », « Chhal fi chhar »
// got the French greeting). Words French never uses, or a digit standing for
// an Arabic letter inside a word (3afak, ch7al, l9yassat).
const DARIJA_WORD =
  /\b(slm|salam|salamo|salm|salem|chhal|ch7al|wach|wash|bghit|bghina|kifach|kifash|khoya|khouya|bzaf|bzzaf|daba|hadi|hada|hadchi|mzyan|mezyan|chno|achno|wakha|safi|labas|dyal|dial|diali|dyali|ghir|taman|tamane|fabour)\b/i;
// Never an « x » around the digit (180x5x2), never a unit after it (3mm, 7cm).
const DIGIT_LETTER = /[a-wyz][3579][a-wyz]|\b3(?!mm|cm)[a-wyz]{2,}/i;

export function isLatinDarija(text: string): boolean {
  return DARIJA_WORD.test(text) || DIGIT_LETTER.test(text);
}

// A size: 2 to 4 digits, with a decimal part (58,5) or not.
const SIZE = String.raw`\d{2,4}(?:[.,]\d+)?`;
// Two sizes side by side: 180x60, 90*45, 220 / 67, 195×45, « 195 على 45 », « 45 في 195 ».
const SIZE_PAIR = new RegExp(`${SIZE}\\s*(?:x|×|\\*|/|على|في)\\s*${SIZE}`, 'i');
const SIZE_WORDS = /طول|طوال|عرض|longueur|largeur|hauteur|length|width|\btol\b|\b3ard\b/i;
/**
 * Two sizes parted by a dash or a tatweel (Nabil, 09/12/2026: « 136 ـ134 »).
 * Never a size starting with 0, nor one of a chain (0661-65-83-38, 09-12-2026):
 * dates and phone numbers.
 */
const DASH_SIZE = String.raw`(?!0)\d{2,4}(?:[.,]\d+)?`;
const DASH = String.raw`\s*[-ـ–]\s*`;
const DASH_PAIR = String.raw`(?<!\d${DASH})(?<![\d.,])${DASH_SIZE}${DASH}${DASH_SIZE}(?![\d.,])(?!${DASH}\d)`;

/**
 * Measurements typed instead of a photo (22/11/2026: « 180x160/140x120/260x60 »,
 * « ذيال تحت 45 في عرض طوال 195 »): two sizes side by side, or two sizes
 * with a length or width word. The model then reads them like a sheet.
 */
export function looksLikeMeasurements(text: string): boolean {
  if (SIZE_PAIR.test(text) || new RegExp(DASH_PAIR).test(text)) return true;
  const sizes = text.match(new RegExp(SIZE, 'g')) ?? [];
  return sizes.length >= 2 && SIZE_WORDS.test(text);
}

/** « 136 ـ134 » as « 136x134 », for the model that reads typed measurements; the rest as it is. */
export function joinDashPairs(text: string): string {
  return text.replace(new RegExp(DASH_PAIR, 'g'), (pair) => pair.replace(new RegExp(DASH), 'x'));
}

/**
 * A whole panel's size typed alone (ismailamhih96, 05/12/2026: « 120x244 »,
 * his panel, then his pieces in the next message; the Saudi prospect's « اللوح
 * 280 في 183 », 11/12/2026): one pair, a panel word at most in front, whatever
 * parts the two sizes. Anything else (a count, a second pair, a smaller pair)
 * is not a panel. The rule is panel-size.ts's.
 */
export function panelSizeAlone(text: string): { height: number; width: number } | null {
  return readPanelSize(text, 'alone');
}

/** Arabic if any Arabic letter or darija in Latin letters, French if at least 3 Latin letters, otherwise null. */
function spokenLang(text: string | null): Lang | null {
  if (!text) return null;
  if (ARABIC_LETTER.test(text)) return 'ar';
  if (isLatinDarija(text)) return 'ar';
  // The « x » of a size (180x60, 90 X 45 x 2) is not a letter of any language.
  const words = text.replace(/(\d)\s*[x×]\s*(?=\d)/gi, '$1 ');
  if ((words.match(LATIN_LETTERS) ?? []).length >= MIN_LATIN_LETTERS) return 'fr';
  return null;
}

/**
 * A French word: what turns a darija speaker's Latin text into French. Without
 * one, a Latin text keeps them in darija (« بسم الله », 11/12/2026: « kamla »,
 * after « hada 3bar dyal lkozina », got the next answer in French).
 */
// English too: the site's English messages are answered like French ones.
const FRENCH_WORD =
  /\b(je|j|tu|il|vous|nous|le|la|les|des|du|de|un|une|et|est|en|pour|avec|sur|dans|pas|oui|non|bonjour|bonsoir|salut|merci|combien|prix|tarifs?|panneaux?|chants?|plans?|devis|svp|stp|ça|ca|c|fin|mois|large|long|cm|mm|hello|hi|i|need|help|have|question|about|with|my|the|please|thanks|price|how)\b/i;

/** Arabic if any Arabic letter or darija in Latin letters, French if at least 3 Latin letters, otherwise unchanged. */
export function detectLang(text: string | null, previous: Lang): Lang {
  const lang = spokenLang(text);
  if (lang === 'fr' && previous === 'ar' && !FRENCH_WORD.test(text ?? '')) return 'ar';
  return lang ?? previous;
}

/** The body the history gives a photo without a caption (src/lib/whatsapp/store.ts). */
const PHOTO_PLACEHOLDER = '📷 photo';

/**
 * Whether something the contact wrote or said tells their language: Arabic
 * letters (the Arabic ad text comes from an Arabic phone), or words typed
 * beyond the ad's French, English or Spanish text. A tap, a size, a photo
 * say nothing. `messages`: the conversation, oldest first (recentHistory).
 */
export function languageKnown(messages: ReadonlyArray<{ direction: string; body: string }>): boolean {
  return messages.some(
    (message) =>
      message.direction === 'user' &&
      message.body !== PHOTO_PLACEHOLDER &&
      (ARABIC_LETTER.test(message.body) || spokenLang(typedBeyondPrefill(message.body)) !== null),
  );
}

const SALUTATION_WORDS: ReadonlySet<string> = new Set([
  'slm', 'salam', 'salm', 'salem', 'salamo', 'salut', 'bonjour', 'bonsoir', 'hello', 'hi', 'hey', 'hola', 'hallo',
  'cv', 'ça', 'ca', 'va', 'labas', 'marhba', 'merhba', 'mrhba', 'ahlan', 'alikom', 'alaykom', 'ok', 'merci',
  'سلام', 'السلام', 'عليكم', 'ورحمة', 'الله', 'وبركاته', 'مرحبا', 'مرحبًا', 'اهلا', 'أهلا', 'صباح', 'مساء',
  'الخير', 'النور', 'شكرا',
  // « I would like some information »: what the ad's text asks, and the greeting answers.
  'بغيت', 'المعلومات', 'معلومات', 'عافاك', 'bghit', 'info', 'infos', 'information', 'informations', 'svp', 'stp',
]);

/** Nothing but a hello (or a plain ask for information): the greeting answers it fully. */
export function isSalutationOnly(text: string): boolean {
  // Punctuation (Latin and Arabic), emoji (surrogate pairs, symbols, variation selectors) out.
  const words = text
    .toLowerCase()
    .replace(/[!?.,،؟؛;:'"()*~…_-]|[\uD800-\uDFFF]|[☀-➿️‍]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return words.length > 0 && words.every((word) => SALUTATION_WORDS.has(word));
}

/**
 * The texts WhatsApp pre-fills when someone taps a Click-to-WhatsApp ad. They
 * follow the language of the phone, not the person's: a darija speaker with a
 * French phone sends the French one.
 */
const AD_PREFILLS: readonly RegExp[] = [
  /^\s*Bonjour\s*!\s*Puis-je en savoir\s+plus/i,
  /^\s*Hello!?\s*Can I get more info/i,
  /^\s*مرحب[اًا]*!?\s*هل يمكنني الحصول على مزيد من المعلومات/,
  /^\s*Hallo!?\s*Kann ich hierzu mehr Informationen/i,
  /^\s*¡?Hola!?\s*(Quiero|Me gustaría conseguir) más información/i,
];

/** The same texts whole, so what a person typed after them can be told apart. */
const AD_PREFILLS_WHOLE: readonly RegExp[] = [
  /^\s*Bonjour\s*!\s*Puis-je en savoir\s+plus à ce sujet\s*\?/i,
  /^\s*Hello!?\s*Can I get more info on this\s*\??/i,
  /^\s*مرحب[اًا]*!?\s*هل يمكنني الحصول على مزيد من المعلومات حول هذا\s*[؟?]?/,
  /^\s*Hallo!?\s*Kann ich hierzu mehr Informationen erhalten\s*\??/i,
  /^\s*¡?Hola!?\s*(Quiero más información|Me gustaría conseguir más información sobre esto)\s*\.?/i,
];

/**
 * What the person typed beyond WhatsApp's pre-filled ad text: the whole text
 * when it is not one, '' when it is only one (or a cut-off one).
 */
export function typedBeyondPrefill(text: string): string {
  // The site button's message (src/lib/whatsapp/site-contact.ts) counts like the ad's.
  if (isSiteMessage(text)) return typedBeyondSiteMessage(text);
  for (const whole of AD_PREFILLS_WHOLE) {
    const match = whole.exec(text);
    if (match) return text.slice(match[0].length).trim();
  }
  return AD_PREFILLS.some((prefill) => prefill.test(text)) ? '' : text.trim();
}

/**
 * Something to answer in a text: not only the pre-filled ad text, not only a
 * hello. The ad's referral says nothing here: it rides on the first message
 * whatever the person typed (« …à ce sujet ?بشحال هاد الخير », 22/11/2026).
 */
export function asksSomething(text: string): boolean {
  const typed = typedBeyondPrefill(text);
  // No letter nor digit (« 👍 », « ?? »): nothing to answer.
  if (!/[A-Za-zÀ-ÿ0-9؀-ۿ]/.test(typed)) return false;
  return !isSalutationOnly(typed);
}

/**
 * A question about the price (BADR LEKHAL, 28/11/2026: « Salam prix », the
 * assistant failed and only the advisor's fallback came). A bare « شحال » is
 * left out: « شحال من بانو » asks how many panels, not the price.
 */
export function isPricingQuestion(text: string): boolean {
  const t = text.toLowerCase();
  if (/(^|[^a-zà-ÿ])(prix|tarifs?|price|prices|co[uû]te?s?|taman|tamane|b ?chh?al)([^a-zà-ÿ]|$)/.test(t)) return true;
  return /(ثمن|تمن|بشحال|أثمنة|اثمنة|الأسعار|الاسعار|السعر|بكم)/.test(text);
}

/**
 * A question about opening the free account (Imad, 14/12/2026: « كفاش ندير
 * حساب فابور », the assistant failed and only the advisor's fallback came).
 * « حساب » alone is also the count of the pieces (« حساب البياسات »): only
 * « make / open an account » and the sign-up words count.
 */
export function isSignupQuestion(text: string): boolean {
  const t = text.toLowerCase();
  if (/(inscri|cr[ée]er (un |mon |votre )?compte|ouvrir (un |mon )?compte|(ndir|dir|n?ft[ae]h) (chi |un )?(compte|7sab|hsab)|sign ?up|register|n?t?saj+[ae]l)/.test(t)) return true;
  return /((ندير|دير|نفتح|فتح|نصاوب|نعمل|نحل)\s+(شي\s+)?حساب|حساب\s+(مجاني|فابور|جديد)|نسجل|نتسجل|تسجيل)/.test(text);
}

/** The message came from tapping the ad: it carries the ad referral, or is one of WhatsApp's pre-filled texts. */
export function isAdPrefill(event: Pick<InboundEvent, 'kind' | 'text' | 'referral'>): boolean {
  if (event.referral !== null) return true;
  if (event.kind !== 'text' || !event.text) return false;
  const text = event.text;
  return AD_PREFILLS.some((prefill) => prefill.test(text));
}

/**
 * A Moroccan contact: a Moroccan number (212…), or, for a user who hid their
 * number behind a WhatsApp username, a business-scoped id that Meta prefixes
 * with the user's ISO country code (« MA.1163… »; @hassan_dahou, @rabie181,
 * @kadimi_ismail, 11-12/12/2026, got the welcome in both languages).
 */
export function isMoroccanId(waId: string): boolean {
  return waId.startsWith('212') || waId.startsWith('MA.');
}

/** The ad's pre-filled text and nothing more (not the site button's message). */
function adTextOnly(text: string): boolean {
  return !isSiteMessage(text) && AD_PREFILLS.some((prefill) => prefill.test(text)) && typedBeyondPrefill(text) === '';
}

/**
 * A Moroccan contact (isMoroccanId) whose message is the ad's pre-filled text
 * and nothing more, answered in darija: the French text follows the phone, not
 * the reader. A foreign one, or words typed after the text, say nothing sure.
 */
function moroccanAdTextOnly(event: Pick<InboundEvent, 'kind' | 'text' | 'referral' | 'waId'>, lang: Lang): boolean {
  if (lang !== 'ar' || !isMoroccanId(event.waId) || event.text === null) return false;
  if (isSiteReferral(event.referral) || isSiteMessage(event.text)) return false;
  return isAdPrefill(event) && typedBeyondPrefill(event.text) === '';
}

/**
 * Whether Démo and Tarifs go in both languages (decide's `bilingualMenu`):
 * nothing the contact wrote tells their language (languageKnown), and they
 * are not a Moroccan contact who only sent the ad's text, whose greeting was
 * in darija only (12/12/2026: then Démo and Tarifs came in French and darija).
 * `history`: the conversation, oldest first (recentHistory).
 */
export function bilingualMenuFor(
  history: ReadonlyArray<{ direction: string; body: string }>,
  waId: string,
  lang: Lang,
): boolean {
  if (languageKnown(history)) return false;
  const darijaGreeting =
    lang === 'ar' && isMoroccanId(waId) && history.some((message) => message.direction === 'user' && adTextOnly(message.body));
  return !darijaGreeting;
}

/** The ad speaks darija, so a first contact through it is answered in darija until they write in French. */
export const AD_DEFAULT_LANG: Lang = 'ar';

/**
 * The language to answer in. A French or English pre-filled ad message says
 * nothing about the person (see AD_PREFILLS): it sets the ad's language on a
 * first contact and leaves a known contact's language alone. The Arabic one
 * comes from an Arabic phone, so it reads Arabic: darija. Anything typed is detected.
 */
export function resolveLang(
  event: Pick<InboundEvent, 'kind' | 'text' | 'referral'>,
  contact: Pick<ContactState, 'lang' | 'greetedAt'>,
): Lang {
  // The site button pre-fills in the language the person chose on the site: it says who they are.
  if (isSiteReferral(event.referral)) return detectLang(event.text, contact.lang);
  if (isAdPrefill(event)) {
    if (event.text && ARABIC_LETTER.test(event.text)) return 'ar';
    return contact.greetedAt === null ? AD_DEFAULT_LANG : contact.lang;
  }
  return detectLang(event.text, contact.lang);
}

/**
 * An ad message from a contact greeted less than this long ago is the tail of
 * the first burst (WhatsApp delivers the pre-filled text and a typed "salam"
 * together), not a new visit: it gets no answer of its own.
 */
export const REGREET_QUIET_MINUTES = 10;
/** The site button's message: quiet only within the burst its greeting came in. */
export const SITE_BURST_MINUTES = 2;

// A single digit 1-3 (Latin or Arabic-Indic), optionally in a keycap emoji or
// followed by "." or ")". Nothing else counts as a menu choice.
const MENU_CHOICE = /^\s*([1-3١-٣])️?⃣?\s*[.)]?\s*$/;

export function menuChoice(text: string | null): 1 | 2 | 3 | null {
  if (!text) return null;
  const match = MENU_CHOICE.exec(text);
  if (!match) return null;
  const code = match[1].charCodeAt(0);
  const digit = code >= 0x0661 ? code - 0x0660 : code - 0x30;
  return digit as 1 | 2 | 3;
}

const SILENT_KINDS: ReadonlySet<string> = new Set(['sticker', 'reaction', 'other']);
const HANDOFF_MEDIA_KINDS: ReadonlySet<string> = new Set(['audio', 'video', 'document', 'location', 'contacts']);

export function decide(input: {
  event: InboundEvent;
  contact: ContactState;
  now: Date;
  assistantRepliesLast24h: number;
  handoffMode: HandoffMode;
  /** Voice notes are transcribed (WHATSAPP_VOICE_ENABLED and an OpenRouter key); off, they get mediaHandoff. */
  voiceEnabled?: boolean;
  /**
   * Nothing tells the contact's language (bilingualMenuFor): Démo and Tarifs
   * come in both languages, like the greeting, the contact's first.
   */
  bilingualMenu?: boolean;
}): Decision {
  const { event, contact, now, assistantRepliesLast24h, handoffMode } = input;
  const lang = contact.lang;
  const redirect = handoffMode === 'redirect';

  // A human conversation hand-off is a coexistence concept; redirect mode never sets handoff
  // and gives the advisor's number instead (its own text, or the text followed by the link).
  // `withoutLink`: what goes instead once the number was given lately; undefined only for the button.
  const toAdvisor = (
    text: string,
    markGreeted: boolean,
    redirectText: string,
    withoutLink: string | undefined,
  ): Decision =>
    redirect
      ? {
          action: 'send',
          text: redirectText,
          markGreeted,
          handoff: false,
          advisorLink: true,
          ...(withoutLink !== undefined ? { withoutLink } : {}),
        }
      : { action: 'send', text, markGreeted, handoff: true };
  // The daily cap: the advisor's number, or once given, the fallback the assistant's failure gets (route.ts).
  const capReached = (): Decision => toAdvisor(COPY.advisor[lang], false, COPY.advisorRedirect[lang], COPY.fallback[lang]);
  const reply = (text: string, markGreeted: boolean): Decision => ({
    action: 'send',
    text,
    markGreeted,
    handoff: false,
  });

  // 1. A human took over this conversation.
  if (contact.handoffUntil !== null && contact.handoffUntil.getTime() > now.getTime()) {
    return { action: 'silent' };
  }

  // 1b. Photos sent as an album: they may follow one by one, or never come.
  if (event.kind === 'album') return { action: 'album' };
  // 1c. A message WhatsApp did not deliver: answered unless others came with it (route.ts).
  if (event.kind === 'unsupported') return { action: 'unsupported' };

  // 2. Nothing to answer.
  if (SILENT_KINDS.has(event.kind)) return { action: 'silent' };

  // 3. Menu choices, even for a contact not greeted yet.
  const choice = menuChoice(event.text);
  const both = input.bilingualMenu === true;
  if (choice === 1) return reply(both ? inBothLangs(COPY.howItWorks, lang) : COPY.howItWorks[lang], true);
  if (choice === 2) {
    return {
      action: 'send',
      text: both ? inBothLangs(COPY.pricing, lang) : COPY.pricing[lang],
      markGreeted: true,
      handoff: false,
      freeTry: both ? inBothLangs(PRICING_TRY, lang, '\n') : PRICING_TRY[lang],
    };
  }
  if (choice === 3) return toAdvisor(COPY.advisor[lang], true, COPY.advisorRedirect[lang], undefined);

  // 3b. A photo is read as a cut list, even as the very first message: these
  // are the prospects the reading is for, and a menu would only bury it.
  if (event.kind === 'image') return { action: 'photo' };

  // The site button's message alone: ask the question, never the sheet (src/lib/whatsapp/copy.ts siteQuestion).
  const asksNothing = event.kind === 'text' && event.text !== null && !asksSomething(event.text);
  const site = asksNothing && isSiteMessage(event.text) ? siteQuestion({ lang, voice: input.voiceEnabled === true }) : null;

  // Arabic letters say the reader reads Arabic, and so does a Moroccan contact
  // that only sent the ad's text (11/12/2026: two thirds of them never answered
  // the long welcome in both languages): the greeting (4b) and the menu again
  // (5) in darija only. Anything else gets both languages.
  const darija =
    event.text !== null && (ARABIC_LETTER.test(event.text) || isLatinDarija(event.text) || moroccanAdTextOnly(event, lang));

  // 4. First contact through the site button.
  if (contact.greetedAt === null && site) {
    return {
      action: 'send',
      text: site.text,
      markGreeted: true,
      handoff: false,
      greeting: true,
      menu: { buttons: MENU_BUTTONS, fallbackText: site.plain },
    };
  }

  // 4b. First contact: the menu comes as buttons, so one tap is enough to answer.
  if (contact.greetedAt === null) {
    const bilingual = !darija;
    const { text, plain } = greeting({ lang, bilingual, voice: input.voiceEnabled === true });
    // A real question (not the ad's text, not a hello) is answered after the greeting.
    const asks = event.kind === 'text' && event.text !== null && asksSomething(event.text);
    return {
      action: 'send',
      text,
      markGreeted: true,
      handoff: false,
      greeting: true,
      menu: { buttons: MENU_BUTTONS, fallbackText: plain },
      // Then the answer; otherwise a photo of a real cut list, so "ورقة القياسات" is not a guess.
      ...(asks ? { thenAssistant: true as const } : { exampleCaption: exampleCaption(lang, bilingual) }),
    };
  }

  // 5. Back through the ad: the menu again rather than a presentation written by the assistant,
  // unless a question was typed with it (then the assistant answers it, step 9).
  // The site button gets its own question instead of the menu. Only a text:
  // a voice note or another media carries the referral too, and is answered
  // for what it is (Hmdolilh, 08/12/2026: his panel size said 2 minutes after
  // his plan was taken for the ad's first burst, and left silent).
  if (event.kind === 'text' && isAdPrefill(event) && !(event.text !== null && asksSomething(event.text))) {
    // The site button, tapped minutes later, is a new question asked from the
    // site, not the ad's burst (Nabil Nejar, 11/12/2026): only its own burst is quiet.
    const quietMinutes = site ? SITE_BURST_MINUTES : REGREET_QUIET_MINUTES;
    const quietUntil = contact.greetedAt.getTime() + quietMinutes * 60 * 1000;
    if (now.getTime() < quietUntil) return { action: 'silent' };
    // A darija reader (see `darija`) gets « Re-bonjour » in darija only, like the greeting.
    const again = darija
      ? { text: COPY.menuAgainAr, plain: COPY.menuAgainArPlain }
      : { text: COPY.menuAgain, plain: COPY.menuAgainPlain };
    return {
      action: 'send',
      text: site ? site.text : again.text,
      markGreeted: false,
      handoff: false,
      menu: { buttons: MENU_BUTTONS, fallbackText: site ? site.plain : again.plain },
    };
  }

  // 6. A voice note is a question said rather than typed: the same cap as a text.
  if (event.kind === 'audio' && input.voiceEnabled === true) {
    if (assistantRepliesLast24h >= MAX_ASSISTANT_REPLIES_PER_DAY) return capReached();
    return { action: 'voice' };
  }

  // 7. Media the bot cannot read.
  if (HANDOFF_MEDIA_KINDS.has(event.kind)) {
    const text = COPY.mediaHandoff[lang];
    return toAdvisor(text, false, `${text}\n\n${COPY.redirect[lang]}`, text);
  }

  if (event.kind === 'text') {
    // 8. Daily assistant cap.
    if (assistantRepliesLast24h >= MAX_ASSISTANT_REPLIES_PER_DAY) return capReached();
    // 9. Free text goes to the assistant.
    return { action: 'assistant' };
  }

  // Unreachable with the current InboundKind union; stay quiet rather than guess.
  return { action: 'silent' };
}
