/**
 * « Modifier à la main » while it is open: the piece chosen, the panel shown,
 * and every step since the start, for « Annuler ». Each function answers one
 * tap and gives the next session; the same session means the tap did nothing.
 *
 * Pure module.
 */

import {
  mayTurnUnit,
  placeAt,
  placeOnNewPanel,
  placesFor,
  setAside,
  type ManualBoard,
  type ManualState,
} from '@/lib/cutting/manual-plan';
import { spotNear, type FreeZone } from '@/lib/cutting/free-zones';

interface Step { state: ManualState; /** The piece this step moved; null at the start. */ moved: number | null }

export interface ManualSession {
  board: ManualBoard;
  steps: Step[];
  /** Number of the piece chosen. */
  selected: number | null;
  /** The piece chosen is to lie the other way than now. */
  turned: boolean;
  /** The panel shown. */
  sheetIndex: number;
}

export function openSession(board: ManualBoard, sheetIndex: number): ManualSession {
  return showSheet({ board, steps: [{ state: board.start, moved: null }], selected: null, turned: false, sheetIndex: 0 }, sheetIndex);
}

export function stateOf(session: ManualSession): ManualState {
  return session.steps[session.steps.length - 1].state;
}

/** Whether the plan differs from the one the mode was opened on. */
export function hasMoved(session: ManualSession): boolean {
  return stateOf(session) !== session.board.start;
}

/** The places of the piece chosen, by panel. */
export function placesOf(session: ManualSession): { sheetIndex: number; zones: FreeZone[] }[] {
  return session.selected === null ? [] : placesFor(session.board, stateOf(session), session.selected, session.turned);
}

const letGo = { selected: null, turned: false } as const;

/** Chooses a piece, on the panel or waiting; the piece already chosen is let go. */
export function tapPiece(session: ManualSession, pieceNumber: number): ManualSession {
  const { plan, aside } = stateOf(session);
  const exists = [...plan.placedPieces, ...aside].some((p) => p.pieceNumber === pieceNumber);
  if (!exists) return session;
  return { ...session, selected: session.selected === pieceNumber ? null : pieceNumber, turned: false };
}

export function turnSelected(session: ManualSession): ManualSession {
  if (session.selected === null || !mayTurnUnit(session.board, stateOf(session), session.selected)) return session;
  return { ...session, turned: !session.turned };
}

/** After a move: the panel holding the piece, else the one on screen, or the last when it is gone. */
function withStep(session: ManualSession, steps: Step[], pieceNumber: number | null): ManualSession {
  const { plan } = steps[steps.length - 1].state;
  const holder = plan.placedPieces.find((p) => p.pieceNumber === pieceNumber);
  return showSheet({ ...session, ...letGo, steps }, holder ? holder.sheetIndex : session.sheetIndex);
}

function moveTo(session: ManualSession, next: ManualState): ManualSession {
  if (next === stateOf(session)) return session;
  return withStep(session, [...session.steps, { state: next, moved: session.selected }], session.selected);
}

/** A tap on the panel shown: the piece chosen goes in the nearest allowed corner under the finger. */
export function tapPlan(session: ManualSession, point: { x: number; y: number }): ManualSession {
  if (session.selected === null) return session;
  const here = placesOf(session).find((place) => place.sheetIndex === session.sheetIndex);
  const spot = here ? spotNear(here.zones, point) : null;
  if (!spot) return session;
  return moveTo(session, placeAt(session.board, stateOf(session), session.selected, session.turned, session.sheetIndex, spot));
}

export function setSelectedAside(session: ManualSession): ManualSession {
  return session.selected === null ? session : moveTo(session, setAside(session.board, stateOf(session), session.selected));
}

export function openNewPanel(session: ManualSession): ManualSession {
  return session.selected === null ? session : moveTo(session, placeOnNewPanel(session.board, stateOf(session), session.selected, session.turned));
}

export function showSheet(session: ManualSession, index: number): ManualSession {
  const last = stateOf(session).plan.sheetsUsed - 1;
  return { ...session, sheetIndex: Math.max(0, Math.min(last, index)) };
}

export function undo(session: ManualSession): ManualSession {
  if (session.steps.length === 1) return session;
  return withStep(session, session.steps.slice(0, -1), session.steps[session.steps.length - 1].moved);
}
