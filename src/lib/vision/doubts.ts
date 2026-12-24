/**
 * The values of a read cut list worth a look on the paper (owner, 24/12/2026:
 * colour in yellow what the model is not sure of).
 *
 * The model cannot say it itself: asked for its doubts, it flagged none of its
 * 8 wrong sizes. A second, small model reads the same photo, and a value the
 * two read differently is doubtful. Measured on 19 customers' sheets
 * (scripts/compare-vision-models.js): 82 % of the wrong sizes and 60 % of the
 * wrong edges are seen, for about one good size in yellow per sheet.
 *
 * Pure module: no React, no network.
 */

export const DOUBT_FIELDS = ['height', 'width', 'quantity', 'edges'] as const;
export type DoubtField = (typeof DOUBT_FIELDS)[number];

interface ReadLine {
  height: number;
  width: number;
  quantity: number;
  edges?: { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean };
}

/** What is compared: the sizes to the millimetre, as the atelier shows them, and the edges along each side. */
function values(line: ReadLine): number[] {
  const edges = line.edges ?? {};
  return [
    Math.round(line.height * 10),
    Math.round(line.width * 10),
    line.quantity,
    Number(!!edges.left) + Number(!!edges.right),
    Number(!!edges.top) + Number(!!edges.bottom),
  ];
}

const FIELD_OF_VALUE: readonly DoubtField[] = ['height', 'width', 'quantity', 'edges', 'edges'];

/** Two lines further apart than this are not the same line of the sheet. */
const MAX_DIFFERENT_VALUES = 3;

/**
 * For each line of `read`, the fields `check` reads differently. The two lists
 * may be in another order (a sheet in two columns is read across or down), so
 * the closest lines are paired first, then the nearest in the list. A line the
 * check does not have gives no doubt: a small model that skips a line says
 * nothing about it.
 */
export function doubtfulFields(read: readonly ReadLine[], check: readonly ReadLine[]): DoubtField[][] {
  const ours = read.map(values);
  const theirs = check.map(values);
  const pairs = ours
    .flatMap((a, i) => theirs.map((b, j) => ({ i, j, different: a.filter((value, k) => value !== b[k]).length })))
    .filter((pair) => pair.different <= MAX_DIFFERENT_VALUES)
    .sort((a, b) => a.different - b.different || Math.abs(a.i - a.j) - Math.abs(b.i - b.j));
  const checkOf = new Map<number, number>();
  const used = new Set<number>();
  for (const { i, j } of pairs) {
    if (checkOf.has(i) || used.has(j)) continue;
    checkOf.set(i, j);
    used.add(j);
  }
  return ours.map((line, i) => {
    const j = checkOf.get(i);
    if (j === undefined) return [];
    const differs = new Set(FIELD_OF_VALUE.filter((_, k) => line[k] !== theirs[j][k]));
    return DOUBT_FIELDS.filter((field) => differs.has(field));
  });
}

/** The doubts of a piece from the network or a saved project, or undefined when it has none. */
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
