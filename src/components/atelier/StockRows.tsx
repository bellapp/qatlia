'use client';

import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';
import {
  MAX_STOCK_ROWS,
  newStockRow,
  parseStockQuantity,
  rowHandleProfiles,
  type StockRow,
} from '@/lib/cutting/stock-rows';
import { formatDisplayValue, parseDisplayInputToCanonical, type DisplayUnit } from '@/lib/units';

interface StockRowsProps {
  /** The « Quantité panneaux » box: ticked shows the table. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The other panels in stock, sizes in canonical cm. */
  rows: StockRow[];
  /**
   * The panel of the card, first line of the table: its size follows the card,
   * only its quantity is typed here. A J handle panel tells each other line how
   * many handles it keeps.
   */
  main: { width: number; height: number; quantity?: number; hasHandleProfile?: boolean };
  /** The panel's quantity: a number is a limit, null is as many as needed. */
  onMainQuantityChange: (quantity: number | null) => void;
  displayUnit: DisplayUnit;
  /** Bars (1D) have no stock table. */
  cutMode: '2d' | '1d';
  onChange: (rows: StockRow[]) => void;
}

const FIELD = 'w-full px-2 py-1.5 rounded-lg bg-studio-field border border-studio-border text-slate-800 dark:text-slate-200 font-mono font-bold text-xs outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/20 transition-all';
const FIXED = 'px-2 py-1.5 font-mono font-bold text-xs text-slate-500 dark:text-slate-400';
const HEAD = 'pb-1 text-start text-[9px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400';

/**
 * A cell of the table, made for fast typing: a tap empties it and the old value
 * stays behind in grey, so the new value is typed straight away. Leaving it
 * empty gives the old value back; a value `onCommit` refuses does too.
 */
