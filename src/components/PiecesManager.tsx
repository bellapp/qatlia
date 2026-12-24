'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  Plus,
  Trash2,
  Download,
  Upload,
  ChevronDown,
  X,
  CheckSquare,
  Square,
  SquareMinus,
  Library,
  RotateCw,
  Lock,
  MoveVertical,
  MoveHorizontal,
  Waves,
  ClipboardPaste,
  FileUp,
} from 'lucide-react';
import { Piece, MaterialType, EdgeBandingConfig, MATERIAL_LIBRARY, EDGEBANDING_PRESETS } from '@/lib/cutting/binpacking';
import { parsePieceRows, parsePiecesImport, type ParsePiecesImportResult } from '@/lib/pieces/import-parser';
import { PIECES_FILE_ACCEPT, readPiecesFile } from '@/lib/pieces/import-file';
import { piecesListCsv } from '@/lib/pieces/export-csv';
import { createFurnitureTemplatePieces, FURNITURE_TEMPLATES, type TemplateName } from '@/lib/pieces/templates';
import { ensureUniquePieceId, getResolvedPieceColor } from '@/lib/pieces/catalog';
import { nextHandleState, pieceHandleState } from '@/lib/pieces/handle-state';
import { withoutDoubts, type DoubtField } from '@/lib/vision/doubts';
import { parseDisplayInputToCanonical, formatDisplayValue, type DisplayUnit } from '@/lib/units';
import { useLocale } from '@/components/LocaleProvider';
import QuarterTurnIcon from './QuarterTurnIcon';
import { PieceRowMenu } from './PieceRowMenu';
import { EDGE_SIDE_KEYS, edgeBandingLabelKey, materialLabelKey, type EdgeSide } from '@/i18n/domain';

/**
 * The column layout the import parser recognises. It is a data format, not
 * copy: `parsePiecesImport` matches those exact header tokens, so it is shown
 * verbatim in every locale (the surrounding sentence is translated).
 */
const IMPORT_FORMAT_SPEC = 'Nom;Hauteur;Largeur;Quantité';
/** The figures of the placeholder example row; only the piece name is localized. */
const IMPORT_EXAMPLE_VALUES = '230;45,5;2';

/**
 * The « Modèles » button (furniture templates) and its panel. Hidden on
 * 2026-12-06 at the owner's request: their fixed sizes never match a real job,
 * and the button crowded the pieces toolbar. Set to true to bring both back;
 * the catalog stays in `src/lib/pieces/templates.ts`.
 */
const SHOW_FURNITURE_TEMPLATES = false;

/**
 * The pieces table on a phone (360px up to `sm`): number, name, dimensions,
 * quantity, edge banding, actions. Twelve equal tracks are ~20px each at that
 * width, which left no room for the edge-banding picker, so the five sized
 * tracks take exactly what their content needs and the name takes the rest.
 * The dimensions track follows the unit: "230.0 × 120.0" is 70px in 10px
 * JetBrains Mono, "2780.0 × 2080.0" is 82px (74px at 9px, see
 * `DIMENSIONS_FONT`). Below 360px the old twelve tracks stay, without the
 * picker. The actions track holds the swap and grain buttons (18px each), the
 * « ⋮ » button (20px, 4px apart) and two 2px gaps: 64px. The class names are
 * spelled out whole so Tailwind can find them.
 */
/**
 * A piece name is one line of text even though its field wraps on screen:
 * line breaks pasted into it become spaces (Enter is ignored in the field).
 */
export function oneLineName(value: string): string {
  return value.replace(/\s*[\r\n]+\s*/g, ' ');
}

const PIECES_GRID_PHONE: Record<DisplayUnit, string> = {
  cm: 'min-[360px]:grid-cols-[16px_minmax(0,1fr)_72px_24px_18px_64px]',
  mm: 'min-[360px]:grid-cols-[16px_minmax(0,1fr)_76px_24px_18px_64px] min-[390px]:grid-cols-[16px_minmax(0,1fr)_84px_24px_18px_64px]',
};

/**
 * The pieces table from `sm` up: number, name, dimensions, quantity, edges,
 * actions. The number, quantity, edges and actions tracks are fixed (a 28px
 * input holds three digits): the actions track holds its three buttons for
 * good (swap, grain or handle, and « ⋮ », whose menu carries duplicate,
 * colour and delete), so it is sized to them, not to a share of the row.
 * The name (1.5fr) and the dimensions (1fr, never under their floor) share
 * what is left, so the name gets the larger part at wide widths.
 * - sm and xl: 36px number, 32px quantity, 32px edges, 20/20px buttons, the
 *   24px « ⋮ » 4px apart and two 2px gaps = 72px; the gap is 6px
 *   (`sm:gap-1.5`, kept at xl by `xl:gap-1.5`);
 * - lg (1024 to 1279px, where the table sits in a 5/12 column and the row is
 *   only 336px wide at 1024): 24px number, 28px quantity, 28px edges, 18px
 *   buttons and a 20px « ⋮ », 64px, the phone geometry, 4px gaps;
 * - the dimensions floor follows the unit and the type size: at lg (10px
 *   mono) "230.0 × 120.0" is 70px and "2780.0 × 2080.0" is 82px, so 72px in
 *   cm and 84px in mm; at sm and xl (11px and 12px) it stays at 84px.
 * The class names are spelled out whole so Tailwind can find them.
 */
const PIECES_GRID_DESKTOP: Record<DisplayUnit, string> = {
  cm: 'sm:grid-cols-[36px_minmax(0,1.5fr)_minmax(84px,1fr)_32px_32px_72px] lg:grid-cols-[24px_minmax(0,1.5fr)_minmax(72px,1fr)_28px_28px_64px] xl:grid-cols-[36px_minmax(0,1.5fr)_minmax(84px,1fr)_32px_32px_72px]',
  mm: 'sm:grid-cols-[36px_minmax(0,1.5fr)_minmax(84px,1fr)_32px_32px_72px] lg:grid-cols-[24px_minmax(0,1.5fr)_minmax(84px,1fr)_28px_28px_64px] xl:grid-cols-[36px_minmax(0,1.5fr)_minmax(84px,1fr)_32px_32px_72px]',
};

/** Grid shared by the header, every row and the direct-entry line, so their
 *  columns stay aligned. Below 360px the twelve equal tracks stay, from 360px
 *  the phone template, from `sm` the desktop one. */
function piecesGridClass(unit: DisplayUnit): string {
  return `grid grid-cols-12 ${PIECES_GRID_PHONE[unit]} ${PIECES_GRID_DESKTOP[unit]} gap-1 sm:gap-1.5 lg:gap-1 xl:gap-1.5 px-2 sm:px-3`;
}

/** Type size of the two figures. Millimetres carry one more digit, so they
 *  stay at 9px until 390px, where their track widens. */
const DIMENSIONS_FONT: Record<DisplayUnit, string> = {
  cm: 'text-[9px] min-[360px]:text-[10px] sm:text-[11px] lg:text-[10px] xl:text-xs',
  mm: 'text-[9px] min-[390px]:text-[10px] sm:text-[11px] lg:text-[10px] xl:text-xs',
};

/** Spans of the cells that are wider than one track in the twelve-track grid
 *  below 360px; from 360px every cell is one track of its own template. */
const NAME_SPAN = 'col-span-2 min-[360px]:col-span-1';
const WIDE_SPAN = 'col-span-4 min-[360px]:col-span-1';

/** A value to check on the paper: yellow, apart from the orange of the brand and of the quantity, in both themes. */
const DOUBT_MARK = 'bg-yellow-300 text-slate-950 rounded ring-1 ring-yellow-500';

/** The two figures of a row. */
const dimensionClass = (doubtful: boolean) =>
  `flex-1 min-w-0 max-w-[4.5rem] text-end font-bold outline-none border-b border-dashed border-transparent hover:border-brand-400 focus:border-brand-400 px-0 py-0.5 tabular-nums cursor-text transition-colors ${
    doubtful ? DOUBT_MARK : 'bg-transparent text-slate-900 dark:text-white focus:bg-studio-field focus:rounded'
  }`;

const EDGE_SIDES: readonly EdgeSide[] = ['left', 'right', 'top', 'bottom'];

/** Amber stroke color for active edges, matching the brand accent used elsewhere for edge state. */
const EDGE_ACTIVE_STROKE = '#f59e0b';

/** Popover footprint (w-36 and its rendered height), used to place it before it paints. */
const EDGE_POPOVER_WIDTH = 144;
const EDGE_POPOVER_HEIGHT = 140;
const EDGE_POPOVER_GAP = 4;
const VIEWPORT_MARGIN = 8;

type EdgePopoverPosition = { top: number; left: number };

/**
 * Compact "piece from above" diagram: a row button that always reflects the
 * current edge state, and a popover with 4 clickable zones to toggle each
 * side. The square's left/right/top/bottom map to the piece's physical sides
 * (not the UI's logical start/end), so the diagram stays geometrically
 * correct in RTL — only the popover's own placement follows text direction.
 *
 * The popover is portalled to <body> with fixed positioning: the pieces list
 * scrolls inside a 340px box, which clipped an absolute popover on its last
 * rows. It opens upward when the space below the button is too short.
 */
