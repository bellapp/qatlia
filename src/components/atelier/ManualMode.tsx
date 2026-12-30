'use client';

import React, { useMemo, useRef } from 'react';
import { ArchiveRestore, Check, Hand, Plus, RotateCw, Undo2 } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';
import { onPanel, usePieceDrag } from '@/components/atelier/usePieceDrag';
import type { PlacedPiece } from '@/lib/cutting/binpacking';
import { canFinish, canSetAside, mayTurnUnit, newPanelFor, sizeOf } from '@/lib/cutting/manual-plan';
import {
  openNewPanel,
  placesOf,
  setSelectedAside,
  stateOf,
  tapPiece,
  tapPlan,
  turnSelected,
  undo,
  type ManualSession,
} from '@/lib/manual-session';
import { PIECE_COLOR_PALETTE } from '@/lib/pieces/catalog';
import { formatDisplayValue, type DisplayUnit } from '@/lib/units';

const BUTTON = 'min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
const PLAIN = 'bg-studio-panel border-studio-border text-slate-700 dark:text-slate-200 enabled:hover:border-brand-400/60';
const CHOSEN = 'bg-brand-400 border-brand-400 text-slate-950';
/** Chosen, around a piece drawn in its own colour, which can be the same amber. */
const FRAMED = 'bg-brand-400/15 border-brand-400 ring-2 ring-inset ring-brand-400 text-slate-900 dark:text-slate-100';

interface ManualModeEntryProps {
  /** The plan on screen was changed by hand. */
  edited: boolean;
  /** The plan is out of date, or something is being read or computed. */
  disabled: boolean;
  onOpen: () => void;
  onBack: () => void;
}

/** « Modifier à la main », under the direction buttons; on a changed plan, its mark and the way back. */
export function ManualModeEntry({ edited, disabled, onOpen, onBack }: ManualModeEntryProps) {
  const { t } = useLocale();
  return (
    <div data-testid="manual-mode-entry" className="flex flex-wrap items-center gap-2">
      {edited && (
        <p data-testid="manual-mode-mark" className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
          <Hand className="h-3.5 w-3.5" aria-hidden="true" />
          {t('atelier.manual.edited')}
        </p>
      )}
      <button type="button" disabled={disabled} onClick={onOpen} className={`${BUTTON} ${PLAIN} ${edited ? '' : 'w-full'}`}>
        {!edited && <Hand className="h-4 w-4" aria-hidden="true" />}
        {t('atelier.manual.open')}
      </button>
      {edited && (
        <button type="button" disabled={disabled} onClick={onBack} className={`${BUTTON} ${PLAIN}`}>
          {t('atelier.manual.back')}
        </button>
      )}
    </div>
  );
}

interface SessionProps {
  session: ManualSession;
  onChange: (next: ManualSession) => void;
}

/** The longest side of the plan's longest piece, once small. */
const MINI_LONGEST_PX = 64;
/** A thinner one would not show. */
const MINI_THINNEST_PX = 4;

/** A waiting piece as the plan draws it, smaller. `scale` is in pixels per centimetre. */
function MiniPiece({ piece, turned, scale }: { piece: PlacedPiece; turned: boolean; scale: number }) {
  const size = sizeOf(piece, turned);
  const width = Math.max(MINI_THINNEST_PX, size.width * scale);
  const height = Math.max(MINI_THINNEST_PX, size.height * scale);
  return (
    <svg data-testid="manual-mini" aria-hidden="true" width={width} height={height} className="shrink-0 text-slate-700 dark:text-slate-300">
      <rect
        x="0.5" y="0.5" width={width - 1} height={height - 1}
        fill={piece.color || PIECE_COLOR_PALETTE[(piece.pieceNumber - 1) % PIECE_COLOR_PALETTE.length]} fillOpacity="0.8" stroke="currentColor"
      />
    </svg>
  );
}

/**
 * Over the panel: what to do now, what can be done with the piece chosen, and
 * the pieces waiting. It follows the screen: the bottom of a panel is a screen
 * away from its top. Its top slides under the page's own bars, which end at
 * 117 px: lower, the panel would show between them.
 */
