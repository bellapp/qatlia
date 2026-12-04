'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, EllipsisVertical, Eye, Palette, Trash2 } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';

/** Menu footprint, used to place it before it paints (see `EdgePickerButton`). */
const MENU_WIDTH = 184;
/** Every item is at least 40px tall: a finger on a phone hits it. */
const MENU_ITEM_HEIGHT = 40;
/** The separator above « Supprimer » (1px and its 4px margins). */
const MENU_SEPARATOR_HEIGHT = 9;
/** Vertical padding and border of the menu box. */
const MENU_CHROME_HEIGHT = 10;
const MENU_GAP = 4;
const VIEWPORT_MARGIN = 8;

type MenuPosition = { top: number; left: number };

interface PieceMenuListProps {
  /** The piece's current colour: the value of « Couleur », shown as a dot. */
  color: string;
  /** « Voir sur le plan » is offered only when given: the piece sits on the plan. */
  onLocate?: () => void;
  onDuplicate: () => void;
  /** Every move of the colour picker, applied at once. */
  onColorChange: (color: string) => void;
  onRemove: () => void;
  /**
   * Closes the menu. `returnFocus`: after « Dupliquer » and « Couleur » the
   * row is still there and the work goes on in it, so ⋮ takes the focus back.
   */
  onDone: (options: { returnFocus: boolean }) => void;
}

const ITEM_CLASS =
  'w-full min-h-10 flex items-center gap-2.5 px-3 rounded-md text-start text-xs font-semibold outline-none transition-colors';

/**
 * The items of a piece row's « ⋮ » menu, in their order: « Voir sur le plan »
 * (only when the atelier can locate the piece, absent otherwise), « Dupliquer »,
 * « Couleur », a separator, then « Supprimer » in red. Exported on its own so
 * it can be rendered without the portal.
 *
 * « Couleur » is a real colour input, transparent, over the whole item: Safari
 * on iPhone opens its picker only for a tap on the input itself (never for
 * showPicker() or click() from elsewhere), and Enter or Space on the focused
 * input open it from the keyboard. Each move of the picker is applied at once;
 * the menu stays open behind the picker until the native `change` (a choice
 * made) or a blur out of the menu.
 */
