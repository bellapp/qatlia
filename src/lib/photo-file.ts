/**
 * A photo picked on the phone, made ready to be read. Many phones keep their
 * photos in HEIC (« haute efficacité »): Safari opens it, Chrome and the
 * Android app do not, and the reading takes only JPG, PNG and WebP
 * (/api/vision). Such a photo is turned into a JPG on the phone, before it is
 * sent anywhere.
 *
 * Pure module: the browser's part comes in as `PhotoTools`.
 */

export type PhotoFormat = 'jpeg' | 'png' | 'webp' | 'heic' | 'pdf' | 'other';

export interface PhotoTools {
  read: (file: Blob) => Promise<string>;
  /** The photo as a smaller JPG, or null when the browser cannot open it. */
  shrink: (dataUrl: string) => Promise<string | null>;
  heicToJpeg: (file: Blob) => Promise<Blob>;
}

const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];
/** Enough base64 for the bytes a format is told by. */
const HEAD_CHARS = 24;
/** What is sent of a file nobody can read: its type and its first bytes, not its megabytes. */
const REFUSED_CHARS = 64;

const contentOf = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

/** Told by the first bytes: a phone may name a HEIC « image/jpeg », or give no type at all. */
export function photoFormat(dataUrl: string): PhotoFormat {
  let head = '';
  try {
    head = atob(contentOf(dataUrl).slice(0, HEAD_CHARS));
  } catch {
    return 'other';
  }
  if (head.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (head.startsWith('\x89PNG')) return 'png';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'webp';
  if (head.startsWith('%PDF')) return 'pdf';
  if (head.slice(4, 8) === 'ftyp' && HEIC_BRANDS.includes(head.slice(8, 12))) return 'heic';
  return 'other';
}

const MIME: Record<Exclude<PhotoFormat, 'other'>, string> = {
  jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf',
};

/** A canvas short of memory gives « data:, »: that is no photo. */
const isPhoto = (dataUrl: string | null): dataUrl is string => !!dataUrl && /^data:image\/[a-z]+;base64,./.test(dataUrl);

/**
 * The photo as sent to be read. A file that cannot be made readable is sent as
 * its first bytes under its real type: the server refuses it, the artisan is
 * told so, and the logs say what it was.
 */
export async function photoForScan(file: Blob, { read, shrink, heicToJpeg }: PhotoTools): Promise<string> {
  const original = await read(file);
  const smaller = await shrink(original);
  if (isPhoto(smaller)) return smaller;

  const format = photoFormat(original);
  if (format === 'heic') {
    try {
      const jpeg = await read(await heicToJpeg(file));
      const converted = (await shrink(jpeg)) ?? jpeg;
      if (isPhoto(converted)) return converted;
    } catch (error) {
      console.error('HEIC photo not converted:', error);
    }
  }

  const declared = /^data:([^;,]+)/.exec(original)?.[1] ?? 'application/octet-stream';
  const content = contentOf(original);
  const typed = (text: string) => `data:${format === 'other' ? declared : MIME[format]};base64,${text}`;
  // A JPG, PNG or WebP goes whole, as before: the reading may open what this browser could not.
  return format === 'jpeg' || format === 'png' || format === 'webp' ? typed(content) : typed(content.slice(0, REFUSED_CHARS));
}
