import type { HistoryItem } from './assistant';

/**
 * A bare « Ok », « 👍 » or « merci » gets no answer (hassanbaaniz8,
 * 07/12/2026: « 👍 » after his plan got a reply with 2 links), unless it
 * answers a question just asked to the person (« بغيتي تهضر مع مستشار؟ » →
 * « واخا »): then it is a yes, and the assistant answers it.
 */

/** Words that only say ok, thanks or well done, in French, English, darija in either script. */
const ACK_WORDS: ReadonlySet<string> = new Set([
  'ok',
  'okay',
  'oki',
  'okey',
  'okk',
  'dac',
  'dacc',
  'daccord',
  'accord',
  'merci',
  'mercii',
  'beaucoup',
  'bcp',
  'thanks',
  'thank',
  'you',
  'top',
  'parfait',
  'super',
  'bien',
  'tres',
  'cool',
  'nice',
  'wakha',
  'waxa',
  'safi',
  'mzyan',
  'mzian',
  'mezyan',
  'chokran',
  'choukran',
  'shukran',
  'tbarkallah',
  'شكرا',
  'بزاف',
  'واخا',
  'صافي',
  'مزيان',
  'تبارك',
  'الله',
  'بارك',
  'فيك',
  'يجازيك',
  'بخير',
  'يعطيك',
  'الصحة',
]);

// Latin and Arabic letters and digits; Arabic punctuation (« ، », « ؟ ») is not one.
// Explicit ranges: the build targets ES5, without the regex u flag.
const LETTERS = 'A-Za-z0-9\\u00C0-\\u024F\\u0621-\\u064A\\u0660-\\u0669\\u0671-\\u06D3';
const WORD_CHAR = new RegExp(`[${LETTERS}]`);
const NOT_WORD_CHARS = new RegExp(`[^${LETTERS}]+`);
/** A question mark followed only by spaces, punctuation or emojis. */
const ENDS_ON_QUESTION = new RegExp(`[?؟][^${LETTERS}]*$`);
/** Latin accents and Arabic vowel marks, once the text is decomposed. */
const MARKS = /[̀-ًͯ-ٰٟ]/g;

/** « Ok », « 👍 », « شكرا بزاف 🙏 »: nothing to answer by itself. A question mark is never one. */
export function isBareAcknowledgement(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '' || /[?؟]/.test(trimmed)) return false;
  // Emojis only (« 👍 », « 🤲 »).
  if (!WORD_CHAR.test(trimmed)) return true;
  const words = trimmed
    .toLowerCase()
    // Accents and Arabic vowel marks off: « très » is « tres », « شكرًا » is « شكرا ».
    .normalize('NFD')
    .replace(MARKS, '')
    .replace(/['’]/g, '')
    .split(NOT_WORD_CHARS)
    .filter(Boolean);
  return words.length > 0 && words.every((word) => ACK_WORDS.has(word));
}

/** Words that only greet, in French, English, darija in either script (« Slm », « السلام عليكم »). */
const GREETING_WORDS: ReadonlySet<string> = new Set([
  'slm',
  'salam',
  'slam',
  'salamo',
  'salamou',
  'salamu',
  'alikom',
  'alaykom',
  'alaykoum',
  'alikoum',
  'aleykoum',
  'alaikum',
  'alaykum',
  'salut',
  'slt',
  'bonjour',
  'bjr',
  'bonsoir',
  'hello',
  'hi',
  'coucou',
  'cc',
  'سلام',
  'السلام',
  'سلامو',
  'السلامو',
  'عليكم',
  'ورحمة',
  'الله',
  'وبركاته',
  'مرحبا',
  'اهلا',
  'أهلا',
  'صباح',
  'مساء',
  'الخير',
  'النور',
]);

/**
 * « Slm », « السلام عليكم 🙏 »: a greeting and nothing else. A question mark
 * is never one; neither is a word that is not a greeting (« سلام شكرالك »).
 */
export function isBareGreeting(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '' || /[?؟]/.test(trimmed) || !WORD_CHAR.test(trimmed)) return false;
  const words = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(MARKS, '')
    .replace(/['’]/g, '')
    .split(NOT_WORD_CHARS)
    .filter(Boolean);
  return words.length > 0 && words.every((word) => GREETING_WORDS.has(word));
}

/** The last message sent to the person (by the bot or the owner) ends on a question. */
function lastMessageAsked(history: HistoryItem[]): boolean {
  for (let i = history.length - 1; i >= 0; i--) {
    const item = history[i];
    if (item.direction === 'user') continue;
    return ENDS_ON_QUESTION.test(item.body.trim());
  }
  return false;
}

/** A bare acknowledgement that answers no question: it gets no answer. */
export function acknowledgesOnly(history: HistoryItem[], message: string): boolean {
  return isBareAcknowledgement(message) && !lastMessageAsked(history);
}