export function PieceMenuList({ color, onLocate, onDuplicate, onColorChange, onRemove, onDone }: PieceMenuListProps) {
  const { t } = useLocale();
  const run = (action: () => void, returnFocus = false) => () => {
    action();
    onDone({ returnFocus });
  };
  const handleColorBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    const target = event.relatedTarget;
    // The focus went nowhere on the page: a picker or a native dialog took
    // it (phones, desktop Firefox). The menu, and the input the picker
    // answers to, must stay; a press outside, Escape or Tab still close it.
    if (target === null) return;
    // Arrows and Tab move to another item: the menu stays.
    if (event.currentTarget.closest('[role="menu"]')?.contains(target as Node)) return;
    // A press on a « ⋮ » (this row's or another's): its click decides. Closing
    // here, on the press, would let the click on this row's ⋮ open it again.
    if ((target as Element).closest?.('[data-piece-menu-trigger]')) return;
    if (!document.hasFocus()) return;
    onDone({ returnFocus: false });
  };
  return (
    <>
      {onLocate && (
        <button
          type="button"
          role="menuitem"
          data-testid="piece-menu-locate"
          onClick={run(onLocate)}
          className={`${ITEM_CLASS} bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 focus-visible:bg-amber-500/20`}
        >
          <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
          {t('pieces.row.menu.locate')}
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        data-testid="piece-duplicate"
        onClick={run(onDuplicate, true)}
        className={`${ITEM_CLASS} text-slate-700 dark:text-slate-200 hover:bg-studio-field focus-visible:bg-studio-field`}
      >
        <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
        {t('pieces.row.menu.duplicate')}
      </button>
      <div
        role="none"
        className={`${ITEM_CLASS} relative text-slate-700 dark:text-slate-200 hover:bg-studio-field focus-within:bg-studio-field`}
      >
        <Palette className="w-4 h-4 shrink-0" style={{ color }} aria-hidden="true" />
        <span className="flex-1">{t('pieces.row.menu.color')}</span>
        <span className="w-3 h-3 shrink-0 rounded-full border border-studio-border" style={{ backgroundColor: color }} aria-hidden="true" />
        <input
          // The native `change` comes once the picker closes on a choice; React's
          // onChange is the live `input` event, so it is listened to here. The
          // last value is applied before the menu closes: a browser may send
          // `change` without any `input` before it.
          ref={(input) => {
            if (!input) return;
            input.onchange = () => {
              onColorChange(input.value);
              onDone({ returnFocus: true });
            };
          }}
          type="color"
          role="menuitem"
          data-testid="piece-menu-color"
          aria-label={t('pieces.row.menu.color')}
          value={color}
          onChange={(event) => onColorChange(event.target.value)}
          onBlur={handleColorBlur}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>
      <div role="separator" className="my-1 h-px bg-studio-border" />
      <button
        type="button"
        role="menuitem"
        data-testid="piece-menu-delete"
        onClick={run(onRemove)}
        className={`${ITEM_CLASS} text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 focus-visible:bg-rose-500/10`}
      >
        <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        {t('pieces.row.menu.delete')}
      </button>
    </>
  );
}

interface PieceRowMenuProps extends Omit<PieceMenuListProps, 'onDone'> {
  /** The piece's name (or its fallback), for the accessible names. */
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
}

/**
 * The « ⋮ » button at the end of a piece row and its menu: the less frequent
 * actions of the row (duplicate, colour, delete, and « Voir sur le plan »).
 * It is not an action itself, so it has no background: dark dots on a round
 * target, lit only while its menu is open (and on hover). The small dot in its
 * corner keeps the piece's colour in sight now that the palette button is gone.
 *
 * The menu follows `EdgePickerButton`: portalled to <body> with fixed
 * positioning (the pieces list scrolls inside a 340px box), opening upward
 * when the space below is too short, placed again on resize and scroll,
 * closed by a press outside or Escape (which gives the focus back to ⋮). It
 * lines up with the end side of the button, which follows the text direction.
 */
export function PieceRowMenu({ name, open, onOpenChange, disabled = false, ...items }: PieceRowMenuProps) {
  const { t, dir } = useLocale();
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const shown = open && !disabled;
  const itemCount = items.onLocate ? 4 : 3;
  const menuHeight = itemCount * MENU_ITEM_HEIGHT + MENU_SEPARATOR_HEIGHT + MENU_CHROME_HEIGHT;

  useLayoutEffect(() => {
    if (!shown) {
      setPosition(null);
      return;
    }
    const place = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const r = trigger.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const fitsBelow = window.innerHeight - r.bottom >= menuHeight + MENU_GAP + VIEWPORT_MARGIN;
      const top = fitsBelow ? r.bottom + MENU_GAP : Math.max(VIEWPORT_MARGIN, r.top - MENU_GAP - menuHeight);
      // The end side of the trigger: its right edge in LTR, its left edge in RTL.
      const aligned = dir === 'rtl' ? r.left : r.right - MENU_WIDTH;
      const left = Math.min(Math.max(VIEWPORT_MARGIN, aligned), viewportWidth - MENU_WIDTH - VIEWPORT_MARGIN);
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
  }, [shown, dir, menuHeight]);

  useEffect(() => {
    if (!shown) return;
    const handlePointerDown = (event: PointerEvent) => {
      // The menu lives in a portal, outside the trigger's subtree: both are checked.
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        onOpenChange(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [shown, onOpenChange]);

  // The menu is the last thing in <body>: the focus goes to its first item, or
  // Tab from ⋮ would never reach it. Once, when it appears: placing it again
  // on scroll must not take the focus back.
  const placed = position !== null;
  useEffect(() => {
    if (!placed) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [placed]);

  const menuItems = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const list = menuItems();
    if (list.length === 0) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    const focusAt = (index: number) => list[(index + list.length) % list.length].focus();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAt(at + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt(at < 0 ? list.length - 1 : at - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusAt(list.length - 1);
    } else if (event.key === 'Tab') {
      // Tab goes through the items; past the last (or before the first) it
      // leaves the menu and comes back to ⋮, where the row's order goes on.
      const leaving = event.shiftKey ? at <= 0 : at === list.length - 1;
      if (leaving) {
        event.preventDefault();
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="piece-menu-btn"
        data-piece-menu-trigger=""
        onClick={() => onOpenChange(!open)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={shown}
        aria-label={t('pieces.row.menuAria', { name })}
        title={t('pieces.row.menuAria', { name })}
        className={`relative ms-1 w-5 h-5 sm:w-6 sm:h-6 lg:w-5 lg:h-5 xl:w-6 xl:h-6 shrink-0 flex items-center justify-center rounded-full text-slate-700 dark:text-slate-200 hover:bg-studio-field transition-colors disabled:opacity-40 ${
          shown ? 'bg-studio-field' : ''
        }`}
      >
        <EllipsisVertical className="w-4 h-4" aria-hidden="true" />
        <span
          data-testid="piece-menu-color-dot"
          className="absolute bottom-0 end-0 w-1.5 h-1.5 rounded-full ring-1 ring-studio-panel"
          style={{ backgroundColor: items.color }}
          aria-hidden="true"
        />
      </button>

      {shown && position && createPortal(
        <div
          ref={menuRef}
          role="menu"
          dir={dir}
          data-testid="piece-menu"
          aria-label={t('pieces.row.menuAria', { name })}
          onKeyDown={handleMenuKeyDown}
          style={{ top: position.top, left: position.left, width: MENU_WIDTH }}
          className="fixed z-[100] rounded-lg border border-studio-border bg-studio-panel shadow-lg p-1"
        >
          <PieceMenuList
            {...items}
            onDone={({ returnFocus }) => {
              onOpenChange(false);
              if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
            }}
          />
        </div>,
        document.body
      )}
    </>
  );
}
