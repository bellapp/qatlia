import { useEffect, useRef, useState, type RefObject } from 'react';
import type { PanelRect } from '@/lib/cutting/saw-cuts';
import { isOver, type Spot } from '@/lib/cutting/free-zones';
import { dropPiece, dropSpot, holdPiece, stateOf, type Hold, type ManualSession } from '@/lib/manual-session';

/** Under this many pixels the hand only shook: it is a click. */
const DRAG_STARTS_PX = 4;
/** How near an edge the plan starts to scroll, and by how much at each frame. */
const SCROLL_EDGE_PX = 40;
const SCROLL_STEP_PX = 10;

/** A place on the screen, in centimetres on the panel. */
export function onPanel(svg: SVGSVGElement | null | undefined, clientX: number, clientY: number): { x: number; y: number } | null {
  const matrix = svg?.getScreenCTM();
  if (!matrix) return null;
  const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return { x, y };
}

export interface PieceDrag {
  /** The piece where the mouse holds it. */
  held: PanelRect;
  /** The place it takes if let go now. */
  spot: Spot | null;
}

interface Grip {
  pieceNumber: number;
  fromX: number;
  fromY: number;
  /** Where the mouse holds the piece, from its corner; null: by its middle. */
  at: { x: number; y: number } | null;
  /** Set once the mouse has moved enough. */
  hold: Hold | null;
  /** Where the mouse is now, on the screen. */
  x: number;
  y: number;
}

/** The click that follows a drag would choose or let go of whatever is under the mouse. */
function skipNextClick() {
  const skip = (event: MouseEvent) => { event.stopPropagation(); event.preventDefault(); };
  window.addEventListener('click', skip, { capture: true, once: true });
  // It comes right after the button is let go, or not at all.
  setTimeout(() => window.removeEventListener('click', skip, { capture: true }), 0);
}

/**
 * Dragging a piece with the mouse (« Modifier à la main »). What carries
 * `data-manual-piece` can be taken: a piece of the plan, the one chosen, a
 * waiting one. A finger does not drag: it scrolls the page, and taps.
 *
 * `layer` is an element of the plan's drawing.
 */
export function usePieceDrag(layer: RefObject<SVGGElement>, session: ManualSession, onChange: (next: ManualSession) => void): PieceDrag | null {
  const [drag, setDrag] = useState<PieceDrag | null>(null);
  const latest = useRef({ session, onChange });
  useEffect(() => { latest.current = { session, onChange }; });

  useEffect(() => {
    let grip: Grip | null = null;
    let frame = 0;
    const drawing = () => layer.current?.ownerSVGElement;
    /** The box the plan scrolls in once zoomed, or on a computer. */
    const viewport = () => drawing()?.parentElement?.parentElement ?? null;

    const stop = () => {
      grip = null;
      cancelAnimationFrame(frame);
      setDrag(null);
    };

    const press = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const { session: now } = latest.current;
      const point = onPanel(drawing(), event.clientX, event.clientY);
      if (!point) return;
      // Else the mouse selects the measures written on the pieces it passes over.
      if (drawing()?.contains(event.target)) event.preventDefault();
      const chosen = stateOf(now).plan.placedPieces.find((p) => p.pieceNumber === now.selected && p.sheetIndex === now.sheetIndex);
      const taken = event.target.closest('[data-manual-piece]')?.getAttribute('data-manual-piece');
      // A turned piece lets the click through to the place under it.
      const pieceNumber = taken ? Number(taken) : chosen && layer.current?.contains(event.target) && isOver(chosen, point) ? chosen.pieceNumber : null;
      if (pieceNumber === null) return;
      event.preventDefault();
      const piece = stateOf(now).plan.placedPieces.find((p) => p.pieceNumber === pieceNumber && p.sheetIndex === now.sheetIndex);
      const asItLies = piece && isOver(piece, point) && !(now.selected === pieceNumber && now.turned);
      grip = {
        pieceNumber,
        fromX: event.clientX,
        fromY: event.clientY,
        at: asItLies ? { x: point.x - piece.x, y: point.y - piece.y } : null,
        hold: null,
        x: event.clientX,
        y: event.clientY,
      };
    };

    /** The bars that follow the screen lie over the panel: nothing is let go through them. */
    const isOverPlan = (x: number, y: number) => !!viewport()?.contains(document.elementFromPoint(x, y));

    /** Where the piece is now, and the place under it. */
    const read = ({ at, x, y }: Grip, hold: Hold): PieceDrag | null => {
      const point = onPanel(drawing(), x, y);
      if (!point) return null;
      const { width, height } = hold.size;
      const corner = { x: point.x - (at?.x ?? width / 2), y: point.y - (at?.y ?? height / 2) };
      return { held: { ...corner, width, height }, spot: isOverPlan(x, y) ? dropSpot(hold, corner, point) : null };
    };

    /** Near an edge that hides the rest of the panel, the plan comes to the mouse. */
    const follow = () => {
      const box = viewport();
      if (!grip?.hold || !box) return;
      const { x, y } = grip;
      const { top, bottom } = box.getBoundingClientRect();
      const over = isOverPlan(x, y);
      const down = (over || y >= window.innerHeight) && !isOverPlan(x, y + SCROLL_EDGE_PX);
      const up = over && !isOverPlan(x, y - SCROLL_EDGE_PX);
      if (down !== up) {
        const step = down ? SCROLL_STEP_PX : -SCROLL_STEP_PX;
        const [boxBefore, pageBefore] = [box.scrollTop, window.scrollY];
        box.scrollTop += step;
        const hidden = down ? bottom > window.innerHeight : top < y - SCROLL_EDGE_PX;
        if (box.scrollTop === boxBefore && hidden) window.scrollBy({ top: step, behavior: 'instant' });
        if (box.scrollTop !== boxBefore || window.scrollY !== pageBefore) setDrag(read(grip, grip.hold));
      }
      frame = requestAnimationFrame(follow);
    };

    const move = (event: MouseEvent) => {
      if (!grip) return;
      // Let go outside the window.
      if ((event.buttons & 1) === 0) { stop(); return; }
      grip.x = event.clientX;
      grip.y = event.clientY;
      if (!grip.hold) {
        if (Math.hypot(event.clientX - grip.fromX, event.clientY - grip.fromY) < DRAG_STARTS_PX) return;
        const hold = holdPiece(latest.current.session, grip.pieceNumber);
        if (!hold) { stop(); return; }
        grip.hold = hold;
        if (hold.session !== latest.current.session) latest.current.onChange(hold.session);
        frame = requestAnimationFrame(follow);
      }
      setDrag(read(grip, grip.hold));
    };

    const release = (event: MouseEvent) => {
      if (!grip || event.button !== 0) return;
      const held = { ...grip, x: event.clientX, y: event.clientY };
      stop();
      if (!held.hold) return;
      skipNextClick();
      const spot = read(held, held.hold)?.spot;
      if (spot) latest.current.onChange(dropPiece(held.hold, spot));
    };

    document.addEventListener('mousedown', press);
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', release);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', press);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', release);
    };
  }, [layer]);

  return drag;
}
