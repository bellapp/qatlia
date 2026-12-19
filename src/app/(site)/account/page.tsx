'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { clearPendingWork } from '@/lib/pending-work';
import { forgetAtelierDraft } from '@/lib/atelier-draft';
import { ArrowLeft, Building2, Coins, KeyRound, LogOut, Shield, Zap } from 'lucide-react';
import { AccountMenu } from '@/components/AccountMenu';
import { CREDIT_BADGE_TONES, useCreditLevel } from '@/components/useCreditLevel';
import { useStoreApp } from '@/components/useStoreApp';
import { isStoreAppDocument, storeAppCopyKey, storeAppSignOutPath } from '@/lib/store-app';
import { QatlIALogo } from '@/components/QatlIALogo';
import { LocaleSwitcher, useLocale } from '@/components/LocaleProvider';
import { CurrencySwitcher } from '@/components/CurrencySwitcher';
import { BusinessIdentityForm } from '@/components/BusinessIdentityForm';
import { authErrorKey } from '@/components/AuthModal';
import { AccountLogins } from '@/components/AccountLogins';
import { botNumber, maskNumber } from '@/lib/account-logins';

/** Kept in one place: the input constraint and the copy shown when it is not met. */
const MIN_PASSWORD_LENGTH = 6;

export default function AccountPage() {
  const router = useRouter();
  const { t, n } = useLocale();
  const inApp = useStoreApp();
  const [email, setEmail] = useState<string | null>(null);
  // null until the real balance is read from the profile.
  const [credits, setCredits] = useState<number | null>(null);
  const creditLevel = useCreditLevel(credits);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // « Ajouter Google » with a Google account that already has its own QatliA
  // account: the sign-in return says so (src/app/(site)/auth/callback/route.ts).
  const [googleTaken, setGoogleTaken] = useState(false);
  useEffect(() => {
    setGoogleTaken(new URLSearchParams(window.location.search).get('google') === 'taken');
  }, []);

  useEffect(() => {
    async function load() {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push('/auth/login?redirect=/account');
        return;
      }
      setEmail(user.email || null);
      try { const { data: p } = await supabase.from('profiles').select('credits').eq('id', user.id).single(); if (p && typeof p.credits === 'number') setCredits(p.credits); } catch {/* balance stays unknown rather than being invented */}
    }
    load();
  }, [router]);

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdErr(null);
    setPwdMsg(null);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setPwdErr(t('accountPage.errors.tooShort', { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    if (password !== confirm) {
      setPwdErr(t('accountPage.errors.mismatch'));
      return;
    }
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      // Supabase answers in English: the failure is mapped to the artisan's own
      // language, and an unrecognised one degrades to the generic copy.
      setPwdErr(t(authErrorKey(error, 'accountPage.errors.generic'), { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    setPassword('');
    setConfirm('');
    setPwdMsg(t('accountPage.passwordUpdated'));
  };

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    // Work kept for a sign-in must not wait for the next person on a shared computer.
    clearPendingWork(window.localStorage, window.sessionStorage);
    forgetAtelierDraft(window.sessionStorage);
    router.push(storeAppSignOutPath(isStoreAppDocument()));
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-studio-canvas text-slate-900 dark:text-slate-100 font-sans antialiased">
      <header className="sticky top-0 z-40 border-b border-studio-border/70 bg-studio-canvas/70 backdrop-blur-2xl backdrop-saturate-150">
        <div className="max-w-4xl mx-auto flex items-center justify-between px-4 sm:px-8 h-16">
          <div className="flex items-center gap-3">
            <Link href="/atelier" className="flex items-center gap-2 px-3 py-2 rounded-xl bg-studio-panel border border-studio-border text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-studio-field transition-all">
            <ArrowLeft className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
              {t('historyPage.backToAtelier')}
            </Link>
            <div className="text-brand-400">
              <QatlIALogo size="sm" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LocaleSwitcher />
            <Link
              href={inApp ? '/account/credits' : '/credits'}
              aria-label={`${t('atelier.header.creditsAria')}: ${credits === null ? '—' : n(credits)}`}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all ${CREDIT_BADGE_TONES[creditLevel].box}`}
            >
              <Zap className={`w-3.5 h-3.5 ${CREDIT_BADGE_TONES[creditLevel].icon}`} aria-hidden="true" />
              <span dir="ltr" className="font-mono font-bold">{credits === null ? '—' : n(credits)}</span>
            </Link>
            {email && <AccountMenu email={email} />}
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-400/80">{t('accountPage.eyebrow')}</p>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white mt-1">{t('accountPage.title')}</h1>
          {/* An address is a Latin identifier whatever the page direction is. A
              bot account's technical address is shown as its number. */}
          <p dir="ltr" className="text-sm text-slate-600 dark:text-slate-400 mt-1 text-start">
            {botNumber(email) ? `WhatsApp ${maskNumber(botNumber(email) as string)}` : email}
          </p>
        </div>

        {/* Its WhatsApp numbers and Google (spec 2026-12-19-whatsapp-connexion §3). */}
        <AccountLogins googleTaken={googleTaken} />

        {/* The business identity printed on the cut plans and quotes. */}
        <section id="entreprise" className="p-5 rounded-2xl bg-studio-panel/70 border border-studio-border space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-brand-400" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t('accountPage.business.title')}</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">{t('accountPage.business.hint')}</p>
          <BusinessIdentityForm />
        </section>

        {/* One currency for the whole account, assigned from the country on
            the first visit; the artisan can change it here. */}
        <section id="currency" className="p-5 rounded-2xl bg-studio-panel/70 border border-studio-border space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Coins className="w-4 h-4 text-brand-400" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t('accountPage.currencyTitle')}</h2>
            </div>
            <CurrencySwitcher />
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">{t(storeAppCopyKey('accountPage.currencyHint', inApp))}</p>
        </section>

        <section id="password"className="p-5 rounded-2xl bg-studio-panel/70 border border-studio-border space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-brand-400" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t('account.changePassword')}</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            {t('accountPage.googleNote')}
          </p>
          <form onSubmit={handlePassword} className="grid sm:grid-cols-2 gap-3">
            <input
              type="password"
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('accountPage.newPassword')}
              aria-label={t('accountPage.newPassword')}
              className="px-3 py-2.5 rounded-xl bg-studio-field border border-studio-border text-sm outline-none focus:border-brand-500/50"
            />
            <input
              type="password"
              minLength={MIN_PASSWORD_LENGTH}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder={t('accountPage.confirmPassword')}
              aria-label={t('accountPage.confirmPasswordAria')}
              className="px-3 py-2.5 rounded-xl bg-studio-field border border-studio-border text-sm outline-none focus:border-brand-500/50"
            />
            <button
              type="submit"
              disabled={saving}
              aria-busy={saving}
              className="sm:col-span-2 py-2.5 rounded-xl bg-brand-400 hover:bg-brand-500 text-slate-950 font-black text-xs disabled:opacity-50"
            >
              {saving ? t('accountPage.saving') : t('accountPage.submit')}
            </button>
          </form>
          {pwdErr && <p role="alert" className="text-xs text-rose-300">{pwdErr}</p>}
          {pwdMsg && <p role="status" className="text-xs text-emerald-400">{pwdMsg}</p>}
        </section>

        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-rose-500/30 text-rose-300 text-xs font-semibold hover:bg-rose-500/10"
        >
          <LogOut className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
          {t('account.logout')}
        </button>
      </main>
    </div>
  );
}
