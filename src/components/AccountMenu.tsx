'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { ChevronDown, Gift, KeyRound, LogOut, MessageCircle, Receipt, Smartphone, User, Zap } from 'lucide-react';
import { REFERRAL_PAGE_PATH } from '@/lib/referral';
import { useLocale } from '@/components/LocaleProvider';
import { supportWhatsAppUrl } from '@/lib/support';
import { clearPendingWork } from '@/lib/pending-work';
import { forgetAtelierDraft } from '@/lib/atelier-draft';
import { STORE_APP_URL, isStoreAppDocument, storeAppSignOutPath } from '@/lib/store-app';

interface AccountMenuProps {
  email: string;
}

export function AccountMenu({ email }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { t } = useLocale();

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    // Work kept for a sign-in must not wait for the next person on a shared computer.
    clearPendingWork(window.localStorage, window.sessionStorage);
    forgetAtelierDraft(window.sessionStorage);
    router.push(storeAppSignOutPath(isStoreAppDocument()));
    router.refresh();
  };

  const initial = (email.split('@')[0] || 'A').slice(0, 1).toUpperCase();

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 ps-1.5 pe-2 py-1.5 rounded-xl bg-studio-panel hover:bg-studio-field border border-studio-border transition-all"
        aria-expanded={open}
        aria-label={t('account.menuAria', { email })}
      >
        <span className="w-7 h-7 rounded-lg bg-brand-500/15 text-brand-400 text-xs font-black flex items-center justify-center">
          {initial}
        </span>
        <span className="hidden sm:block text-xs text-slate-700 dark:text-slate-300 font-medium truncate max-w-[140px]">{email}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute end-0 mt-2 w-56 rounded-2xl bg-studio-panel border border-studio-border shadow-2xl shadow-black/40 py-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="px-3 py-2 border-b border-studio-border">
            <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">{t('account.sectionTitle')}</p>
            <p className="text-xs text-slate-800 dark:text-slate-200 truncate mt-0.5">{email}</p>
          </div>
          {/* Buying is the entry artisans look for, so it comes first and carries
              the same accent and bolt as the balance badge. Hidden in the Play
              Store app, which sells nothing. */}
          <Link
            href="/credits"
            data-sells=""
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 mx-1.5 my-1 px-2.5 py-2 rounded-lg bg-brand-400/10 border border-brand-500/25 text-xs font-bold text-brand-400 hover:bg-brand-500/15 transition-colors"
          >
            <Zap className="w-3.5 h-3.5 fill-brand-400 text-brand-400" aria-hidden="true" />
            {t('account.buyCredits')}
          </Link>
          <Link
            href="/account/credits"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-studio-field/60 transition-colors"
          >
            <Receipt className="w-3.5 h-3.5 text-brand-400" />
            {t('account.creditsUsage')}
          </Link>
          {/* Parrainage pays in credits bought outside Google Play: hidden in the
              Play Store app until Google has accepted it (docs/adr/0001). */}
          <Link
            href={REFERRAL_PAGE_PATH}
            data-sells=""
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-studio-field/60 transition-colors"
          >
            <Gift className="w-3.5 h-3.5 text-brand-400" aria-hidden="true" />
            {t('account.referral')}
          </Link>
          <div className="my-1 border-t border-studio-border" />
          <Link
            href="/account"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-studio-field/60 transition-colors"
          >
            <User className="w-3.5 h-3.5 text-brand-400" />
            {t('account.myAccount')}
          </Link>
          <Link
            href="/account#password"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-studio-field/60 transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5 text-brand-400" />
            {t('account.changePassword')}
          </Link>
          {/* Customers come straight to the atelier and never see the landing's link. */}
          <a
            href={STORE_APP_URL}
            data-get-app=""
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-studio-field/60 transition-colors"
          >
            <Smartphone className="w-3.5 h-3.5 text-brand-400" aria-hidden="true" />
            {t('androidApp.link')}
          </a>
          <a
            href={supportWhatsAppUrl(t('support.prefill'))}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-studio-field/60 transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5 text-brand-400" />
            {t('support.menuEntry')}
          </a>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-rose-300 hover:bg-rose-500/10 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t('account.logout')}
          </button>
        </div>
      )}
    </div>
  );
}