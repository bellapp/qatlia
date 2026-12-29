'use client';

import React, { useId, useRef } from 'react';
import { useLocale } from '@/components/LocaleProvider';

interface ConfirmDialogProps {
  title: string;
  text: string;
  /** The answer that loses nothing: first, with the focus, and what Escape and a tap outside mean. */
  keepLabel: string;
  confirmLabel: string;
  onKeep: () => void;
  onConfirm: () => void;
}

/** Asks before work done by hand is lost. */
export function ConfirmDialog({ title, text, keepLabel, confirmLabel, onKeep, onConfirm }: ConfirmDialogProps) {
  const { dir } = useLocale();
  const titleId = useId();
  const textId = useId();
  const boxRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onKeep();
      return;
    }
    if (event.key !== 'Tab') return;
    // Two buttons: Tab goes from one to the other, never behind the question.
    event.preventDefault();
    const buttons = Array.from(boxRef.current?.querySelectorAll('button') ?? []);
    buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + 1) % buttons.length]?.focus();
  };

  return (
    <div dir={dir} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 print:hidden" onClick={onKeep} onKeyDown={onKeyDown}>
      <div
        ref={boxRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        data-testid="confirm-dialog"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-studio-border bg-white p-5 shadow-2xl dark:bg-studio-panel"
      >
        <h2 id={titleId} className="text-base font-black text-slate-900 dark:text-white">{title}</h2>
        <p id={textId} className="mt-2 text-sm text-slate-600 dark:text-slate-300">{text}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            autoFocus
            onClick={onKeep}
            className="min-h-11 flex-1 rounded-xl bg-brand-400 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-brand-500"
          >
            {keepLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 flex-1 rounded-xl border border-studio-border bg-studio-field px-4 text-sm font-bold text-slate-700 transition-colors hover:border-rose-500/50 dark:text-slate-200"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