export function ManualModeTop({ session, displayUnit, onChange }: SessionProps & { displayUnit: DisplayUnit }) {
  const { t, n } = useLocale();
  const { board, selected } = session;
  const state = stateOf(session);
  const places = placesOf(session);
  const isAside = state.aside.some((p) => p.pieceNumber === selected);
  // Every piece counts, waiting or not: the small drawings keep their size as pieces come and go.
  const miniScale = MINI_LONGEST_PX / Math.max(...[...state.plan.placedPieces, ...state.aside].map((p) => Math.max(p.width, p.height)));
  const hint = selected === null
    ? 'atelier.manual.pickPiece'
    : places.some((place) => place.sheetIndex === session.sheetIndex)
      ? 'atelier.manual.pickPlace'
      : places.length > 0
        ? 'atelier.manual.pickPanel'
        : isAside ? 'atelier.manual.noPlaceAside' : 'atelier.manual.noPlace';

  return (
    <div data-testid="manual-mode-top" role="group" aria-label={t('atelier.manual.barAria')} className="sticky top-28 z-20 space-y-2 border-b border-studio-border/60 bg-studio-panel px-3 pb-2.5 pt-3.5 sm:px-4">
      <p role="status" className="text-xs font-bold text-slate-800 dark:text-slate-100">
        {/* A finger drags the piece chosen only: said once there is one. On one line, or the panel would go down under it. */}
        {hint === 'atelier.manual.pickPlace' ? (<>
          <span className="[@media(pointer:coarse)]:hidden">{t(hint)}</span>
          <span className="hidden [@media(pointer:coarse)]:inline">{t('atelier.manual.pickPlaceFinger')}</span>
        </>) : t(hint)}
        {(hint === 'atelier.manual.pickPiece' || hint === 'atelier.manual.pickPlace') && (
          <span className="hidden [@media(pointer:fine)]:inline"> {t('atelier.manual.orDrag')}</span>
        )}
      </p>
      <div className="grid grid-cols-3 gap-2 sm:max-w-md">
        <button type="button" disabled={session.steps.length === 1} onClick={() => onChange(undo(session))} className={`${BUTTON} ${PLAIN} max-sm:px-1`}>
          <Undo2 className="h-4 w-4 max-sm:hidden rtl:-scale-x-100" aria-hidden="true" />
          {t('atelier.manual.undo')}
        </button>
        <button
          type="button"
          aria-pressed={session.turned}
          disabled={selected === null || !mayTurnUnit(board, state, selected)}
          onClick={() => onChange(turnSelected(session))}
          className={`${BUTTON} ${session.turned ? CHOSEN : PLAIN} max-sm:px-1`}
        >
          <RotateCw className="h-4 w-4 max-sm:hidden" aria-hidden="true" />
          {t('atelier.manual.turn')}
        </button>
        <button
          type="button"
          disabled={selected === null || !canSetAside(state, selected)}
          onClick={() => onChange(setSelectedAside(session))}
          className={`${BUTTON} ${PLAIN} max-sm:px-1`}
        >
          <ArchiveRestore className="h-4 w-4 max-sm:hidden" aria-hidden="true" />
          {t('atelier.manual.setAside')}
        </button>
      </div>
      {/* Here and not under the panel, a screen away from the button that sent them. */}
      {state.aside.length > 0 && (
        <div data-testid="manual-aside" className="space-y-1.5">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{t('atelier.manual.aside', { count: n(state.aside.length) })}</p>
          {/* One line on a phone, moved sideways: the panel keeps the screen. Elsewhere, room for a second line to be seen. */}
          <div className="flex gap-2 overflow-x-auto overscroll-x-contain sm:max-h-32 sm:flex-wrap sm:overflow-y-auto">
            {state.aside.map((piece) => (
              <button
                key={piece.pieceNumber}
                type="button"
                data-manual-piece={piece.pieceNumber}
                aria-pressed={piece.pieceNumber === selected}
                onClick={() => onChange(tapPiece(session, piece.pieceNumber))}
                className={`${BUTTON} ${piece.pieceNumber === selected ? FRAMED : PLAIN} shrink-0 cursor-grab select-none py-1`}
              >
                <MiniPiece piece={piece} turned={session.turned && piece.pieceNumber === selected} scale={miniScale} />
                <span dir="ltr" className="font-mono tabular-nums">
                  <span className="opacity-70">#{piece.pieceNumber}</span>{' '}
                  {/* Its size as in the list, whichever way it lay. */}
                  {`${formatDisplayValue(piece.originalHeight, displayUnit)} × ${formatDisplayValue(piece.originalWidth, displayUnit)}`}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface ManualModeBottomProps extends SessionProps {
  onCancel: () => void;
  onFinish: () => void;
}

/** Under the panel: a new panel, and the two ways out. */
export function ManualModeBottom({ session, onChange, onCancel, onFinish }: ManualModeBottomProps) {
  const { t } = useLocale();
  const { board, selected, turned } = session;
  const state = stateOf(session);
  const ready = canFinish(board, state);
  return (
    <div data-testid="manual-mode-bottom" className="space-y-3 border-t border-studio-border bg-studio-panel px-3 py-3 sm:px-4">
      <button
        type="button"
        disabled={selected === null || newPanelFor(board, state, selected, turned) === null}
        onClick={() => onChange(openNewPanel(session))}
        className={`${BUTTON} ${PLAIN} w-full border-dashed`}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        {t('atelier.manual.newPanel')}
      </button>
      {!ready && <p role="status" className="text-xs font-semibold text-amber-800 dark:text-amber-300">{t('atelier.manual.finishWaits')}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className={`${BUTTON} ${PLAIN} flex-1`}>{t('atelier.manual.cancelAll')}</button>
        <button type="button" disabled={!ready} onClick={onFinish} className={`${BUTTON} ${CHOSEN} flex-1 enabled:hover:bg-brand-500`}>
          <Check className="h-4 w-4" aria-hidden="true" />
          {t('atelier.manual.finish')}
        </button>
      </div>
    </div>
  );
}

/**
 * Inside the plan's drawing, over its pieces: the places lit for the piece
 * chosen, then the piece itself. It lies above the places, so a second tap on
 * it lets it go instead of moving it a little; once turned it lets the tap
 * through, since it may be laid where it is. Over them, while a piece is
 * dragged: the place it would take, and the piece in the hand.
 */
export function ManualZonesLayer({ session, onChange }: SessionProps) {
  const { selected, turned, sheetIndex } = session;
  const layer = useRef<SVGGElement>(null);
  const drag = usePieceDrag(layer, session, onChange);
  // Not looked for again at each move of the hand.
  const zones = useMemo(() => placesOf(session).find((place) => place.sheetIndex === session.sheetIndex)?.zones ?? [], [session]);
  const piece = stateOf(session).plan.placedPieces.find((p) => p.pieceNumber === selected && p.sheetIndex === sheetIndex);
  const put = (event: React.MouseEvent<SVGElement>) => {
    const point = onPanel(event.currentTarget.ownerSVGElement, event.clientX, event.clientY);
    if (point) onChange(tapPlan(session, point));
  };
  const frame = piece ? Math.min(2, Math.min(piece.width, piece.height) / 4) : 0;

  return (
    <g ref={layer} data-testid="manual-zones">
      {zones.map((zone) => (
        <rect
          key={`${zone.x}-${zone.y}-${zone.width}-${zone.height}`}
          data-testid="manual-zone"
          x={zone.x} y={zone.y} width={zone.width} height={zone.height}
          fill="#10B981" fillOpacity="0.38" stroke="#059669" strokeWidth="0.8" strokeDasharray="3 2"
          className="cursor-pointer"
          onClick={put}
        />
      ))}
      {piece && (
        <rect
          data-testid="manual-selected"
          data-manual-piece={piece.pieceNumber}
          x={piece.x + frame / 2} y={piece.y + frame / 2} width={piece.width - frame} height={piece.height - frame}
          fill="#F59E0B" fillOpacity="0.25" stroke="#F59E0B" strokeWidth={frame}
          className="cursor-grab"
          pointerEvents={turned ? 'none' : undefined}
          onClick={() => onChange(tapPiece(session, piece.pieceNumber))}
        />
      )}
      {drag?.spot && (
        <rect
          data-testid="manual-drop"
          x={drag.spot.x} y={drag.spot.y} width={drag.held.width} height={drag.held.height}
          fill="#059669" fillOpacity="0.6" stroke="#065F46" strokeWidth="1" pointerEvents="none"
        />
      )}
      {drag && (
        <rect
          data-testid="manual-held"
          x={drag.held.x} y={drag.held.y} width={drag.held.width} height={drag.held.height}
          fill="#F59E0B" fillOpacity="0.55" stroke="#B45309" strokeWidth="0.8" pointerEvents="none"
        />
      )}
    </g>
  );
}
