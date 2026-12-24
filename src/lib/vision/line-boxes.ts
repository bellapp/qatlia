/**
 * Where each line of the cut list is on its photo, so the atelier can show the
 * artisan his own writing next to the measures read (owner, 24/12/2026: « 19:5 »
 * read 195 in every read, and the model is sure of it: asked for its doubts, it
 * flagged none of 8 wrong measures on 19 sheets read three times).
 *
 * Pure module, shared by the server's read and the atelier.
 */

export type PhotoTurn = 0 | 90 | 180 | 270;

/** A line's frame on the photo, from 0 to 1000 on each side, and the clockwise turn that puts its writing upright. */
export interface PhotoBox {
  top: number;
  left: number;
  bottom: number;
  right: number;
  turn: PhotoTurn;
}

type Frame = Omit<PhotoBox, 'turn'>;

const FULL = 1000;

function frame(top: unknown, left: unknown, bottom: unknown, right: unknown): Frame | null {
  const sides = [top, left, bottom, right];
  if (!sides.every((side): side is number => typeof side === 'number' && Number.isFinite(side) && side >= 0 && side <= FULL)) return null;
  const [t, l, b, r] = sides as number[];
  return b > t && r > l ? { top: t, left: l, bottom: b, right: r } : null;
}

/** Gemini's own shape: [ymin, xmin, ymax, xmax], from 0 to 1000. */
function readFrame(raw: unknown): Frame | null {
  return Array.isArray(raw) && raw.length === 4 ? frame(raw[0], raw[1], raw[2], raw[3]) : null;
}

/**
 * Steps forward minus steps back, from one line to the next. A step smaller
 * than a line's thickness is two columns side by side on a skewed page: not counted.
 */
function progress(lines: { from: number; to: number }[]): number {
  let balance = 0;
  for (let i = 1; i < lines.length; i++) {
    const step = lines[i].from - lines[i - 1].from;
    if (Math.abs(step) >= (lines[i].to - lines[i].from) / 2) balance += Math.sign(step);
  }
  return balance;
}

/**
 * The turn of the whole photo. Lines taller than wide are written along the
 * photo's height; the order they come in then tells which way: on a page turned
 * clockwise the next line is to the left, on the other to the right. An upside
 * down page needs two steps back: a second column alone is one.
 */
function photoTurn(frames: Frame[]): PhotoTurn {
  const tall = frames.filter((f) => f.bottom - f.top > f.right - f.left).length;
  if (tall * 2 > frames.length) return progress(frames.map((f) => ({ from: f.left, to: f.right }))) < 0 ? 270 : 90;
  return progress(frames.map((f) => ({ from: f.top, to: f.bottom }))) <= -2 ? 180 : 0;
}

/** The frames of one read, in the order of its lines; null for a line without a usable one. */
export function photoBoxes(raw: readonly unknown[]): (PhotoBox | null)[] {
  const frames = raw.map(readFrame);
  const turn = photoTurn(frames.filter((f): f is Frame => f !== null));
  return frames.map((f) => (f ? { ...f, turn } : null));
}

/** A frame that came through the network or a saved project, or undefined. */
export function toPhotoBox(value: unknown): PhotoBox | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { top, left, bottom, right, turn } = value as Record<string, unknown>;
  const f = frame(top, left, bottom, right);
  return f && (turn === 0 || turn === 90 || turn === 180 || turn === 270) ? { ...f, turn } : undefined;
}

/** Room left around the frame, as a share of the line's thickness: the model cuts close to the underlines. */
const MARGIN = 0.25;

/** The pixels to cut out of a photo of this size. */
export function stripArea(box: PhotoBox, photo: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const x0 = (box.left / FULL) * photo.width;
  const x1 = (box.right / FULL) * photo.width;
  const y0 = (box.top / FULL) * photo.height;
  const y1 = (box.bottom / FULL) * photo.height;
  const margin = Math.min(x1 - x0, y1 - y0) * MARGIN;
  const x = Math.max(0, Math.floor(x0 - margin));
  const y = Math.max(0, Math.floor(y0 - margin));
  return {
    x,
    y,
    width: Math.max(1, Math.min(photo.width, Math.ceil(x1 + margin)) - x),
    height: Math.max(1, Math.min(photo.height, Math.ceil(y1 + margin)) - y),
  };
}
