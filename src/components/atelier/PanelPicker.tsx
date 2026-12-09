'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, PackageOpen, Search } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';
import { filterBySearch } from '@/lib/panel-search';

export interface PanelPickerOption {
  id: string;
  name: string;
  /** Colour, grain, handle and price, as one line. */
  details: string;
}

interface PanelPickerProps {
  /** The panel shown as picked ('' = none). */
  value: string;
  options: PanelPickerOption[];
  onPick: (id: string) => void;
  'aria-label': string;
}

const optionText = (option: PanelPickerOption) => (option.details ? `${option.name} — ${option.details}` : option.name);

/**
 * The atelier's « Choisir un de mes panneaux… »: a button that opens the list
 * of saved panels with a search field on top. Typing keeps the panels whose
 * name, colour or price hold every word (see src/lib/panel-search.ts); the
 * arrows and Enter pick one from the keyboard, Escape or a click outside closes.
 */
export function PanelPicker({ value, options, onPick, 'aria-label': ariaLabel }: PanelPickerProps) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const picked = options.find((option) => option.id === value);
  const shown = useMemo(() => filterBySearch(options, query, optionText), [options, query]);

  const close = (refocus: boolean) => {
    setOpen(false);
    setQuery('');
    if (refocus) buttonRef.current?.focus();
  };

  const pick = (id: string) => {
    close(true);
    onPick(id);
  };

  // On opening: the search field takes the keyboard, the picked panel is highlighted.
  useEffect(() => {
    if (!open) return;
    const at = options.findIndex((option) => option.id === value);
    setActive(at >= 0 ? at : 0);
    searchRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A click or tap outside closes the list.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // The highlighted panel stays in view while the arrows move.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = shown[active];
      if (option) pick(option.id);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    }
  };

  return (
    <div ref={rootRef} className="relative flex-1 min-w-[180px]">
      <button
        ref={buttonRef}
        type="button"
        data-testid="panel-picker"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close(false) : setOpen(true))}
        className="w-full flex items-center gap-2 bg-studio-field border border-studio-border hover:border-studio-border-hover rounded-lg py-2 ps-2.5 pe-2.5 text-xs font-semibold text-start text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/50 cursor-pointer transition-colors"
      >
        <PackageOpen className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <span className="flex-1 min-w-0 truncate">{picked ? optionText(picked) : t('atelier.stock.presetPlaceholder')}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
      </button>

      {open && (
        <div className="absolute inset-x-0 top-full mt-1 z-30 rounded-lg border border-studio-border bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
          <div className="relative border-b border-studio-border">
            <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              data-testid="panel-picker-search"
              role="combobox"
              aria-label={t('atelier.stock.presetSearchAria')}
              aria-controls={listId}
              aria-expanded="true"
              aria-autocomplete="list"
              aria-activedescendant={shown[active] ? `${listId}-${shown[active].id}` : undefined}
              value={query}
              placeholder={t('atelier.stock.presetSearch')}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={onSearchKey}
              className="w-full bg-transparent py-2.5 ps-8 pe-3 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none"
            />
          </div>
          <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{t('atelier.stock.presetSaved')}</p>
          {shown.length === 0 ? (
            <p role="status" className="px-3 pb-3 pt-1 text-xs text-slate-500 dark:text-slate-400">{t('atelier.stock.presetNoMatch')}</p>
          ) : (
            <ul ref={listRef} id={listId} role="listbox" aria-label={ariaLabel} className="max-h-64 overflow-y-auto pb-1">
              {shown.map((option, index) => (
                <li
                  key={option.id}
                  id={`${listId}-${option.id}`}
                  data-index={index}
                  role="option"
                  aria-selected={option.id === value}
                  onPointerMove={() => setActive(index)}
                  onClick={() => pick(option.id)}
                  className={`flex items-start gap-2 px-3 py-2 text-xs cursor-pointer ${index === active ? 'bg-brand-500/10' : ''}`}
                >
                  <Check className={`w-3.5 h-3.5 mt-0.5 shrink-0 text-brand-500 ${option.id === value ? '' : 'invisible'}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{option.name}</span>
                    {option.details && <span className="text-slate-500 dark:text-slate-400"> — {option.details}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