function CellInput({ id, value, ariaLabel, inputMode, testId, onCommit }: {
  id: string;
  value: string;
  ariaLabel: string;
  inputMode: 'decimal' | 'numeric';
  testId?: string;
  onCommit: (raw: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  // Follows the value (a commit, the unit, a restore), never while typing.
  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  return (
    <input
      id={id}
      data-testid={testId}
      type="text"
      inputMode={inputMode}
      dir="ltr"
      value={draft}
      placeholder={editing ? value : undefined}
      aria-label={ariaLabel}
      onFocus={() => { setEditing(true); setDraft(''); }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        const raw = e.target.value.trim();
        setEditing(false);
        if (raw !== '') onCommit(raw);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className={FIELD}
    />
  );
}

/** One other panel: its measures and its quantity, all typed, and a remove button. */
function StockRowLine({ row, main, displayUnit, onCommit, onRemove }: {
  row: StockRow;
  main: StockRowsProps['main'];
  displayUnit: DisplayUnit;
  onCommit: (row: StockRow) => void;
  onRemove: () => void;
}) {
  const { t } = useLocale();

  const commitMeasure = (field: 'height' | 'width', raw: string) => {
    const canonical = parseDisplayInputToCanonical(raw, displayUnit);
    if (canonical === null || canonical <= 0 || canonical === row[field]) return;
    onCommit({ ...row, [field]: canonical });
  };

  const commitQuantity = (raw: string) => {
    const parsed = parseStockQuantity(raw);
    if (parsed === null || parsed === 'invalid' || parsed === row.quantity) return;
    onCommit({ ...row, quantity: parsed });
  };

  const handles = main.hasHandleProfile ? rowHandleProfiles(main, row) : undefined;

  return (
    <>
      <tr data-testid="stock-row">
        <td className="pe-1.5 pb-1.5">
          <CellInput
            id={`${row.id}-height`}
            value={formatDisplayValue(row.height, displayUnit)}
            ariaLabel={t('atelier.stock.heightAria', { unit: displayUnit })}
            inputMode="decimal"
            onCommit={(raw) => commitMeasure('height', raw)}
          />
        </td>
        <td className="pe-1.5 pb-1.5">
          <CellInput
            id={`${row.id}-width`}
            value={formatDisplayValue(row.width, displayUnit)}
            ariaLabel={t('atelier.stock.widthAria', { unit: displayUnit })}
            inputMode="decimal"
            onCommit={(raw) => commitMeasure('width', raw)}
          />
        </td>
        <td className="pe-1.5 pb-1.5">
          <CellInput
            id={`${row.id}-quantity`}
            value={String(row.quantity)}
            ariaLabel={t('atelier.stock.quantity')}
            inputMode="numeric"
            onCommit={commitQuantity}
          />
        </td>
        <td className="pb-1.5">
          <button
            type="button"
            onClick={onRemove}
            aria-label={t('atelier.stock.removeRow')}
            title={t('atelier.stock.removeRow')}
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-studio-border bg-studio-field text-slate-500 hover:text-rose-500 hover:border-rose-500/40 transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </td>
      </tr>
      {handles === 'both' || handles === 'left' ? (
        <tr>
          <td colSpan={4} className="pb-2 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
            {t(handles === 'both' ? 'atelier.stock.halfTwoHandles' : 'atelier.stock.halfOneHandle')}
          </td>
        </tr>
      ) : handles === null ? (
        <tr>
          <td colSpan={4} role="alert" className="pb-2 text-[11px] font-semibold text-red-600 dark:text-red-400">
            {t('atelier.stock.rowTooWide')}
          </td>
        </tr>
      ) : null}
    </>
  );
}

/**
 * « Quantité panneaux »: a box that opens a table of the panels in stock. The
 * first line is the panel of the card (only its quantity is typed here, empty
 * is as many as needed); the others are other sizes, each with its quantity.
 * They take everything else from the panel of the card when the plan is
 * computed (see stockForRun). Not for bars.
 */
export function StockRows({ open, onOpenChange, rows, main, onMainQuantityChange, displayUnit, cutMode, onChange }: StockRowsProps) {
  const { t } = useLocale();
  if (cutMode === '1d') return null;
  const full = rows.length >= MAX_STOCK_ROWS;

  const commitMainQuantity = (raw: string) => {
    const parsed = parseStockQuantity(raw);
    if (parsed === null || parsed === 'invalid' || parsed === main.quantity) return;
    onMainQuantityChange(parsed);
  };

  return (
    <section className="border-t border-studio-border px-4 pt-3 pb-3 space-y-2">
      <label className="flex items-center gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          data-testid="stock-table-toggle"
          checked={open}
          onChange={(e) => onOpenChange(e.target.checked)}
          className="w-4 h-4 rounded border-studio-border accent-brand-500"
        />
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">{t('atelier.stock.rowsTitle')}</span>
      </label>

      {open && (
        <>
          <table className="w-full table-fixed border-collapse">
            <thead>
              <tr>
                <th scope="col" className={HEAD}>{t('atelier.stock.colHeight', { unit: displayUnit })}</th>
                <th scope="col" className={HEAD}>{t('atelier.stock.colWidth', { unit: displayUnit })}</th>
                <th scope="col" className={`${HEAD} w-16`}>{t('atelier.stock.quantity')}</th>
                <th scope="col" className="w-8"><span className="sr-only">{t('atelier.stock.removeRow')}</span></th>
              </tr>
            </thead>
            <tbody>
              {/* The panel of the card: its size is set above. */}
              <tr data-testid="stock-row-main">
                <td className={`${FIXED} pb-1.5`} dir="ltr">{formatDisplayValue(main.height, displayUnit)}</td>
                <td className={`${FIXED} pb-1.5`} dir="ltr">{formatDisplayValue(main.width, displayUnit)}</td>
                <td className="pe-1.5 pb-1.5">
                  <CellInput
                    id="stock-main-quantity"
                    testId="sheet-quantity-input"
                    value={main.quantity != null ? String(main.quantity) : ''}
                    ariaLabel={t('atelier.stock.quantity')}
                    inputMode="numeric"
                    onCommit={commitMainQuantity}
                  />
                </td>
                <td className="pb-1.5">
                  {main.quantity != null && (
                    <button
                      type="button"
                      data-testid="sheet-quantity-clear"
                      onClick={() => onMainQuantityChange(null)}
                      aria-label={t('atelier.stock.clearQuantity')}
                      title={t('atelier.stock.clearQuantity')}
                      className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-brand-500 transition-colors"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </td>
              </tr>
              {rows.map((row) => (
                <StockRowLine
                  key={row.id}
                  row={row}
                  main={main}
                  displayUnit={displayUnit}
                  onCommit={(next) => onChange(rows.map((r) => (r.id === next.id ? next : r)))}
                  onRemove={() => onChange(rows.filter((r) => r.id !== row.id))}
                />
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('atelier.stock.quantityHint')}</p>
          <button
            type="button"
            data-testid="stock-row-add"
            disabled={full}
            onClick={() => onChange([...rows, newStockRow(main, rows)])}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-studio-field border border-studio-border hover:border-brand-500/50 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-brand-500 dark:hover:text-brand-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {t('atelier.stock.addRow')}
          </button>
          {full && <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{t('atelier.stock.rowsMax')}</p>}
        </>
      )}
    </section>
  );
}
