/**
 * The saw cuts of one panel, found again from where its pieces lie. The engine
 * knows its cuts because it makes them while it places the pieces; a panel
 * changed by hand (« Modifier à la main ») only has its pieces.
 *
 * Every cut runs edge to edge and is counted like the engine's own (see
 * `splitFreeRect`): its length is the span it crosses, and an edge that goes
 * entirely into the blade is neither a cut nor an offcut.
 *
 * Everything is in centimetres on the panel. Pure module.
 */

export interface PanelRect { x: number; y: number; width: number; height: number }

export interface SawLayout {
  /** The outermost cuts first, as they are made at the saw. */
  cuts: { axis: 'horizontal' | 'vertical'; lengthCm: number }[];
  offcuts: PanelRect[];
  lengthCm: number;
  /** Area of the largest offcut, cm². */
  largestOffcut: number;
}

const EPS = 1e-6;

type Axis = 'x' | 'y';
const AXES: readonly Axis[] = ['x', 'y'];
const startOn = (piece: PanelRect, axis: Axis) => (axis === 'x' ? piece.x : piece.y);
const endOn = (piece: PanelRect, axis: Axis) => (axis === 'x' ? piece.x + piece.width : piece.y + piece.height);

interface Group { start: number; end: number; pieces: PanelRect[] }

/** The pieces in groups a straight cut across the axis can part: a blade fits between two groups, never inside one. */
function groupsAlong(pieces: readonly PanelRect[], axis: Axis, kerf: number): Group[] {
  const groups: Group[] = [];
  for (const piece of [...pieces].sort((a, b) => startOn(a, axis) - startOn(b, axis))) {
    const last = groups[groups.length - 1];
    if (!last || startOn(piece, axis) >= last.end + kerf - EPS) {
      groups.push({ start: startOn(piece, axis), end: endOn(piece, axis), pieces: [piece] });
    } else {
      last.pieces.push(piece);
      last.end = Math.max(last.end, endOn(piece, axis));
    }
  }
  return groups;
}

/**
 * Whether edge-to-edge cuts can free every piece. A valid cut never spoils
 * another one, so the first found is as good as any: no need to try them all.
 */
export function isCuttable(pieces: readonly PanelRect[], kerf: number): boolean {
  if (pieces.length <= 1) return true;
  for (const axis of AXES) {
    const groups = groupsAlong(pieces, axis, kerf);
    if (groups.length > 1) return groups.every((group) => isCuttable(group.pieces, kerf));
  }
  return false;
}

/** One way to saw a region: what it costs, what it leaves, and how. Positions are from the region's own corner. */
interface Way {
  length: number;
  largest: number;
  /** Sum of the squared offcut areas: at equal cost, few large offcuts rather than many small ones. */
  gathered: number;
  offcut?: { width: number; height: number };
  cut?: { axis: 'horizontal' | 'vertical'; lengthCm: number };
  parts?: { way: Way; dx: number; dy: number }[];
}

interface Region { x0: number; y0: number; x1: number; y1: number }
/** The best ways to saw a region: each longer one leaves a larger offcut. `x`, `y`: the region's corner on the panel. */
interface Solved { ways: Way[]; x: number; y: number }

const NOTHING_LEFT: Way = { length: 0, largest: 0, gathered: 0 };
/** A longer way must leave an offcut larger by this share: a hair more is worth no sawing, and there would be too many ways. */
const CLEARLY_LARGER = 1.005;

function bestWays(all: Way[]): Way[] {
  all.sort((a, b) => a.length - b.length || b.largest - a.largest || b.gathered - a.gathered);
  const ways: Way[] = [];
  for (const way of all) {
    if (ways.length === 0 || way.largest > ways[ways.length - 1].largest * CLEARLY_LARGER + EPS) ways.push(way);
  }
  return ways;
}

