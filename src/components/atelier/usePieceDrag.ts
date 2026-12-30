import { useEffect, useRef, useState, type RefObject } from 'react';
import type { PanelRect } from '@/lib/cutting/saw-cuts';
import { isOver, type Spot } from '@/lib/cutting/free-zones';
import { dropPiece, dropSpot, holdPiece, stateOf, type Hold, type ManualSession } from '@/lib/manual-session';

/** Under this many pixels the hand only shook: it is a click, or a tap. A finger is less steady. */
const DRAG_STARTS_PX = 4;
const FINGER_DRAG_STARTS_PX = 8;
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
  /** The piece where the mouse or the finger holds it. */
  held: PanelRect;
  /** The place it takes if let go now. */
  spot: Spot | null;
}

interface Grip {
  pieceNumber: number;
  fromX: number;
  fromY: number;
  /** Where the hand holds the piece, from its corner; null: by its middle. */
  at: { x: number; y: number } | null;
  /** Set once the hand has moved enough. */
  hold: Hold | null;
  /** Where the mouse or the finger is now, on the screen. */
  x: number;
  y: number;
  /** The finger that took the piece; null: the mouse. */
  finger: number | null;
  /** The finger moved, and the page was told not to follow it. */
  kept: boolean;
}

/** The click that follows a drag would choose or let go of whatever is under the mouse. */
function skipNextClick() {
  const skip = (event: MouseEvent) => { event.stopPropagation(); event.preventDefault(); };
  window.addEventListener('click', skip, { capture: true, once: true });
  // It comes right after the button is let go, or not at all.
  setTimeout(() => window.removeEventListener('click', skip, { capture: true }), 0);
}

/**
 * Dragging a piece (« Modifier à la main »). What carries `data-manual-piece`
 * can be taken: a piece of the plan, the one chosen, a waiting one. The mouse
 * takes any of them; a finger takes the one already chosen only, since on all
 * the others it scrolls the page.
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

    /** What is under the mouse or the finger, taken there; null: nothing it may take. */
    const take = (target: Element, clientX: number, clientY: number, finger: number | null): Grip | null => {
      const { session: now } = latest.current;
      const point = onPanel(drawing(), clientX, clientY);
      if (!point) return null;
      const chosen = stateOf(now).plan.placedPieces.find((p) => p.pieceNumber === now.selected && p.sheetIndex === now.sheetIndex);
      const taken = target.closest('[data-manual-piece]')?.getAttribute('data-manual-piece');
      // A turned piece lets the click through to the place under it.
      const pieceNumber = taken ? Number(taken) : chosen && layer.current?.contains(target) && isOver(chosen, point) ? chosen.pieceNumber : null;
      if (pieceNumber === null || (finger !== null && pieceNumber !== now.selected)) return null;
      const piece = stateOf(now).plan.placedPieces.find((p) => p.pieceNumber === pieceNumber && p.sheetIndex === now.sheetIndex);
      const asItLies = piece && isOver(piece, point) && !(now.selected === pieceNumber && now.turned);
      return {
        pieceNumber,
        fromX: clientX,
        fromY: clientY,
        at: asItLies ? { x: point.x - piece.x, y: point.y - piece.y } : null,
        hold: null,
        x: clientX,
        y: clientY,
        finger,
        kept: false,
      };
    };

    const press = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      grip = take(event.target, event.clientX, event.clientY, null);
      // Else the mouse selects the measures written on the pieces it passes over.
      if (grip || drawing()?.contains(event.target)) event.preventDefault();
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

    /** Near an edge that hides the rest of the panel, the plan comes to the hand. */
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

    /** The hand moved, with a piece under it. */
    const carry = (held: Grip, x: number, y: number) => {
      held.x = x;
      held.y = y;
      if (!held.hold) {
        if (Math.hypot(x - held.fromX, y - held.fromY) < (held.finger === null ? DRAG_STARTS_PX : FINGER_DRAG_STARTS_PX)) return;
        const hold = holdPiece(latest.current.session, held.pieceNumber);
        if (!hold) { stop(); return; }
        held.hold = hold;
        if (hold.session !== latest.current.session) latest.current.onChange(hold.session);
        frame = requestAnimationFrame(follow);
      }
      setDrag(read(held, held.hold));
    };

    /** The hand opened. Says whether it was dragging a piece, and not clicking or tapping. */
    const letGo = (held: Grip, x: number, y: number): boolean => {
      stop();
      if (!held.hold) return false;
      const spot = read({ ...held, x, y }, held.hold)?.spot;
      if (spot) latest.current.onChange(dropPiece(held.hold, spot));
      return true;
    };

    const move = (event: MouseEvent) => {
      if (!grip || grip.finger !== null) return;
      // Let go outside the window.
      if ((event.buttons & 1) === 0) { stop(); return; }
      carry(grip, event.clientX, event.clientY);
    };

    const release = (event: MouseEvent) => {
      if (!grip || grip.finger !== null || event.button !== 0) return;
      if (letGo(grip, event.clientX, event.clientY)) skipNextClick();
    };

    /** The finger holding the piece, when this event is about it. */
    const holding = (event: TouchEvent) => Array.from(event.changedTouches).find((touch) => touch.identifier === grip?.finger);

    const touch = (event: TouchEvent) => {
      // Two fingers zoom the page: the piece goes back.
      if (event.touches.length > 1) { stop(); return; }
      const [finger] = Array.from(event.changedTouches);
      // The page is not held yet: this may be a tap.
      if (event.target instanceof Element) grip = take(event.target, finger.clientX, finger.clientY, finger.identifier);
    };

    const slide = (event: TouchEvent) => {
      const finger = holding(event);
      if (!grip || !finger) return;
      // The page was already scrolling: it goes on.
      if (!event.cancelable && !grip.hold) { stop(); return; }
      // From the first move, however small: once the page scrolls, nothing stops it.
      event.preventDefault();
      grip.kept = true;
      carry(grip, finger.clientX, finger.clientY);
    };

    const lift = (event: TouchEvent) => {
      const finger = holding(event);
      if (!grip || !finger) return;
      const { kept } = grip;
      const dragged = letGo(grip, finger.clientX, finger.clientY);
      if (!kept) return;
      // Browsers do not agree on a tap whose moves were kept from the page: it is made here.
      event.preventDefault();
      if (!dragged) finger.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: finger.clientX, clientY: finger.clientY }));
    };

    document.addEventListener('mousedown', press);
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', release);
    document.addEventListener('touchstart', touch, { passive: true });
    // Said in full: on the document, a browser takes them as unable to hold the page.
    document.addEventListener('touchmove', slide, { passive: false });
    document.addEventListener('touchend', lift, { passive: false });
    document.addEventListener('touchcancel', stop);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', press);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', release);
      document.removeEventListener('touchstart', touch);
      document.removeEventListener('touchmove', slide);
      document.removeEventListener('touchend', lift);
      document.removeEventListener('touchcancel', stop);
    };
  }, [layer]);

  return drag;
}
