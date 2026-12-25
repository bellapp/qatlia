/**
 * The sizes of a read cut list worth a look on the paper, in yellow in the
 * atelier (owner, 24/12/2026).
 *
 * Only a lost comma: « 19:5 » is read 195 or 198 by every affordable model.
 * What was measured and left out: the model asked for its own doubts (none of
 * its 8 wrong sizes), a second small model (33 yellow values on one sheet), and
 * token confidences (Google refuses them for Gemini 3.8 Flash).
 *
 * On 44 customers' photos the rule was not written from: 42 values in yellow,
 * 6 of them wrong, out of about 25 wrong sizes. No yellow does not mean right.
 *
 * Pure module: no React, no network.
 */

export const DOUBT_FIELDS = ['height', 'width'] as const;
export type DoubtField = (typeof DOUBT_FIELDS)[number];

/**
 * For each line, the sizes that may have lost their comma: on a sheet that has
 * commas, a whole size from 100 up that does not end in 0 and is read only once.
 */
export function lostCommaFields(read: readonly { height: number; width: number }[]): DoubtField[][] {
  const sizes = read.flatMap((line) => [line.height, line.width]);
  const hasCommas = sizes.some((size) => !Number.isInteger(size));
  const suspect = (size: number) =>
    hasCommas && Number.isInteger(size) && size >= 100 && size % 10 !== 0 && sizes.filter((other) => other === size).length === 1;
  return read.map((line) => DOUBT_FIELDS.filter((field) => suspect(line[field])));
}

/** The doubts of a piece from the network or a kept draft, or undefined when it has none. */
export function toDoubts(value: unknown): DoubtField[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const doubts = DOUBT_FIELDS.filter((field) => value.includes(field));
  return doubts.length > 0 ? doubts : undefined;
}

/** The piece once these fields are checked; the same object when they were not in doubt. */
export function withoutDoubts<T extends { doubts?: DoubtField[] }>(piece: T, fields: readonly DoubtField[] = DOUBT_FIELDS): T {
  if (!piece.doubts?.some((field) => fields.includes(field))) return piece;
  const { doubts, ...rest } = piece;
  const left = doubts.filter((field) => !fields.includes(field));
  return (left.length > 0 ? { ...rest, doubts: left } : rest) as T;
}
