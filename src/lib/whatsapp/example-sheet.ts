/**
 * The example cut list the bot sends after its greeting
 * (public/whatsapp/exemple-fiche.jpg, EXAMPLE_FICHE_URL), sent back by
 * prospects as if it were theirs (azdine and نورالدين, 28/11/2026: read as
 * their sheet, 67 pieces, and their one free read used). Known two ways:
 *
 * - its sha256 as Meta gives it for the photo sent back (WhatsApp re-encodes
 *   the picture it delivers, so this is not the hash of the file on the site);
 * - its lines, once read, for a photo of the example (other bytes).
 */

/** Meta's sha256 (base64) of the example as WhatsApp delivers it, seen on 28/11/2026. */
export const EXAMPLE_SHEET_SHA256: readonly string[] = ['XOyYWdtlY+9gOZKbxLmgjQr61mREwWhDQqwCWtHo13Q='];

/**
 * The example's 23 lines (height × width × quantity, cm), 67 pieces: the same
 * sheet as the video fixture video/capture/fixtures/fiche-debiteur.json.
 */
export const EXAMPLE_SHEET_LINES: ReadonlyArray<readonly [number, number, number]> = [
  [158.8, 55.8, 2], [251, 55.8, 2], [251, 45, 2], [50.6, 45, 10], [50.4, 44.9, 2], [35, 44.9, 4],
  [50.4, 10, 4], [40, 12, 8], [40.6, 12, 4], [46.4, 14.3, 4], [247.3, 52.2, 2], [104.8, 55.8, 2],
  [44.4, 53.8, 2], [44.4, 52, 1], [52.1, 43.8, 2], [69.8, 32.8, 2], [15, 30.8, 2], [69.8, 14.4, 1],
  [30, 10, 2], [60.4, 10, 1], [139.8, 32.8, 2], [35, 32.8, 2], [31.4, 31, 4],
];

/** Sizes within this many cm count as the same (a 0.4 cm misread of a handwritten figure). */
const SIZE_TOLERANCE_CM = 0.6;
/** Share of the read lines that must be example lines. */
const MIN_SHARE = 0.7;
/** Fewer lines than this read: too little to tell. */
const MIN_LINES = 6;

export function isExampleSheetMedia(sha256: string | undefined | null): boolean {
  return typeof sha256 === 'string' && EXAMPLE_SHEET_SHA256.includes(sha256.trim());
}

const close = (a: number, b: number) => Math.abs(a - b) <= SIZE_TOLERANCE_CM;

/** One read line is an example line: same two sizes, either way round. */
function onExample(height: number, width: number): boolean {
  return EXAMPLE_SHEET_LINES.some(
    ([h, w]) => (close(height, h) && close(width, w)) || (close(height, w) && close(width, h)),
  );
}

/** The pieces read are the example's: most read lines are example lines. */
export function looksLikeExampleSheet(pieces: ReadonlyArray<{ height: number; width: number }>): boolean {
  if (pieces.length < MIN_LINES) return false;
  const matched = pieces.filter((p) => onExample(p.height, p.width)).length;
  return matched / pieces.length >= MIN_SHARE;
}
