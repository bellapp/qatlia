/**
 * The example cut list the bot sends after its greeting
 * (public/whatsapp/exemple-fiche-simple.jpg since 12/12/2026, before it
 * public/whatsapp/exemple-fiche.jpg; EXAMPLE_FICHE_URL), sent back by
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

/**
 * The example sent since 12/12/2026 (public/whatsapp/exemple-fiche-simple.jpg):
 * 10 lines in whole cm, 27 pieces, the chants drawn as strokes under the sizes
 * (one or two), and a handle column (اليد) ticked on the J-handle fronts:
 * 198×48, 70×40 and 40×15. Those three have a single stroke under their
 * width: the handle takes one width side (never banded, handle-panel.ts), the
 * other gets the حافة. A small legend in words only (no digit, so that it is
 * never read as a piece): « ــ : حافة », « ═ : جوج حافات », « ✓ : فيها اليد ». Meta's sha256 of it is not known until it is sent back once:
 * add it to EXAMPLE_SHEET_SHA256 then. The old example above stays known, it
 * is still in older chats.
 */
export const EXAMPLE_SIMPLE_LINES: ReadonlyArray<readonly [number, number, number]> = [
  [200, 60, 2], [96, 60, 2], [96, 58, 3], [198, 48, 2], [96, 10, 2],
  [72, 56, 4], [80, 56, 2], [70, 40, 2], [60, 40, 4], [40, 15, 4],
];

const EXAMPLE_SHEETS = [EXAMPLE_SHEET_LINES, EXAMPLE_SIMPLE_LINES];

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

/** One read line is a line of this example: same two sizes, either way round. */
function onExample(lines: typeof EXAMPLE_SHEET_LINES, height: number, width: number): boolean {
  return lines.some(([h, w]) => (close(height, h) && close(width, w)) || (close(height, w) && close(width, h)));
}

/** The pieces read are one example's: most read lines are lines of that one sheet. */
export function looksLikeExampleSheet(pieces: ReadonlyArray<{ height: number; width: number }>): boolean {
  if (pieces.length < MIN_LINES) return false;
  return EXAMPLE_SHEETS.some((lines) => {
    const matched = pieces.filter((p) => onExample(lines, p.height, p.width)).length;
    return matched / pieces.length >= MIN_SHARE;
  });
}
