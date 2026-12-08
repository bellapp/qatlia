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
  /** The other panels in stock, sizes in canonical cm. */
  rows: StockRow[];
  /** The main panel of the card: a J handle panel tells each line how many handles it keeps. */
  main: { width: number; height: number; hasHandleProfile?: boolean };
  displayUnit: DisplayUnit;
  /** Bars (1D) have no stock list. */
  cutMode: '2d' | '1d';
  onChange: (rows: StockRow[]) => void;
}

const FIELD = 'w-full px-2 py-1.5 rounded-lg bg-studio-field border border-studio-border text-slate-800 dark:text-slate-200 font-mono font-bold text-xs outline-none focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/20 transition-all';
const LABEL = 'text-[9px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1';

/**
 * One line of the list: its measures and its quantity, typed freely and kept
 * on blur; a value that cannot be used goes back to the previous one.
 */
function StockRowLine({ row, main, displayUnit, onCommit, onRemove }: {
  row: StockRow;
  main: StockRowsProps['main'];
  displayUnit: DisplayUnit;
  onCommit: (row: StockRow) => void;
  onRemove: () => void;
}) {
  const { t } = useLocale();
  const [heightDraft, setHeightDraft] = useState(formatDisplayValue(row.height, displayUnit));
  const [widthDraft, setWidthDraft] = useState(formatDisplayValue(row.width, displayUnit));
  const [quantityDraft, setQuantityDraft] = useState(String(row.quantity));

  // Follows the row and the unit, never a keystroke.
  useEffect(() => setHeightDraft(formatDisplayValue(row.height, displayUnit)), [row.height, displayUnit]);
  useEffect(() => setWidthDraft(formatDisplayValue(row.width, displayUnit)), [row.width, displayUnit]);
  useEffect(() => setQuantityDraft(String(row.quantity)), [row.quantity]);

  const commitMeasure = (field: 'height' | 'width', raw: string) => {
    const canonical = parseDisplayInputToCanonical(raw, displayUnit);
    const setDraft = field === 'height' ? setHeightDraft : setWidthDraft;
    if (canonical === null || canonical <= 0) {
      setDraft(formatDisplayValue(row[field], displayUnit));
      return;
    }
    setDraft(formatDisplayValue(canonical, displayUnit));
    if (canonical !== row[field]) onCommit({ ...row, [field]: canonical });
  };

  const commitQuantity = (raw: string) => {
    const parsed = parseStockQuantity(raw);
    // A line of the list is always limited: empty is refused like any bad value.
    if (parsed === null || parsed === 'invalid') {
      setQuantityDraft(String(row.quantity));
      return;
    }
    setQuantityDraft(String(parsed));
    if (parsed !== row.quantity) onCommit({ ...row, quantity: parsed });
  };

  const handles = main.hasHandleProfile ? rowHandleProfiles(main, row) : undefined;
  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  };

  return (
    <li data-testid="stock-row" className="space-y-1">
      <div className="flex items-end gap-2">
        <div className="flex-1 min-w-0">
          <label htmlFor={`${row.id}-height`} className={LABEL}>{t('atelier.stock.heightLabel', { unit: displayUnit })}</label>
          <input
            id={`${row.id}-height`}
            type="text"
            inputMode="decimal"
            dir="ltr"
            value={heightDraft}
            aria-label={t('atelier.stock.heightAria', { unit: displayUnit })}
            onChange={(e) => setHeightDraft(e.target.value)}
            onBlur={(e) => commitMeasure('height', e.target.value)}
            onKeyDown={blurOnEnter}
            className={FIELD}
          />
        </div>
        <div className="flex-1 min-w-0">
          <label htmlFor={`${row.id}-width`} className={LABEL}>{t('atelier.stock.widthLabel', { unit: displayUnit })}</label>
          <input
            id={`${row.id}-width`}
            type="text"
            inputMode="decimal"
            dir="ltr"
            value={widthDraft}
            aria-label={t('atelier.stock.widthAria', { unit: displayUnit })}
            onChange={(e) => setWidthDraft(e.target.value)}
            onBlur={(e) => commitMeasure('width', e.target.value)}
            onKeyDown={blurOnEnter}
            className={FIELD}
          />
        </div>
        <div className="w-16 shrink-0">
          <label htmlFor={`${row.id}-quantity`} className={LABEL}>{t('atelier.stock.quantity')}</label>
          <input
            id={`${row.id}-quantity`}
            type="text"
            inputMode="numeric"
            dir="ltr"
            value={quantityDraft}
            onChange={(e) => setQuantityDraft(e.target.value)}
            onBlur={(e) => commitQuantity(e.target.value)}
            onKeyDown={blurOnEnter}
            className={FIELD}
          />
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('atelier.stock.removeRow')}
          title={t('atelier.stock.removeRow')}
          className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-lg border border-studio-border bg-studio-field text-slate-500 hover:text-rose-500 hover:border-rose-500/40 transition-colors"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      {handles === 'both' || handles === 'left' ? (
        <p className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
          {t(handles === 'both' ? 'atelier.stock.halfTwoHandles' : 'atelier.stock.halfOneHandle')}
        </p>
      ) : handles === null ? (
        <p role="alert" className="text-[11px] font-semibold text-red-600 dark:text-red-400">{t('atelier.stock.rowTooWide')}</p>
      ) : null}
    </li>
  );
}

/**
 * « Quantité panneaux »: the other panel sizes in stock, each with its
 * quantity. They take everything else from the main panel when the plan is
 * computed (see stockForRun). Not for bars.
 */
export function StockRows({ rows, main, displayUnit, cutMode, onChange }: StockRowsProps) {
  const { t } = useLocale();
  if (cutMode === '1d') return null;
  const full = rows.length >= MAX_STOCK_ROWS;
  return (
    <section aria-labelledby="stock-rows-title" className="border-t border-studio-border px-4 pt-3 pb-3 space-y-2">
      <h3 id="stock-rows-title" className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
        {t('atelier.stock.rowsTitle')}
      </h3>
      {rows.length > 0 && (
        <ul className="space-y-2">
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
        </ul>
      )}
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
    </section>
  );
}
