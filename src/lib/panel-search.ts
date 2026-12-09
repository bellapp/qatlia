// Search in the artisan's saved panels: every word typed must appear in the
// panel's text (name, colour, grain, price), in any order. Accents, Arabic
// short vowels and the forms of alif, yaa and taa marbuta are ignored, and so
// is the case, so « gris perle », « Perle gris » and « GRIS » all find
// « Gris perle 18 mm ».

const MARKS = /[̀-ًͯ-ٰٟـ]/g;

export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(MARKS, '')
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when every word of the query is in the text; an empty query matches everything. */
export function matchesSearch(text: string, query: string): boolean {
  const words = normalizeForSearch(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeForSearch(text);
  return words.every((word) => haystack.includes(word));
}

/** The items whose text matches the query, in their order. */
export function filterBySearch<T>(items: readonly T[], query: string, textOf: (item: T) => string): T[] {
  return items.filter((item) => matchesSearch(textOf(item), query));
}
