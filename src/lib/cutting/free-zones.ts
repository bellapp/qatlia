import { isCuttable, type PanelRect } from './saw-cuts';

/**
 * Where a piece may go on a panel (« Modifier à la main »): the empty places
 * that light up, each with the corners the piece can be put in. A corner is
 * offered only when the panel can still be sawn edge to edge with the piece
 * there.
 *
 * Everything is in centimetres on the panel. Pure module.
 */

export interface Spot {
  /** Where the piece would lie. */
  x: number;
  y: number;
  /** The corner of the zone it is set in, to compare with the finger. */
  cornerX: number;
  cornerY: number;
}

export interface FreeZone extends PanelRect { spots: Spot[] }

const EPS = 1e-6;
/** Two places this close are the same one. */
const SAME_PLACE_CM = 0.01;
/** Closer to where the piece lies, a place is under it: nothing to see, nothing to touch. */
const OWN_PLACE_CM = 1;

interface Box { x0: number; y0: number; x1: number; y1: number }

const holds = (outer: Box, inner: Box) => (
  inner.x0 >= outer.x0 - EPS && inner.y0 >= outer.y0 - EPS && inner.x1 <= outer.x1 + EPS && inner.y1 <= outer.y1 + EPS
);

/** The largest empty rectangles between the pieces, a blade away from each. They overlap. */
function emptyBoxes(pieces: readonly PanelRect[], area: PanelRect, kerf: number): Box[] {
  let boxes: Box[] = [{ x0: area.x, y0: area.y, x1: area.x + area.width, y1: area.y + area.height }];
  for (const piece of pieces) {
    const taken: Box = { x0: piece.x - kerf, y0: piece.y - kerf, x1: piece.x + piece.width + kerf, y1: piece.y + piece.height + kerf };
    const kept: Box[] = [];
    const parts: Box[] = [];
    for (const box of boxes) {
      if (taken.x1 <= box.x0 + EPS || taken.x0 >= box.x1 - EPS || taken.y1 <= box.y0 + EPS || taken.y0 >= box.y1 - EPS) {
        kept.push(box);
        continue;
      }
      if (taken.x0 > box.x0 + EPS) parts.push({ ...box, x1: taken.x0 });
      if (taken.x1 < box.x1 - EPS) parts.push({ ...box, x0: taken.x1 });
      if (taken.y0 > box.y0 + EPS) parts.push({ ...box, y1: taken.y0 });
      if (taken.y1 < box.y1 - EPS) parts.push({ ...box, y0: taken.y1 });
    }
    const largest = parts.filter((part, i) => (
      !kept.some((box) => holds(box, part))
      && !parts.some((other, j) => i !== j && holds(other, part) && (j < i || !holds(part, other)))
    ));
    boxes = [...kept, ...largest];
  }
  return boxes;
}

const samePlace = (a: { x: number; y: number }, b: { x: number; y: number }, within = SAME_PLACE_CM) => (
  Math.abs(a.x - b.x) < within && Math.abs(a.y - b.y) < within
);

/**
 * The zones a piece of this size can go to. `pieces` are the others of the
 * panel; `own` is the place the piece already has there, never offered again.
 */
export function freeZones(
  pieces: readonly PanelRect[],
  area: PanelRect,
  kerf: number,
  size: { width: number; height: number },
  own: { x: number; y: number } | null = null,
): FreeZone[] {
  const { width, height } = size;
  // Two zones often share a corner: it is checked once.
  const checked = new Map<string, boolean>();
  const allowed = (x: number, y: number) => {
    const key = `${x.toFixed(3)},${y.toFixed(3)}`;
    let answer = checked.get(key);
    if (answer === undefined) {
      answer = isCuttable([...pieces, { x, y, width, height }], kerf);
      checked.set(key, answer);
    }
    return answer;
  };

  const zones: FreeZone[] = [];
  for (const box of emptyBoxes(pieces, area, kerf)) {
    if (box.x1 - box.x0 < width - EPS || box.y1 - box.y0 < height - EPS) continue;
    const spots: Spot[] = [];
    for (const [x, cornerX] of [[box.x0, box.x0], [Math.max(box.x0, box.x1 - width), box.x1]]) {
      for (const [y, cornerY] of [[box.y0, box.y0], [Math.max(box.y0, box.y1 - height), box.y1]]) {
        if ((own && samePlace(own, { x, y }, OWN_PLACE_CM)) || spots.some((spot) => samePlace(spot, { x, y }))) continue;
        if (allowed(x, y)) spots.push({ x, y, cornerX, cornerY });
      }
    }
    if (spots.length > 0) zones.push({ x: box.x0, y: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0, spots });
  }
  return zones;
}

export const isOver = (zone: PanelRect, point: { x: number; y: number }) => (
  point.x >= zone.x && point.x <= zone.x + zone.width && point.y >= zone.y && point.y <= zone.y + zone.height
);

/**
 * The place a piece dragged with the mouse would take if let go now: among the
 * zones under the mouse or under the middle of the piece, the allowed corner
 * nearest to where it is held. Null outside every zone, and when its `own`
 * place is nearer still.
 */
export function spotUnder(
  zones: readonly FreeZone[],
  held: PanelRect,
  point: { x: number; y: number },
  own: { x: number; y: number } | null,
): Spot | null {
  const middle = { x: held.x + held.width / 2, y: held.y + held.height / 2 };
  const farFrom = (place: { x: number; y: number }) => Math.hypot(place.x - held.x, place.y - held.y);
  let nearest: Spot | null = null;
  let shortest = own ? farFrom(own) : Infinity;
  for (const zone of zones) {
    if (!isOver(zone, point) && !isOver(zone, middle)) continue;
    for (const spot of zone.spots) {
      if (farFrom(spot) < shortest) {
        shortest = farFrom(spot);
        nearest = spot;
      }
    }
  }
  return nearest;
}

/** The place a tap means: among the zones under the finger, the allowed corner nearest to it. Null outside every zone. */
export function spotNear(zones: readonly FreeZone[], point: { x: number; y: number }): Spot | null {
  let nearest: Spot | null = null;
  let shortest = Infinity;
  for (const zone of zones) {
    if (!isOver(zone, point)) continue;
    for (const spot of zone.spots) {
      const distance = Math.hypot(spot.cornerX - point.x, spot.cornerY - point.y);
      if (distance < shortest) {
        shortest = distance;
        nearest = spot;
      }
    }
  }
  return nearest;
}