function createSearch(kerf: number) {
  // The same pieces laid out the same way are sawn the same way, wherever they
  // lie: a panel of a hundred equal pieces has few different regions.
  const byContent = new Map<string, Way[]>();
  // Asked again for the same region by many cuts: answered before its pieces are even listed.
  const byPlace = new Map<string, Solved>();
  const rounded = (value: number) => Math.round(value * 1e4);

  function solve(piecesOf: () => PanelRect[], region: Region): Solved {
    const place = `${rounded(region.x0)},${rounded(region.y0)},${rounded(region.x1)},${rounded(region.y1)}`;
    let solved = byPlace.get(place);
    if (!solved) {
      solved = solveRegion(piecesOf(), region);
      byPlace.set(place, solved);
    }
    return solved;
  }

  function solveRegion(pieces: PanelRect[], region: Region): Solved {
    if (pieces.length === 0) {
      const width = Math.max(0, region.x1 - region.x0);
      const height = Math.max(0, region.y1 - region.y0);
      const area = width * height;
      return { ways: [{ length: 0, largest: area, gathered: area * area, offcut: { width, height } }], x: region.x0, y: region.y0 };
    }

    // An edge no wider than the blade goes with it.
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of pieces) {
      left = Math.min(left, p.x);
      top = Math.min(top, p.y);
      right = Math.max(right, p.x + p.width);
      bottom = Math.max(bottom, p.y + p.height);
    }
    const x0 = left - region.x0 <= kerf + EPS ? left : region.x0;
    const y0 = top - region.y0 <= kerf + EPS ? top : region.y0;
    const x1 = region.x1 - right <= kerf + EPS ? right : region.x1;
    const y1 = region.y1 - bottom <= kerf + EPS ? bottom : region.y1;

    const content = `${rounded(x1 - x0)},${rounded(y1 - y0)}|${pieces
      .map((p) => `${rounded(p.x - x0)},${rounded(p.y - y0)},${rounded(p.width)},${rounded(p.height)}`).sort().join('|')}`;
    let ways = byContent.get(content);
    if (!ways) {
      ways = cutRegion(pieces, { x0, y0, x1, y1 });
      byContent.set(content, ways);
    }
    return { ways, x: x0, y: y0 };
  }

  function cutRegion(pieces: PanelRect[], region: Region): Way[] {
    const { x0, y0, x1, y1 } = region;
    if (pieces.length === 1 && Math.abs(x1 - x0 - pieces[0].width) < EPS && Math.abs(y1 - y0 - pieces[0].height) < EPS) return [NOTHING_LEFT];

    const all: Way[] = [];
    for (const axis of AXES) {
      const lengthCm = axis === 'x' ? y1 - y0 : x1 - x0;
      const cut = { axis: axis === 'x' ? 'vertical' as const : 'horizontal' as const, lengthCm };
      const groups = groupsAlong(pieces, axis, kerf);
      const regionStart = axis === 'x' ? x0 : y0;
      const regionEnd = axis === 'x' ? x1 : y1;

      // Where the blade may pass, always against a piece: [its near side, its far side, groups before it].
      const passes: [number, number, number][] = [];
      if (groups[0].start - regionStart > EPS) passes.push([groups[0].start - kerf, groups[0].start, 0]);
      groups.forEach((group, i) => {
        const next = groups[i + 1];
        if (!next) {
          if (regionEnd - group.end > EPS) passes.push([group.end, group.end + kerf, i + 1]);
          return;
        }
        passes.push([group.end, group.end + kerf, i + 1]);
        if (next.start - group.end > kerf + EPS) passes.push([next.start - kerf, next.start, i + 1]);
      });

      for (const [near, far, count] of passes) {
        const before = solve(() => groups.slice(0, count).flatMap((g) => g.pieces), axis === 'x' ? { ...region, x1: near } : { ...region, y1: near });
        const after = solve(() => groups.slice(count).flatMap((g) => g.pieces), axis === 'x' ? { ...region, x0: far } : { ...region, y0: far });
        for (const a of before.ways) {
          for (const b of after.ways) {
            all.push({
              length: lengthCm + a.length + b.length,
              largest: Math.max(a.largest, b.largest),
              gathered: a.gathered + b.gathered,
              cut,
              parts: [
                { way: a, dx: before.x - x0, dy: before.y - y0 },
                { way: b, dx: after.x - x0, dy: after.y - y0 },
              ],
            });
          }
        }
      }
    }
    return bestWays(all);
  }

  return solve;
}

// How much more sawing a larger offcut is worth, and how much of the offcut
// the panel had at the start must stay for it to count as kept (the search
// puts the edges lost in the blade a little differently from the engine).
const SAME_SAWING = 1.03;
const A_LITTLE_MORE_SAWING = 1.1;
const OFFCUT_KEPT = 0.98;

function chooseWay(ways: Way[], keepOffcut: number | null): Way {
  const within = (share: number) => ways.filter((way) => way.length <= ways[0].length * share + EPS).pop() ?? ways[0];
  const usual = within(SAME_SAWING);
  if (keepOffcut === null || usual.largest >= keepOffcut * OFFCUT_KEPT) return usual;
  return ways.find((way) => way.largest >= keepOffcut * OFFCUT_KEPT) ?? within(A_LITTLE_MORE_SAWING);
}

/**
 * How to saw a panel: close to the least sawing, with the largest offcut that
 * leaves. `keepOffcut` is the area of the largest offcut the panel had at the
 * start (null for a new one), kept when the pieces still allow it. Null when
 * the pieces cannot be sawn edge to edge.
 */
export function sawLayout(pieces: readonly PanelRect[], area: PanelRect, kerf: number, keepOffcut: number | null): SawLayout | null {
  if (!isCuttable(pieces, kerf)) return null;
  const root = createSearch(kerf)(() => [...pieces], { x0: area.x, y0: area.y, x1: area.x + area.width, y1: area.y + area.height });
  if (root.ways.length === 0) return null;

  const chosen = chooseWay(root.ways, keepOffcut);
  const cuts: SawLayout['cuts'] = [];
  const offcuts: PanelRect[] = [];
  let level: { way: Way; x: number; y: number }[] = [{ way: chosen, x: root.x, y: root.y }];
  while (level.length > 0) {
    const inner: typeof level = [];
    for (const { way, x, y } of level) {
      if (way.offcut && way.offcut.width > EPS && way.offcut.height > EPS) offcuts.push({ x, y, ...way.offcut });
      if (way.cut) cuts.push(way.cut);
      for (const part of way.parts ?? []) inner.push({ way: part.way, x: x + part.dx, y: y + part.dy });
    }
    level = inner;
  }
  return { cuts, offcuts, lengthCm: chosen.length, largestOffcut: chosen.largest };
}