function EdgePickerButton({
  name,
  edges,
  onToggle,
  doubtful = false,
  onOpen,
}: {
  name: string;
  edges: EdgeBandingConfig;
  onToggle: (side: EdgeSide) => void;
  /** In yellow: to check on the paper. */
  doubtful?: boolean;
  onOpen?: () => void;
}) {
  const { t, dir } = useLocale();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<EdgePopoverPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const place = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const r = trigger.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const fitsBelow = window.innerHeight - r.bottom >= EDGE_POPOVER_HEIGHT + EDGE_POPOVER_GAP + VIEWPORT_MARGIN;
      const top = fitsBelow
        ? r.bottom + EDGE_POPOVER_GAP
        : Math.max(VIEWPORT_MARGIN, r.top - EDGE_POPOVER_GAP - EDGE_POPOVER_HEIGHT);
      const centered = r.left + r.width / 2 - EDGE_POPOVER_WIDTH / 2;
      const left = Math.min(Math.max(VIEWPORT_MARGIN, centered), viewportWidth - EDGE_POPOVER_WIDTH - VIEWPORT_MARGIN);
      setPosition({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    // Capture phase: the pieces list scrolls on its own, not only the window.
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      // The popover lives in a portal, outside the trigger's subtree, so both
      // are checked: a click on an edge zone must not count as outside.
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeCount = EDGE_SIDES.filter((side) => edges[side]).length;
  // Orange lines do not show on the yellow of a value to check.
  const stroke = doubtful ? '#020617' : EDGE_ACTIVE_STROKE;

  const zoneClass = (active: boolean) =>
    `absolute rounded-sm transition-colors ${active ? 'bg-brand-400' : 'bg-transparent hover:bg-studio-border'}`;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-testid="edge-picker-btn"
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${t('pieces.edge.pickerAria', { name, count: activeCount })}${doubtful ? `. ${t('pieces.doubts.mark')}` : ''}`}
        title={doubtful ? t('pieces.doubts.mark') : undefined}
        data-doubt={doubtful ? 'edges' : undefined}
        className={`w-[18px] h-[18px] sm:w-6 sm:h-6 flex items-center justify-center transition-colors ${doubtful ? DOUBT_MARK : 'rounded hover:bg-studio-border'}`}
      >
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <rect
            x="3"
            y="3"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="2 2"
            className="text-slate-400 dark:text-slate-500"
          />
          {edges.top && <line x1="3" y1="3" x2="17" y2="3" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />}
          {edges.right && <line x1="17" y1="3" x2="17" y2="17" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />}
          {edges.bottom && <line x1="3" y1="17" x2="17" y2="17" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />}
          {edges.left && <line x1="3" y1="3" x2="3" y2="17" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />}
        </svg>
      </button>

      {open && position && createPortal(
        <div
          ref={popoverRef}
          data-testid="edge-picker-popover"
          role="dialog"
          dir={dir}
          aria-label={t('pieces.edge.pickerTitle', { name })}
          style={{ top: position.top, left: position.left, width: EDGE_POPOVER_WIDTH }}
          className="fixed z-[100] rounded-lg border border-studio-border bg-studio-panel shadow-lg p-2.5"
        >
          <p className="text-[10px] font-semibold text-slate-700 dark:text-slate-200 truncate mb-2" dir="auto">
            {t('pieces.edge.pickerTitle', { name })}
          </p>
          <div className="relative mx-auto" style={{ width: 68, height: 68 }}>
            <div className="absolute inset-3 border border-dashed border-slate-400 dark:border-slate-600 rounded-sm pointer-events-none" />
            <button
              type="button"
              onClick={() => onToggle('top')}
              title={t('pieces.edge.title', { side: t(EDGE_SIDE_KEYS.top.label) })}
              aria-label={t('pieces.edge.title', { side: t(EDGE_SIDE_KEYS.top.label) })}
              className={`${zoneClass(!!edges.top)} left-3 right-3 top-0 h-3`}
            />
            <button
              type="button"
              onClick={() => onToggle('bottom')}
              title={t('pieces.edge.title', { side: t(EDGE_SIDE_KEYS.bottom.label) })}
              aria-label={t('pieces.edge.title', { side: t(EDGE_SIDE_KEYS.bottom.label) })}
              className={`${zoneClass(!!edges.bottom)} left-3 right-3 bottom-0 h-3`}
            />
            <button
              type="button"
              onClick={() => onToggle('left')}
              title={t('pieces.edge.title', { side: t(EDGE_SIDE_KEYS.left.label) })}
              aria-label={t('pieces.edge.title', { side: t(EDGE_SIDE_KEYS.left.label) })}
              className={`${zoneClass(!!edges.left)} top-3 bottom-3 left-0 w-3`}
            />
            <button
              type="button"
              onClick={() => onToggle('right')}
              title={t('pieces.edge.title', { side: t(EDGE_SIDE_KEYS.right.label) })}
              aria-label={t('pieces.edge.title', { side: t(EDGE_SIDE_KEYS.right.label) })}
              className={`${zoneClass(!!edges.right)} top-3 bottom-3 right-0 w-3`}
            />
          </div>
          <div className="flex justify-center gap-2 mt-2 font-mono text-[9px] text-slate-500 dark:text-slate-400">
            {EDGE_SIDES.map((side) => (
              <span key={side} className={edges[side] ? 'text-brand-400 font-bold' : ''}>
                {t(EDGE_SIDE_KEYS[side].short)}
              </span>
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

interface PiecesManagerProps {
  pieces: Piece[];
  onUpdatePieces: (pieces: Piece[]) => void;
  defaultMaterial: MaterialType;
  /** Project-wide display unit (cm or mm). Domain state (`pieces`) always stays canonical cm. */
  displayUnit: DisplayUnit;
  showMaterialCol?: boolean;
  disabled?: boolean;
  /** Marks each piece read from a photo with its sheet (F1–F4): only useful once a project has several. */
  showScanMarks?: boolean;
  /** The panel has grain: a piece left unset keeps its first measure along it (shown as vertical). */
  panelHasGrain?: boolean;
  /**
   * The global « Respect du fil » switch is on: the calculation never turns a
   * piece, so a piece without a handle is never shown as free.
   */
  grainLocked?: boolean;
  /**
   * A handle panel (J) in 2D: the grain button of each row becomes the handle
   * button (with a handle, without it and fixed, without it and free). On any
   * other panel the row keeps its grain button.
   */
  handlePanel?: boolean;
  /**
   * « Voir sur le plan »: the ids of the lines with at least one copy on the
   * 2D plan on screen (src/lib/plan-locate.ts). Only their « ⋮ » menu offers
   * the item, and only when `onLocatePiece` is given too.
   */
  locatablePieceIds?: ReadonlySet<string>;
  /** The line located on the plan right now: its row is tinted amber and scrolled into the list's view. */
  locatedPieceId?: string | null;
  /** « Voir sur le plan » on a row: the atelier shows where its copies sit on the plan. */
  onLocatePiece?: (id: string) => void;
}

type ActivePanel = 'quick-add' | 'import' | 'file' | 'template' | null;
type FeedbackTone = 'success' | 'warning';

interface PieceDraft {
  id?: string;
  name?: string;
  height: number;
  width: number;
  quantity?: number;
  material?: MaterialType | null;
  edges?: EdgeBandingConfig;
  rotatable?: boolean;
  color?: string;
}

const MATERIAL_COLORS: Record<string, string> = {};
for (const material of MATERIAL_LIBRARY) {
  MATERIAL_COLORS[material.type] = `${material.bgClass} ${material.color} ${material.borderClass}`;
}

function getFeedbackClasses(tone: FeedbackTone): string {
  return tone === 'success'
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
}

/** Rounds an already-canonical cm value to the same 0.1 cm precision used everywhere else. */
function roundCanonical(valueCm: number): number {
  return Math.round(valueCm * 10) / 10;
}

export const PiecesManager: React.FC<PiecesManagerProps> = ({
  pieces,
  onUpdatePieces,
  defaultMaterial,
  displayUnit,
  disabled = false,
  showScanMarks = false,
  panelHasGrain = false,
  grainLocked = false,
  handlePanel = false,
  locatablePieceIds,
  locatedPieceId = null,
  onLocatePiece,
}) => {
  const { t, tn } = useLocale();
  /** The grain the plan applies to a piece (src/lib/cutting/binpacking.ts, effectivePieceGrain). */
  const shownGrain = (piece: Piece): 'none' | 'vertical' | 'horizontal' =>
    piece.grain === 'vertical' || piece.grain === 'horizontal' || piece.grain === 'none'
      ? piece.grain
      : panelHasGrain ? 'vertical' : 'none';
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  /**
   * In-flight text for the numeric row fields, keyed `<pieceId>:<field>`.
   *
   * These inputs are controlled by the committed piece, so every keystroke used
   * to be validated and immediately echoed back: clearing a quantity fired
   * `parseInt('') || 1` and re-rendered a `1`, which made "change 1 to 2"
   * impossible without selecting the digit first, and typing over a dimension
   * produced "1.02" instead of "12". The draft holds whatever the artisan is
   * typing — including the empty string mid-edit — while a value that parses is
   * still committed on the spot, so nothing downstream waits for a blur.
   * Dropping the draft on blur re-syncs the field with what was stored.
   */
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, string>>({});
  const [newEdgeColor, setNewEdgeColor] = useState('none');
  const [feedback, setFeedback] = useState<{ tone: FeedbackTone; text: string } | null>(null);
  const [importText, setImportText] = useState('');
  const [importUnit, setImportUnit] = useState<DisplayUnit>(displayUnit);
  const [readingFile, setReadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateName>('Meuble TV');
  const listRef = useRef<HTMLDivElement>(null);
  /** The row whose « ⋮ » menu is open: one at a time, opening another closes it. */
  const [menuOpenFor, setMenuOpenFor] = useState<string | null>(null);
  /** The toolbar's « Importer ▾ » menu: paste from Excel, or open a file. */
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const importMenuRef = useRef<HTMLDivElement>(null);
  const importTriggerRef = useRef<HTMLButtonElement>(null);
  // Rows turning disabled (a run starts) take the open menus with them.
  useEffect(() => {
    if (disabled) setMenuOpenFor(null);
  }, [disabled]);
  useEffect(() => {
    if (disabled) setImportMenuOpen(false);
  }, [disabled]);
  useEffect(() => {
    if (!importMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!importMenuRef.current?.contains(event.target as Node)) setImportMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setImportMenuOpen(false);
        importTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [importMenuOpen]);

  // A piece located from the plan: its row comes into view inside the list's
  // own scroll box. Measured with rects and scrolled on the list alone, like
  // the sheet tabs: scrollIntoView would move the page too.
  useEffect(() => {
    const list = listRef.current;
    if (!list || !locatedPieceId) return;
    const row = Array.from(list.querySelectorAll<HTMLElement>('[data-testid="piece-row"]')).find(
      (element) => element.dataset.pieceId === locatedPieceId
    );
    if (!row) return;
    const listBox = list.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (rowBox.top < listBox.top) list.scrollBy({ top: rowBox.top - listBox.top, behavior });
    else if (rowBox.bottom > listBox.bottom) list.scrollBy({ top: rowBox.bottom - listBox.bottom, behavior });
  }, [locatedPieceId]);

  const [newHeight, setNewHeight] = useState<string>('');
  const [newWidth, setNewWidth] = useState<string>('');
  const [newQty, setNewQty] = useState<string>('1');
  const [newReference, setNewReference] = useState<string>('');
  const [newColor, setNewColor] = useState<string>(getResolvedPieceColor({ name: 'Nouvelle pièce', height: 1, width: 1, quantity: 1 }));
  const [newEdges, setNewEdges] = useState<EdgeBandingConfig>({ left: false, right: false, top: false, bottom: false });

  // The format spec stays monospace inside a translated sentence, so the copy
  // is rendered around its {format} token instead of being interpolated flat.
  const [formatHintBefore, formatHintAfter = ''] = t('pieces.import.formatHint').split('{format}');
  const [fileHintBefore, fileHintAfter = ''] = t('pieces.file.hint').split('{format}');

  // Header row + one worked example. The separators and figures are the format
  // the parser reads; only the sample piece name follows the artisan's locale.
  const importPlaceholder = `${IMPORT_FORMAT_SPEC}\n${t('pieces.import.exampleName')};${IMPORT_EXAMPLE_VALUES}`;

  const { totalQty, filteredList } = React.useMemo(() => {
    const list = pieces.filter((piece) =>
      searchQuery === '' ||
      (piece.name && piece.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      `${piece.height}x${piece.width}`.includes(searchQuery) ||
      `${piece.width}x${piece.height}`.includes(searchQuery)
    );
    return { totalQty: list.reduce((sum, piece) => sum + (piece.quantity || 1), 0), filteredList: list };
  }, [pieces, searchQuery]);

  const appendPieces = (drafts: PieceDraft[], successText: string, warningText?: string) => {
    if (drafts.length === 0) {
      setFeedback({ tone: 'warning', text: warningText || t('pieces.feedback.noneValid') });
      return;
    }

    const existingIds = new Set(pieces.map((piece) => piece.id).filter((id): id is string => Boolean(id)));
    const nextPieces = drafts.map((draft, index) => {
      const baseId = draft.id || `piece_${pieces.length + index + 1}`;
      const id = ensureUniquePieceId(existingIds, baseId);
      existingIds.add(id);
      return {
        id,
        name: draft.name?.trim() || t('pieces.defaultName', { index: pieces.length + index + 1 }),
        height: Math.round(draft.height * 10) / 10,
        width: Math.round(draft.width * 10) / 10,
        quantity: Math.max(1, Math.round(draft.quantity || 1)),
        material: (draft.material || defaultMaterial) as MaterialType,
        edges: { left: false, right: false, top: false, bottom: false, ...draft.edges },
        rotatable: draft.rotatable !== false,
        color: getResolvedPieceColor({
          color: draft.color,
          id,
          name: draft.name,
          height: draft.height,
          width: draft.width,
          quantity: draft.quantity,
          index: pieces.length + index,
        }),
      } satisfies Piece;
    });

    onUpdatePieces([...pieces, ...nextPieces]);
    setFeedback({ tone: 'success', text: successText });
  };

  const resetQuickAdd = () => {
    setNewHeight('');
    setNewWidth('');
    setNewReference('');
    setNewQty('1');
    setNewEdgeColor('none');
    setNewEdges({ left: false, right: false, top: false, bottom: false });
    setNewColor(getResolvedPieceColor({ name: 'Nouvelle pièce', height: 1, width: 1, quantity: 1, index: pieces.length + 1 }));
  };

  const handleAddPieceQuick = (event: React.FormEvent) => {
    event.preventDefault();
    submitQuickAdd();
  };

  /**
   * Shared by the quick-add panel and the inline row at the foot of the table,
   * so both paths validate, append and report identically.
   */
  const submitQuickAdd = () => {
    // parseDisplayInputToCanonical never throws: it returns null for empty,
    // non-numeric or non-finite text (including "1e400"/"Infinity"), so a
    // pasted garbage value is rejected here instead of reaching
    // `toCanonicalCm` (which would throw) or silently corrupting the new
    // piece's canonical dimensions.
    const height = parseDisplayInputToCanonical(newHeight, displayUnit);
    const width = parseDisplayInputToCanonical(newWidth, displayUnit);
    const quantity = parseInt(newQty, 10) || 1;

    if (height === null || width === null || height <= 0 || width <= 0) {
      setFeedback({ tone: 'warning', text: t('pieces.feedback.invalidDimensions', { unit: displayUnit }) });
      return;
    }

    appendPieces([
      {
        name: newReference.trim() || t('pieces.defaultName', { index: pieces.length + 1 }),
        height: roundCanonical(height),
        width: roundCanonical(width),
        quantity,
        material: defaultMaterial,
        edges: { ...newEdges, color: newEdgeColor },
        rotatable: true,
        color: newColor,
      },
    ], t('pieces.feedback.addedOne'), t('pieces.feedback.addedNone'));
    resetQuickAdd();
    setActivePanel(null);
  };

  /**
   * Adds what a paste or a file gave and reports it. The parser reports
   * counts; the sentence around them is built here so it follows the artisan's
   * locale (and its plural rules) instead of the parser's French wording.
   */
  const applyImport = (result: ParsePiecesImportResult): boolean => {
    const summary = t('pieces.import.summary', {
      imported: tn('pieces.import.importedCount', result.importedPieces.length),
      ignored: tn('pieces.import.ignoredCount', result.ignoredLines),
    });
    appendPieces(result.importedPieces, summary, summary);
    return result.importedPieces.length > 0;
  };

  const handleImportSubmit = () => {
    const imported = applyImport(
      parsePiecesImport({
        input: importText,
        defaultMaterial,
        unit: importUnit,
        defaultName: (index) => t('pieces.defaultName', { index }),
      })
    );
    if (imported) {
      setImportText('');
      setActivePanel(null);
    }
  };

  const handleFileChosen = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    // Cleared at once, so choosing the same file again (after fixing it) fires again.
    input.value = '';
    if (!file) return;
    setReadingFile(true);
    setFeedback(null);
    try {
      const read = await readPiecesFile(file);
      if (!read.ok) {
        setFeedback({ tone: 'warning', text: t(`pieces.file.errors.${read.error}`) });
        return;
      }
      const imported = applyImport(
        parsePieceRows({
          rows: read.rows,
          defaultMaterial,
          unit: importUnit,
          defaultName: (index) => t('pieces.defaultName', { index }),
        })
      );
      if (imported) setActivePanel(null);
    } finally {
      setReadingFile(false);
    }
  };

  const handleTemplateAppend = () => {
    const templatePieces = createFurnitureTemplatePieces(selectedTemplate, defaultMaterial);
    appendPieces(
      templatePieces,
      // `selectedTemplate` is the stable template value and is never translated.
      tn('pieces.template.added', templatePieces.length, { template: selectedTemplate }),
      t('pieces.template.empty')
    );
    if (templatePieces.length > 0) {
      setActivePanel(null);
    }
  };

  const draftKey = (id: string, field: 'height' | 'width' | 'quantity') => `${id}:${field}`;

  const setDraft = (id: string, field: 'height' | 'width' | 'quantity', value: string) =>
    setFieldDrafts((current) => ({ ...current, [draftKey(id, field)]: value }));

  /** Drops the in-flight text so the field falls back to the stored value. */
  const clearDraft = (id: string, field: 'height' | 'width' | 'quantity') =>
    setFieldDrafts((current) => {
      if (!(draftKey(id, field) in current)) return current;
      const next = { ...current };
      delete next[draftKey(id, field)];
      return next;
    });

  const handleUpdate = (
    id: string,
    field: keyof Piece,
    value: string | number | boolean | EdgeBandingConfig | null,
  ) => {
    const updated = pieces.map((piece, index) => {
      if (piece.id !== id) return piece;

      // `value` for `height`/`width` arrives already converted to the
      // canonical cm domain by the caller (via `parseDisplayInputToCanonical`,
      // see the H/L inputs below) — this function never guesses a unit from
      // magnitude, it only ever stores what it's given.
      // A value being corrected stays yellow until its field is left (`checked`).
      const nextPiece = { ...piece, [field]: value } as Piece;
      if (field !== 'color') {
        nextPiece.color = getResolvedPieceColor({
          color: nextPiece.color,
          id: nextPiece.id,
          name: nextPiece.name,
          height: nextPiece.height,
          width: nextPiece.width,
          quantity: nextPiece.quantity,
          index,
        });
      }
      return nextPiece;
    });
    onUpdatePieces(updated);
  };

  const doubtCount = pieces.reduce((sum, piece) => sum + (piece.doubts?.length ?? 0), 0);

  /** The artisan has looked at these values, corrected or not: no longer yellow. Without a piece, all of them. */
  const checked = (id?: string, field?: DoubtField) => {
    const updated = pieces.map((piece) => (id === undefined || piece.id === id ? withoutDoubts(piece, field && [field]) : piece));
    if (updated.some((piece, index) => piece !== pieces[index])) onUpdatePieces(updated);
  };

  /** The two sizes change places, and so do their doubts. */
  const swappedDoubts = (piece: Piece): Pick<Piece, 'doubts'> =>
    piece.doubts ? { doubts: piece.doubts.map((field) => (field === 'height' ? 'width' : field === 'width' ? 'height' : field)) } : {};

  /** Swaps height and width for one piece. Also locks the piece's orientation
   *  (per-piece grain lock): the packer may rotate a rotatable piece back to
   *  its fitter orientation, which made the swap look ignored. Swapping
   *  expresses the intent to FIX the new orientation, so it must stick. */
  const handleSwapDimensions = (id: string) => {
    const updated = pieces.map((piece, index) => {
      if (piece.id !== id) return piece;
      const nextPiece = { ...piece, ...swappedDoubts(piece), height: piece.width, width: piece.height, grainDirection: true } as Piece;
      nextPiece.color = getResolvedPieceColor({
        color: nextPiece.color,
        id: nextPiece.id,
        name: nextPiece.name,
        height: nextPiece.height,
        width: nextPiece.width,
        quantity: nextPiece.quantity,
        index,
      });
      return nextPiece;
    });
    onUpdatePieces(updated);
  };

  /** Swaps height and width for every piece at once (or only the selected
      ones when a selection is active — "tout" follows the current view).
      Orientation is locked the same way as the per-piece swap. */
  const handleSwapAll = () => {
    const hasSelection = selectedIds.size > 0;
    const updated = pieces.map((piece, index) => {
      if (hasSelection && !selectedIds.has(piece.id || '')) return piece;
      const nextPiece = { ...piece, ...swappedDoubts(piece), height: piece.width, width: piece.height, grainDirection: true } as Piece;
      nextPiece.color = getResolvedPieceColor({
        color: nextPiece.color,
        id: nextPiece.id,
        name: nextPiece.name,
        height: nextPiece.height,
        width: nextPiece.width,
        quantity: nextPiece.quantity,
        index,
      });
      return nextPiece;
    });
    onUpdatePieces(updated);
  };

  /** Cycles a piece's grain (ramage) constraint, from what the row shows:
   *  none -> vertical -> horizontal -> none. Locks orientation while
   *  constrained so the packer cannot rotate the grain away from the sheet
   *  direction. On a grained panel an unset piece shows vertical, so the
   *  first click turns it horizontal. */
  const handleCycleGrain = (id: string) => {
    const next = (current: 'none' | 'vertical' | 'horizontal'): 'none' | 'vertical' | 'horizontal' =>
      current === 'vertical' ? 'horizontal' : current === 'horizontal' ? 'none' : 'vertical';
    const updated = pieces.map((piece) => {
      if (piece.id !== id) return piece;
      const grain = next(shownGrain(piece));
      return {
        ...piece,
        grain,
        // Keep the chosen orientation fixed while a grain constraint is active.
        grainDirection: grain !== 'none' ? true : piece.grainDirection,
      } as Piece;
    });
    onUpdatePieces(updated);
  };

  /** Goes to the next handle state of a piece on a J panel: with a handle ->
   *  without it, fixed -> without it, free -> with a handle (see
   *  src/lib/pieces/handle-state.ts). */
  const handleCycleHandle = (id: string) => {
    onUpdatePieces(pieces.map((piece) => (piece.id === id ? nextHandleState(piece, panelHasGrain, grainLocked) : piece)));
  };

  const handleToggleEdge = (id: string, side: 'left' | 'right' | 'top' | 'bottom') => {
    const updated = pieces.map((piece) => {
      if (piece.id !== id) return piece;
      const currentEdges = piece.edges || {};
      return { ...piece, edges: { ...currentEdges, [side]: !currentEdges[side] } };
    });
    onUpdatePieces(updated);
  };

  /** Inserts a copy of a piece right after it: same id-generation path as
   *  `appendPieces` (`ensureUniquePieceId`) and the same state setter, but the
   *  copy keeps every field (name, dimensions, edges, color, grain, rotation)
   *  exactly as-is rather than renormalizing them. */
  const handleDuplicate = (id: string) => {
    const sourceIndex = pieces.findIndex((piece) => piece.id === id);
    if (sourceIndex === -1) return;
    const source = pieces[sourceIndex];
    const existingIds = new Set(pieces.map((piece) => piece.id).filter((pid): pid is string => Boolean(pid)));
    const duplicateId = ensureUniquePieceId(existingIds, source.id || `piece_${pieces.length + 1}`);
    const duplicate: Piece = { ...source, id: duplicateId, edges: { ...source.edges } };
    const next = [...pieces];
    next.splice(sourceIndex + 1, 0, duplicate);
    onUpdatePieces(next);
  };

  const handleRemove = (id: string) => {
    onUpdatePieces(pieces.filter((piece) => piece.id !== id));
    selectedIds.delete(id);
    setSelectedIds(new Set(selectedIds));
  };

  const handleToggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  // Counted on the list as it is: a deleted piece's id may linger in the set.
  const selectedCount = pieces.filter((piece) => selectedIds.has(piece.id || '')).length;
  const allSelected = filteredList.length > 0 && filteredList.every((piece) => selectedIds.has(piece.id || ''));

  /** The header box: ticks every piece the filter shows, or unticks them all. */
  const handleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredList.map((piece) => piece.id || '')));
    }
  };

  /** An entry of the « Importer ▾ » menu opens its panel, in the project's unit. */
  const openImportPanel = (panel: 'import' | 'file') => {
    setImportUnit(displayUnit);
    setActivePanel(panel);
    setImportMenuOpen(false);
  };

  const handleDeleteSelected = () => {
    onUpdatePieces(pieces.filter((piece) => !selectedIds.has(piece.id || '')));
    setSelectedIds(new Set());
  };

  const handleExportCsv = () => {
    // Only the header row follows the locale — it is the one line a human
    // reads. Every data row below stays canonical (index, cm/mm figures, the
    // stored piece name, the hex color, the material code, 1/0 per banded
    // side), so the exported content means the same thing in every language,
    // and the file opens again with « Importer un fichier ».
    const csv = piecesListCsv(pieces, displayUnit, t('pieces.exportCsvHeader', { unit: displayUnit }));
    // UTF-8 BOM so Excel opens accents and Arabic names correctly.
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `qatlia_debit_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-0">
      {/* Two rows at every width, because the card is narrow on a phone and
          on a laptop (a 5/12 column at lg): find, then act. Ticked pieces turn
          the second row into a bar that says how many the actions touch. */}
      <div data-testid="pieces-toolbar" className="px-1 py-2 space-y-1.5">
        {/* Row 1: the search, with the counter inside the field, on a phone too. */}
        <label
          data-testid="pieces-search"
          className="flex items-center gap-1.5 w-full rounded-lg bg-studio-field border border-studio-border ps-2.5 pe-2 focus-within:border-brand-500/60 transition-colors"
        >
          <Search className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          <input
            type="text"
            placeholder={t('pieces.filterPlaceholder')}
            aria-label={t('pieces.filterAria')}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="flex-1 min-w-0 py-1.5 bg-transparent text-slate-800 dark:text-slate-200 placeholder-slate-500 text-xs outline-none"
          />
          <span className="shrink-0 whitespace-nowrap text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {t('pieces.counts', { qty: totalQty, rows: tn('pieces.rowCount', filteredList.length) })}
          </span>
        </label>

        {/* Row 2: import on the start side, the list actions on the end side. */}
        <div data-testid="pieces-actions" className="flex items-center gap-1.5 min-h-[34px]">
          {selectedCount === 0 ? (
            <>
              <div ref={importMenuRef} className="relative shrink-0">
                {/* Compact chip: rest state bg-studio-field / hover bg-studio-border, active state gets the brand tint. */}
                <button
                  ref={importTriggerRef}
                  type="button"
                  onClick={() => setImportMenuOpen((open) => !open)}
                  disabled={disabled}
                  aria-haspopup="menu"
                  aria-expanded={importMenuOpen}
                  aria-label={t('pieces.importMenuAria')}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-30 ${
                    importMenuOpen || activePanel === 'import' || activePanel === 'file'
                      ? 'bg-brand-400/10 text-brand-500 border border-brand-500/40'
                      : 'bg-studio-field hover:bg-studio-border text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('pieces.importMenu')}
                  <ChevronDown className="w-3 h-3 opacity-70" aria-hidden="true" />
                </button>
                {importMenuOpen && (
                  <div
                    role="menu"
                    aria-label={t('pieces.importMenuAria')}
                    className="absolute top-full start-0 mt-1.5 z-30 w-64 max-w-[calc(100vw-3rem)] rounded-xl border border-studio-border bg-studio-panel p-1 shadow-xl shadow-black/10 dark:shadow-black/40"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openImportPanel('import')}
                      className="flex w-full min-h-[44px] items-start gap-2.5 rounded-lg px-2.5 py-2 text-start hover:bg-studio-field focus-visible:bg-studio-field outline-none transition-colors"
                    >
                      <ClipboardPaste className="w-4 h-4 mt-0.5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{t('pieces.pasteExcel')}</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">{t('pieces.importPasteHint')}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openImportPanel('file')}
                      className="flex w-full min-h-[44px] items-start gap-2.5 rounded-lg px-2.5 py-2 text-start hover:bg-studio-field focus-visible:bg-studio-field outline-none transition-colors"
                    >
                      <FileUp className="w-4 h-4 mt-0.5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{t('pieces.file.open')}</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">{t('pieces.importFileHint')}</span>
                      </span>
                    </button>
                  </div>
                )}
              </div>
              {SHOW_FURNITURE_TEMPLATES && (
                <button
                  type="button"
                  onClick={() => setActivePanel(activePanel === 'template' ? null : 'template')}
                  disabled={disabled}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    activePanel === 'template'
                      ? 'bg-brand-400/10 text-brand-500 border border-brand-500/40'
                      : 'bg-studio-field hover:bg-studio-border text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Library className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('pieces.templates')}
                </button>
              )}

              <div className="ms-auto flex items-center gap-1.5">
                {/* Swap H<->W for all pieces at once; a selection has its own bar. */}
                <button
                  type="button"
                  onClick={handleSwapAll}
                  disabled={pieces.length === 0}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-studio-field hover:bg-studio-border text-slate-600 dark:text-slate-300 text-xs font-bold transition-colors disabled:opacity-30 whitespace-nowrap shrink-0"
                  title={t('pieces.swapAllTitle')}
                  aria-label={t('pieces.swapAllAria')}
                >
                  <QuarterTurnIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('pieces.swapAll')}
                </button>

                {/* The word shows where the row has room: hidden on a phone
                    and in the narrow lg column, the aria-label stays. */}
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={pieces.length === 0}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-studio-field hover:bg-studio-border text-slate-600 dark:text-slate-300 text-xs font-bold transition-colors disabled:opacity-30 whitespace-nowrap shrink-0"
                  title={t('pieces.exportCsv')}
                  aria-label={t('pieces.exportCsv')}
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline lg:hidden xl:inline">{t('pieces.exportShort')}</span>
                </button>
              </div>
            </>
          ) : (
            <div
              data-testid="pieces-selection-bar"
              className="flex items-center gap-1.5 w-full rounded-lg bg-brand-400/10 border border-brand-500/40 p-0.5"
            >
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                aria-label={t('pieces.clearSelectionAria')}
                title={t('pieces.clearSelectionAria')}
                className="w-7 h-7 shrink-0 flex items-center justify-center rounded-md text-slate-600 dark:text-slate-300 hover:bg-studio-border transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
              <span aria-live="polite" className="flex-1 min-w-0 truncate text-xs font-black text-brand-500">
                {tn('pieces.selection.count', selectedCount)}
              </span>
              <button
                type="button"
                onClick={handleSwapAll}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-studio-field hover:bg-studio-border text-slate-600 dark:text-slate-300 text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <QuarterTurnIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {t('pieces.swapSelected')}
              </button>
              <button
                type="button"
                onClick={handleDeleteSelected}
                aria-label={t('pieces.deleteSelectedAria')}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline lg:hidden xl:inline">{t('pieces.deleteSelected')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {activePanel && (
        <div className="px-1 pb-2">
          <div className="rounded-lg border border-studio-border bg-studio-field p-3 space-y-3">
            {activePanel === 'import' && (
              <>
                <div className="space-y-1">
                  <label htmlFor="pieces-import-textarea" className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {t('pieces.import.label')}
                  </label>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {/* Rendered around {format} so the column spec keeps its monospace styling. */}
                    {formatHintBefore}
                    <span dir="ltr" className="font-mono">{IMPORT_FORMAT_SPEC}</span>
                    {formatHintAfter}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="pieces-import-unit" className="text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                    {t('pieces.import.unitLabel')}
                  </label>
                  <select
                    id="pieces-import-unit"
                    value={importUnit}
                    onChange={(event) => setImportUnit(event.target.value as DisplayUnit)}
                    aria-label={t('pieces.import.unitLabel')}
                    className="px-2 py-1 rounded-lg bg-studio-field border border-studio-border text-[11px] font-semibold text-slate-800 dark:text-slate-200 outline-none focus:border-brand-500/40 [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-slate-900 dark:[&>option]:text-slate-100"
                  >
                    {/* cm/mm are the canonical unit values, never translated. */}
                    <option value="cm">cm</option>
                    <option value="mm">mm</option>
                  </select>
                </div>
                <textarea
                  id="pieces-import-textarea"
                  rows={5}
                  dir="ltr"
                  value={importText}
                  onChange={(event) => setImportText(event.target.value)}
                  placeholder={importPlaceholder}
                  className="w-full rounded-lg border border-studio-border bg-studio-panel px-3 py-2 font-mono text-xs text-slate-900 dark:text-white outline-none focus:border-brand-500/40 resize-y"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleImportSubmit}
                    disabled={disabled}
                    className="px-3 py-2 rounded-lg bg-brand-400 hover:bg-brand-500 text-slate-950 text-xs font-bold transition-all disabled:opacity-30"
                  >
                    {t('pieces.import.submit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel(null)}
                    className="px-3 py-2 rounded-lg border border-studio-border text-xs font-semibold text-slate-600 dark:text-slate-400"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            )}

            {activePanel === 'file' && (
              <>
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">{t('pieces.file.label')}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {/* Same column spec as the paste panel, in monospace inside the translated sentence. */}
                    {fileHintBefore}
                    <span dir="ltr" className="font-mono">{IMPORT_FORMAT_SPEC}</span>
                    {fileHintAfter}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="pieces-file-unit" className="text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                    {t('pieces.file.unitLabel')}
                  </label>
                  <select
                    id="pieces-file-unit"
                    value={importUnit}
                    onChange={(event) => setImportUnit(event.target.value as DisplayUnit)}
                    className="px-2 py-1 rounded-lg bg-studio-field border border-studio-border text-[11px] font-semibold text-slate-800 dark:text-slate-200 outline-none focus:border-brand-500/40 [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-slate-900 dark:[&>option]:text-slate-100"
                  >
                    {/* cm/mm are the canonical unit values, never translated. */}
                    <option value="cm">cm</option>
                    <option value="mm">mm</option>
                  </select>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={PIECES_FILE_ACCEPT}
                  onChange={handleFileChosen}
                  className="hidden"
                  tabIndex={-1}
                  aria-hidden="true"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled || readingFile}
                    aria-busy={readingFile}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-400 hover:bg-brand-500 text-slate-950 text-xs font-bold transition-all disabled:opacity-30"
                  >
                    <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                    {readingFile ? t('pieces.file.reading') : t('pieces.file.choose')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel(null)}
                    className="px-3 py-2 rounded-lg border border-studio-border text-xs font-semibold text-slate-600 dark:text-slate-400"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            )}

            {SHOW_FURNITURE_TEMPLATES && activePanel === 'template' && (
              <>
                <div className="space-y-1">
                  <label htmlFor="pieces-template-select" className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {t('pieces.template.label')}
                  </label>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">{t('pieces.template.hint')}</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    id="pieces-template-select"
                    value={selectedTemplate}
                    onChange={(event) => setSelectedTemplate(event.target.value as TemplateName)}
                    className="flex-1 rounded-lg border border-studio-border bg-studio-panel px-3 py-2 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-brand-500/40 [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-slate-900 dark:[&>option]:text-slate-100"
                  >
                    {/* The option value is the stable template name; only the piece-count suffix is localized. */}
                    {FURNITURE_TEMPLATES.map((template) => (
                      <option key={template.name} value={template.name}>
                        {t('pieces.template.option', { name: template.name, count: template.pieceCount })}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleTemplateAppend}
                    disabled={disabled}
                    className="px-3 py-2 rounded-lg bg-brand-400 hover:bg-brand-500 text-slate-950 text-xs font-bold transition-all disabled:opacity-30"
                  >
                    {t('common.add')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel(null)}
                    className="px-3 py-2 rounded-lg border border-studio-border text-xs font-semibold text-slate-600 dark:text-slate-400"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {feedback && (
        <div className="px-1 pb-2">
          <p aria-live="polite" className={`rounded-lg border px-3 py-2 text-[11px] font-medium ${getFeedbackClasses(feedback.tone)}`}>
            {feedback.text}
          </p>
        </div>
      )}

      {doubtCount > 0 && (
        <div data-testid="pieces-doubts" className="flex items-center gap-2 px-2 sm:px-3 pb-2 text-[11px] font-medium text-slate-700 dark:text-slate-200">
          <span className="shrink-0 w-3 h-3 rounded-sm bg-yellow-300 ring-1 ring-yellow-500" aria-hidden="true" />
          <p className="flex-1 min-w-0">{tn('pieces.doubts.count', doubtCount)}</p>
          <button
            type="button"
            data-testid="pieces-doubts-done"
            onClick={() => checked()}
            className="shrink-0 px-2 py-1 rounded-lg border border-studio-border font-semibold hover:bg-studio-field transition-colors"
          >
            {t('pieces.doubts.done')}
          </button>
        </div>
      )}

      {/* Mobile reclaims 30px of horizontal budget over the sm+ layout — a
          narrower gutter and gap. The three grids (header, row, direct entry)
          take the SAME class from `piecesGridClass` so the columns stay
          aligned. */}
      <div className={`${piecesGridClass(displayUnit)} py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-studio-border`}>
        {/* « Tout » of the old toolbar: the select-all box above the rows' own. */}
        <div className="col-span-1 flex items-center justify-end pe-1">
          <button
            type="button"
            data-testid="pieces-select-all"
            onClick={handleSelectAll}
            disabled={filteredList.length === 0}
            aria-label={allSelected ? t('pieces.deselectAllAria') : t('pieces.selectAllAria')}
            title={allSelected ? t('pieces.deselectAllAria') : t('pieces.selectAllAria')}
            className="text-slate-500 dark:text-slate-400 hover:text-brand-400 transition-colors disabled:opacity-30"
          >
            {allSelected ? (
              <CheckSquare className="w-3.5 h-3.5 text-brand-400" aria-hidden="true" />
            ) : selectedCount > 0 ? (
              <SquareMinus className="w-3.5 h-3.5 text-brand-400" aria-hidden="true" />
            ) : (
              <Square className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
        <div className={NAME_SPAN}>{t('pieces.columns.piece')}</div>
        <div className={`${WIDE_SPAN} text-end`}>{t('pieces.columns.dimensions', { unit: displayUnit })}</div>
        <div className="col-span-1 text-center pe-0.5">{t('pieces.columns.quantity')}</div>
        {/* On a phone the label is wider than its 18px track: it starts on
            the picker and runs over the empty start of the actions header
            instead of being cut down to one letter. */}
        <div className="hidden min-[360px]:flex col-span-1 items-center sm:items-stretch justify-start sm:justify-center sm:overflow-hidden">
          <span className="whitespace-nowrap sm:truncate text-[9px] tracking-normal leading-none">{t('pieces.columns.edges')}</span>
        </div>
        {/* No title on screen: the column holds several buttons, each named. */}
        <div className={`${WIDE_SPAN} text-end pe-1`}><span className="sr-only">{t('pieces.columns.actions')}</span></div>
      </div>

      <div ref={listRef} data-testid="pieces-list" className="max-h-[340px] overflow-y-auto scroll-smooth">
        {filteredList.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              {searchQuery ? t('pieces.empty.filtered') : t('pieces.empty.none')}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-studio-border/60">
            {filteredList.map((piece, index) => {
              const isSelected = selectedIds.has(piece.id || '');
              const isFocused = focusedRow === piece.id;
              const isLocated = !!piece.id && piece.id === locatedPieceId;
              const canLocate = !!onLocatePiece && !!piece.id && !!locatablePieceIds?.has(piece.id);
              const displayName = piece.name || t('pieces.row.fallbackName', { index: index + 1 });
              const edges = piece.edges || {};
              const doubtful = (field: DoubtField) => !!piece.doubts?.includes(field);
              const doubtTitle = (field: DoubtField) => (doubtful(field) ? t('pieces.doubts.mark') : undefined);
              const matClass = MATERIAL_COLORS[(piece.material as string) || 'mdf'] || MATERIAL_COLORS.mdf;
              const rowColor = getResolvedPieceColor({
                color: piece.color,
                id: piece.id,
                name: piece.name,
                height: piece.height,
                width: piece.width,
                quantity: piece.quantity,
                index,
              });

              return (
                <div
                  key={piece.id || index}
                  data-testid="piece-row"
                  data-piece-name={piece.name}
                  data-piece-id={piece.id}
                  data-located={isLocated ? 'true' : undefined}
                  onMouseEnter={() => setFocusedRow(piece.id || null)}
                  onMouseLeave={() => setFocusedRow(null)}
                  className={`${piecesGridClass(displayUnit)} items-center py-2.5 transition-colors group ${
                    isLocated ? 'bg-amber-400/20 dark:bg-amber-400/15 shadow-[inset_3px_0_0_#f59e0b] rtl:shadow-[inset_-3px_0_0_#f59e0b]' : isSelected ? 'bg-brand-400/10' : handlePanel && pieceHandleState(piece, panelHasGrain, grainLocked) !== 'handle' ? 'bg-slate-100 dark:bg-slate-800/40' : 'hover:bg-studio-field/60'
                  }`}
                >
                  <div className="col-span-1 flex items-center justify-end gap-1 pe-1">
                    <button
                      type="button"
                      onClick={() => handleToggleSelect(piece.id || '')}
                      className="text-slate-600 hover:text-brand-400 transition-colors cursor-pointer"
                      aria-label={t('pieces.row.selectAria')}
                    >
                      {isSelected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-brand-400" aria-hidden="true" />
                      ) : (
                        // Shown on a touch screen (no hover to reveal it) and
                        // while a selection is open; on hover elsewhere.
                        <Square
                          className={`w-3.5 h-3.5 transition-opacity ${
                            selectedCount > 0 ? 'opacity-60' : 'opacity-60 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                    <span className={`font-mono ${isSelected ? 'text-brand-400 font-black' : 'text-slate-500'} text-[10px]`}>
                      {index + 1}
                    </span>
                  </div>

                  <div className={`${NAME_SPAN} flex flex-1 items-center gap-2 min-w-0`}>
                    {/* `dir="auto"` isolates the stored name from the UI
                        direction: a Latin name ("Panneau Latéral Gauche") keeps
                        its own LTR flow, while an Arabic name stays RTL.
                        `text-start` follows whichever direction wins instead of
                        pinning the text left/right. On a phone the name has
                        64px (360px wide), so it wraps rather than being cut:
                        a one-row textarea that grows with its text where
                        `field-sizing` exists (Chrome, the Android app). */}
                    <textarea
                      rows={1}
                      dir="auto"
                      enterKeyHint="done"
                      value={piece.name}
                      onChange={(event) => handleUpdate(piece.id || '', 'name', oneLineName(event.target.value))}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.preventDefault();
                      }}
                      className="block w-full min-w-0 resize-none overflow-hidden [field-sizing:content] bg-transparent text-start text-slate-900 dark:text-slate-100 font-medium text-xs leading-snug break-words outline-none focus:text-slate-900 dark:focus:text-white placeholder-slate-500"
                      placeholder={t('pieces.row.namePlaceholder')}
                    />
                    {showScanMarks && typeof piece.scanIndex === 'number' && (
                      <span
                        className="shrink-0 px-1 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[9px] font-bold font-mono"
                        title={t('pieces.row.sheetMarkTitle', { index: piece.scanIndex })}
                        data-testid="piece-sheet-mark"
                      >
                        {t('pieces.row.sheetMark', { index: piece.scanIndex })}
                      </span>
                    )}
                    {/* Below 390px the name has ~25px: the dot and its gap
                        would take 14 of them, so the name keeps the room. */}
                    {!isFocused && (
                      <span
                        className={`hidden min-[390px]:block shrink-0 w-1.5 h-1.5 rounded-full ${matClass.split(' ')[1]}`}
                        title={t('pieces.row.materialAria', { material: t(materialLabelKey(piece.material)) })}
                      />
                    )}
                  </div>

                  {/* The two figures share the cell instead of sitting in
                      fixed 36/40px boxes: a display value always carries one
                      decimal, so "230.0" already overflowed in cm and "2780.0"
                      in mm, and the digits were clipped mid-character. */}
                  <div className={`${WIDE_SPAN} min-w-0 flex items-center justify-end gap-0.5 font-mono ${DIMENSIONS_FONT[displayUnit]} tabular-nums`}>
                    <input
                      type="number"
                      step="0.1"
                      value={fieldDrafts[draftKey(piece.id || '', 'height')] ?? formatDisplayValue(piece.height, displayUnit)}
                      onChange={(event) => {
                        // The raw text is kept as-is so a half-typed or cleared
                        // field survives the render. Safe boundary unchanged:
                        // anything null/non-finite/<=0 ("", "abc", "1e400",
                        // "Infinity", 0, a negative) is simply not committed,
                        // so it can never corrupt canonical state or reach
                        // `toCanonicalCm`, which throws.
                        setDraft(piece.id || '', 'height', event.target.value);
                        const canonical = parseDisplayInputToCanonical(event.target.value, displayUnit);
                        if (canonical === null || canonical <= 0) return;
                        handleUpdate(piece.id || '', 'height', canonical);
                      }}
                      onBlur={() => {
                        clearDraft(piece.id || '', 'height');
                        checked(piece.id, 'height');
                      }}
                      data-doubt={doubtful('height') ? 'height' : undefined}
                      title={doubtTitle('height')}
                      className={dimensionClass(doubtful('height'))}
                      aria-label={t('pieces.row.heightAria', { unit: displayUnit })}
                    />
                    <span className="text-slate-400 dark:text-slate-500 shrink-0">×</span>
                    <input
                      type="number"
                      step="0.1"
                      value={fieldDrafts[draftKey(piece.id || '', 'width')] ?? formatDisplayValue(piece.width, displayUnit)}
                      onChange={(event) => {
                        setDraft(piece.id || '', 'width', event.target.value);
                        const canonical = parseDisplayInputToCanonical(event.target.value, displayUnit);
                        if (canonical === null || canonical <= 0) return;
                        handleUpdate(piece.id || '', 'width', canonical);
                      }}
                      onBlur={() => {
                        clearDraft(piece.id || '', 'width');
                        checked(piece.id, 'width');
                      }}
                      data-doubt={doubtful('width') ? 'width' : undefined}
                      title={doubtTitle('width')}
                      className={dimensionClass(doubtful('width'))}
                      aria-label={t('pieces.row.widthAria', { unit: displayUnit })}
                    />
                  </div>

                  <div className="col-span-1 shrink-0 flex justify-center">
                    {/* The digit is always Latin: `dir="ltr"` keeps it out of
                        the RTL run so it is never reordered inside the amber
                        badge, and the size/weight/colour are stated explicitly
                        so the number stays legible on the amber background in
                        both themes. */}
                    <input
                      type="number"
                      min="1"
                      dir="ltr"
                      value={fieldDrafts[draftKey(piece.id || '', 'quantity')] ?? String(piece.quantity || 1)}
                      onChange={(event) => {
                        setDraft(piece.id || '', 'quantity', event.target.value);
                        const parsed = parseInt(event.target.value, 10);
                        if (!Number.isFinite(parsed) || parsed < 1) return;
                        handleUpdate(piece.id || '', 'quantity', parsed);
                      }}
                      onBlur={() => {
                        clearDraft(piece.id || '', 'quantity');
                        checked(piece.id, 'quantity');
                      }}
                      data-doubt={doubtful('quantity') ? 'quantity' : undefined}
                      title={doubtTitle('quantity')}
                      className={`w-6 sm:w-7 h-6 text-center ${doubtful('quantity') ? DOUBT_MARK : 'bg-brand-400 rounded text-slate-900 focus:ring-1 focus:ring-brand-500/40'} font-mono font-bold text-[11px] leading-none outline-none border border-transparent focus:border-brand-600 tabular-nums appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                      aria-label={t('pieces.row.quantityAria')}
                    />
                  </div>

                  <div className="hidden min-[360px]:flex col-span-1 items-center justify-center">
                    <EdgePickerButton
                      name={piece.name || t('pieces.row.fallbackName', { index: index + 1 })}
                      edges={edges}
                      onToggle={(side) => handleToggleEdge(piece.id || '', side)}
                      doubtful={doubtful('edges')}
                      onOpen={() => checked(piece.id, 'edges')}
                    />
                  </div>

                  {/* Three buttons in the 64px actions track of the phone grid:
                      swap and grain (or handle) in 18px boxes, then « ⋮ » in a
                      20px round one, 4px apart (18 + 18 + 4 + 20 + 2 gaps of
                      2px = 64px). `sm:` and `xl:` take them to 20/20/24px (72px
                      track), `lg:` goes back to 18/18/20px (64px track, see
                      PIECES_GRID_DESKTOP). Duplicate, colour and delete live in
                      the « ⋮ » menu, so the name gets the room they took.
                      Nothing in the track changes width on hover or
                      selection. The colour input stays here, out of sight:
                      the menu's « Couleur » opens it, and the menu may close
                      while the system picker is still open. */}
                  <div className={`${WIDE_SPAN} relative min-w-0 overflow-visible flex items-center justify-end gap-0.5`}>
                    {/* Swap H<->W for this piece, which turns it by 90°: the
                        quarter-turn icon (the piece standing, then lying) is
                        the symbol, the title carries the translated wording.
                        14px, one step up from the other icons, so the two
                        pieces stay readable in the 18px box. */}
                    <button
                      type="button"
                      onClick={() => handleSwapDimensions(piece.id || '')}
                      disabled={disabled}
                      className="w-[18px] h-[18px] sm:w-5 sm:h-5 lg:w-[18px] lg:h-[18px] xl:w-5 xl:h-5 rounded bg-studio-field text-slate-500 dark:text-slate-400 hover:bg-brand-400 hover:text-slate-950 transition-colors flex items-center justify-center disabled:opacity-40 shrink-0"
                      title={t('pieces.row.swapTitle')}
                      aria-label={t('pieces.row.swapAria', { name: piece.name || String(index + 1) })}
                    >
                      <QuarterTurnIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {/* Same place, same 18px box: on a J panel the grain button
                        is the handle button (its grain is always along the
                        height, so it has nothing left to say there). Lit when
                        the piece takes its handle; the glyph and the title
                        tell the three states. */}
                    {handlePanel ? (
                      <button
                        type="button"
                        data-testid="piece-handle"
                        onClick={() => handleCycleHandle(piece.id || '')}
                        disabled={disabled}
                        className={`relative w-[18px] h-[18px] sm:w-5 sm:h-5 lg:w-[18px] lg:h-[18px] xl:w-5 xl:h-5 rounded transition-colors flex items-center justify-center disabled:opacity-40 shrink-0 ${
                          pieceHandleState(piece, panelHasGrain, grainLocked) === 'handle'
                            ? 'bg-amber-600 text-white'
                            : 'bg-studio-field text-slate-500 dark:text-slate-400 hover:bg-studio-border'
                        }`}
                        title={t(`pieces.row.handleTitle.${pieceHandleState(piece, panelHasGrain, grainLocked)}`)}
                        aria-label={t('pieces.row.handleAria', { name: piece.name || String(index + 1) })}
                      >
                        {/* The bold « J » names the button at a glance, plain
                            and at full contrast in the three states: the
                            meaning is in the background (amber with the
                            handle) and in a small mark in the bottom corner,
                            which the J is nudged away from: a lock when the
                            piece keeps its direction, a turn arrow when it
                            may be turned. The title carries the full wording. */}
                        <span
                          aria-hidden="true"
                          className={`text-[11px] sm:text-xs lg:text-[11px] xl:text-xs font-black leading-none ${
                            pieceHandleState(piece, panelHasGrain, grainLocked) === 'handle' ? '' : '-translate-x-px -translate-y-px'
                          }`}
                        >
                          J
                        </span>
                        {pieceHandleState(piece, panelHasGrain, grainLocked) === 'fixed' && (
                          <Lock className="absolute bottom-0 right-0 w-[7px] h-[7px]" strokeWidth={3} aria-hidden="true" />
                        )}
                        {pieceHandleState(piece, panelHasGrain, grainLocked) === 'free' && (
                          <RotateCw className="absolute bottom-0 right-0 w-[7px] h-[7px]" strokeWidth={3} aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      /* Grain (ramage) toggle: icon glyph varies by state; the
                         accessible name carries the localized wording. */
                      <button
                        type="button"
                        onClick={() => handleCycleGrain(piece.id || '')}
                        disabled={disabled}
                        className={`w-[18px] h-[18px] sm:w-5 sm:h-5 lg:w-[18px] lg:h-[18px] xl:w-5 xl:h-5 rounded transition-colors flex items-center justify-center disabled:opacity-40 shrink-0 ${
                          shownGrain(piece) !== 'none'
                            ? 'bg-amber-600 text-white'
                            : 'bg-studio-field text-slate-500 dark:text-slate-400 hover:bg-studio-border'
                        }`}
                        title={t(`pieces.row.grainTitle.${shownGrain(piece)}`)}
                        aria-label={t('pieces.row.grainAria', { name: piece.name || String(index + 1) })}
                      >
                        {shownGrain(piece) === 'vertical' ? (
                          <MoveVertical className="w-3 h-3" />
                        ) : shownGrain(piece) === 'horizontal' ? (
                          <MoveHorizontal className="w-3 h-3" />
                        ) : (
                          <Waves className="w-3 h-3" />
                        )}
                      </button>
                    )}
                    {/* Duplicate, colour, delete and « Voir sur le plan »:
                        not a direct action, so no background (PieceRowMenu). */}
                    <PieceRowMenu
                      name={displayName}
                      color={rowColor}
                      open={menuOpenFor !== null && menuOpenFor === (piece.id || String(index))}
                      onOpenChange={(open) => setMenuOpenFor(open ? piece.id || String(index) : null)}
                      disabled={disabled}
                      onLocate={canLocate ? () => onLocatePiece?.(piece.id || '') : undefined}
                      onDuplicate={() => handleDuplicate(piece.id || '')}
                      onColorChange={(value) => handleUpdate(piece.id || '', 'color', value)}
                      onRemove={() => handleRemove(piece.id || '')}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Direct entry: the last line of the table is live. Height, width and
          Enter append the piece without leaving the grid or opening a panel —
          the columns line up with the rows above, so it reads as the next row
          rather than as a form. The full panel below stays for the cases this
          line deliberately leaves out (edge banding, colour, material). */}
      {/* A <div>, not a <form>: an extra form ahead of the quick-add panel
          would silently re-point every `locator('form').first()` in the specs.
          Enter is wired by hand instead, which is the only form behaviour this
          row needs. */}
      <div
        role="group"
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          submitQuickAdd();
        }}
        aria-label={t('pieces.inlineAdd.rowAria')}
        data-testid="pieces-inline-add"
        className={`${piecesGridClass(displayUnit)} items-center py-2 border-t border-dashed border-studio-border/80 bg-studio-field/30`}
      >
        <div className="col-span-1 flex items-center justify-end pe-1 text-slate-400 dark:text-slate-500">
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </div>

        <div className={`${NAME_SPAN} min-w-0`}>
          <input
            value={newReference}
            onChange={(event) => setNewReference(event.target.value)}
            disabled={disabled}
            placeholder={t('pieces.inlineAdd.namePlaceholder')}
            aria-label={t('pieces.inlineAdd.nameAria')}
            className="w-full min-w-0 bg-transparent text-xs font-semibold text-slate-900 dark:text-white outline-none border-b border-dashed border-transparent focus:border-brand-400 placeholder:text-slate-400 dark:placeholder:text-slate-500 truncate py-0.5"
          />
        </div>

        <div className={`${WIDE_SPAN} min-w-0 flex items-center justify-end gap-0.5 font-mono ${DIMENSIONS_FONT[displayUnit]} tabular-nums`}>
          <input
            type="number"
            step="0.1"
            inputMode="decimal"
            value={newHeight}
            onChange={(event) => setNewHeight(event.target.value)}
            disabled={disabled}
            placeholder="H"
            aria-label={t('pieces.inlineAdd.heightAria', { unit: displayUnit })}
            className="flex-1 min-w-0 max-w-[4.5rem] text-end bg-transparent text-slate-900 dark:text-white font-bold outline-none border-b border-dashed border-studio-border focus:border-brand-400 px-0 py-0.5 tabular-nums placeholder:font-normal placeholder:text-slate-400"
          />
          <span className="text-slate-400 dark:text-slate-500 shrink-0">×</span>
          <input
            type="number"
            step="0.1"
            inputMode="decimal"
            value={newWidth}
            onChange={(event) => setNewWidth(event.target.value)}
            disabled={disabled}
            placeholder="L"
            aria-label={t('pieces.inlineAdd.widthAria', { unit: displayUnit })}
            className="flex-1 min-w-0 max-w-[4.5rem] text-end bg-transparent text-slate-900 dark:text-white font-bold outline-none border-b border-dashed border-studio-border focus:border-brand-400 px-0 py-0.5 tabular-nums placeholder:font-normal placeholder:text-slate-400"
          />
        </div>

        <div className="col-span-1 shrink-0 flex justify-center">
          <input
            type="number"
            min="1"
            dir="ltr"
            value={newQty}
            onChange={(event) => setNewQty(event.target.value)}
            disabled={disabled}
            aria-label={t('pieces.inlineAdd.quantityAria')}
            className="w-6 sm:w-7 h-6 text-center bg-studio-field border border-studio-border rounded text-slate-900 dark:text-white font-mono font-bold text-[11px] leading-none outline-none focus:border-brand-400 tabular-nums appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
        </div>

        <div className="hidden min-[360px]:block col-span-1" aria-hidden="true" />

        <div className={`${WIDE_SPAN} min-w-0 flex items-center justify-end gap-2`}>
          <button
            type="button"
            onClick={submitQuickAdd}
            disabled={disabled}
            aria-label={t('pieces.inlineAdd.submitAria')}
            /* The hint rides on the button rather than taking a column of its
               own, where it only ever rendered as "Saisissez H et L p…". */
            title={t('pieces.inlineAdd.hint')}
            className="w-6 h-6 shrink-0 rounded bg-brand-400 text-slate-950 hover:bg-brand-300 flex items-center justify-center transition-colors disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="pt-2">
        {activePanel === 'quick-add' ? (
          <form onSubmit={handleAddPieceQuick} className="relative p-3 rounded-xl bg-studio-field border border-brand-500/30 shadow-sm animate-in slide-in-from-bottom-2 duration-150">
            {/* Opened by mistake, the form had only a small « Annuler » at the
                bottom: the owner could not find how to close it (11/12/2026). */}
            <button
              type="button"
              onClick={() => {
                resetQuickAdd();
                setActivePanel(null);
              }}
              aria-label={t('common.close')}
              title={t('common.close')}
              className="absolute -top-2.5 -end-2.5 w-7 h-7 rounded-full bg-studio-panelborder border-studio-border-hover text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shadow-sm flex items-center justify-center"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="grid grid-cols-12 gap-2 items-end">
              <div className="col-span-3">
                <label htmlFor="quick-piece-height" className="text-[9px] font-semibold uppercase text-slate-500 dark:text-slate-400 block mb-0.5">
                  {t('pieces.quickAdd.heightLabel', { unit: displayUnit })}
                </label>
                <input
                  id="quick-piece-height"
                  type="number"
                  step="0.1"
                  required
                  autoFocus
                  placeholder="230"
                  value={newHeight}
                  onChange={(event) => setNewHeight(event.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg bg-studio-field border border-studio-border text-slate-900 dark:text-slate-100 font-mono text-xs font-bold text-end outline-none focus:border-brand-500/50 placeholder:font-normal placeholder:italic placeholder:text-slate-400 dark:placeholder:text-slate-500 tabular-nums"
                />
              </div>
              <div className="col-span-3">
                <label htmlFor="quick-piece-width" className="text-[9px] font-semibold uppercase text-slate-500 dark:text-slate-400 block mb-0.5">
                  {t('pieces.quickAdd.widthLabel', { unit: displayUnit })}
                </label>
                <input
                  id="quick-piece-width"
                  type="number"
                  step="0.1"
                  required
                  placeholder="120"
                  value={newWidth}
                  onChange={(event) => setNewWidth(event.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg bg-studio-field border border-studio-border text-slate-900 dark:text-slate-100 font-mono text-xs font-bold text-end outline-none focus:border-brand-500/50 placeholder:font-normal placeholder:italic placeholder:text-slate-400 dark:placeholder:text-slate-500 tabular-nums"
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="quick-piece-qty" className="text-[9px] font-semibold uppercase text-slate-500 dark:text-slate-400 block mb-0.5">
                  {t('pieces.quickAdd.quantityLabel')}
                </label>
                <input
                  id="quick-piece-qty"
                  type="number"
                  min="1"
                  value={newQty}
                  onChange={(event) => setNewQty(event.target.value)}
                  className="w-full px-1 py-1.5 rounded-lg bg-studio-field border border-studio-border text-brand-400 font-mono font-bold text-center text-xs outline-none focus:border-brand-500/50 tabular-nums"
                />
              </div>
              <div className="col-span-3">
                <label htmlFor="quick-piece-name" className="text-[9px] font-semibold uppercase text-slate-500 dark:text-slate-400 block mb-0.5">
                  {t('pieces.quickAdd.nameLabel')}
                </label>
                <input
                  id="quick-piece-name"
                  type="text"
                  // Same bidirectional isolation as the name cell of the table:
                  // the typed name drives its own direction, not the UI locale.
                  dir="auto"
                  placeholder={t('pieces.quickAdd.namePlaceholder')}
                  value={newReference}
                  onChange={(event) => setNewReference(event.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg bg-studio-field border border-studio-border text-start text-slate-800 dark:text-slate-200 text-xs outline-none focus:border-brand-500/50 placeholder:italic placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>
              <div className="col-span-1 flex items-end gap-1">
                <button
                  type="submit"
                  disabled={disabled}
                  aria-label={t('pieces.quickAdd.submitAria')}
                  title={t('pieces.quickAdd.submitAria')}
                  className="w-full py-1.5 rounded-lg bg-brand-400 hover:bg-brand-500 text-slate-950 font-black text-xs transition-all active:scale-95 cursor-pointer"
                >
                  {/* The glyph is a symbol, not copy; the accessible name carries the wording. */}
                  <span aria-hidden="true">+</span>
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3 pt-2 mt-2 border-t border-studio-border/60 text-[10px] flex-wrap">
              <span className="font-semibold text-slate-500 dark:text-slate-400">{t('pieces.quickAdd.edgesLabel')}</span>
              {EDGE_SIDES.map((side) => {
                const label = t(EDGE_SIDE_KEYS[side].short);
                return (
                  <label key={side} className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newEdges[side]}
                      onChange={(event) => setNewEdges({ ...newEdges, [side]: event.target.checked })}
                      className="rounded text-brand-500 bg-studio-field border-studio-border-hover w-3 h-3"
                    />
                    <span className="text-slate-600 dark:text-slate-400">{label}</span>
                  </label>
                );
              })}
              {EDGE_SIDES.some((side) => newEdges[side]) && (
                <select
                  value={newEdgeColor}
                  onChange={(event) => setNewEdgeColor(event.target.value)}
                  aria-label={t('pieces.edgeBanding.selectAria')}
                  className="px-2 py-0.5 rounded-md bg-studio-field border border-studio-border text-[10px] text-slate-800 dark:text-slate-200 outline-none [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-slate-900 dark:[&>option]:text-slate-100"
                >
                  {EDGEBANDING_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {t(edgeBandingLabelKey(preset.id))}
                    </option>
                  ))}
                </select>
              )}
              <div className="flex items-center gap-1.5 ms-auto">
                <label htmlFor="quick-piece-color" className="text-slate-500 dark:text-slate-400 font-semibold">
                  {t('pieces.quickAdd.colorLabel')}
                </label>
                <input
                  id="quick-piece-color"
                  type="color"
                  value={newColor}
                  onChange={(event) => setNewColor(event.target.value)}
                  className="h-7 w-7 rounded-md border border-studio-border bg-transparent p-0.5 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => {
                    resetQuickAdd();
                    setActivePanel(null);
                  }}
                  className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 font-semibold"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setActivePanel('quick-add')}
            disabled={disabled}
            className="w-full py-2.5 rounded-xl border-2 border-dashed border-studio-border hover:border-brand-500/40 text-slate-500 dark:text-slate-400 hover:text-brand-400 text-xs font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-30 group cursor-pointer"
          >
            <Plus className="w-4 h-4 group-hover:scale-110 transition-transform" aria-hidden="true" />
            {t('pieces.addPiece')}
          </button>
        )}
      </div>
    </div>
  );
};
