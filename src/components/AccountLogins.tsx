'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useLocale } from '@/components/LocaleProvider';

type NumberRow = { waId: string; masked: string };

/**
 * The ways into the account (spec 2026-12-19-whatsapp-connexion §3): its
 * WhatsApp numbers (link one more with « ربط CODE » sent to the bot, remove
 * one), and Google (add it to an account the bot made). Hidden until
 * migration 033 is applied (/api/account/whatsapp says `enabled: false`).
 */
export function AccountLogins({ googleTaken = false }: { googleTaken?: boolean }) {
  const { t } = useLocale();
  const [numbers, setNumbers] = useState<NumberRow[] | null>(null);
  const [hasGoogle, setHasGoogle] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (googleTaken) setMessage(t('accountPage.logins.googleTaken'));
  }, [googleTaken, t]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/whatsapp', { cache: 'no-store' });
      if (!res.ok) return;
      const body = (await res.json()) as { enabled?: boolean; numbers?: NumberRow[] };
      setNumbers(body.enabled ? body.numbers ?? [] : null);
      const { data } = await createClient().auth.getUser();
      setHasGoogle((data.user?.identities ?? []).some((identity) => identity.provider === 'google'));
    } catch {
      // The block stays hidden rather than half shown.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (numbers === null) return null;

  const linkWhatsapp = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/account/whatsapp', { method: 'POST' });
      const body = (await res.json()) as { href?: string };
      if (!res.ok || !body.href) throw new Error('no code');
      window.location.href = body.href;
    } catch {
      setMessage(t('accountPage.logins.error'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (waId: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/account/whatsapp', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waId }),
      });
      if (res.status === 409) setMessage(t('accountPage.logins.lastLogin'));
      else if (!res.ok) setMessage(t('accountPage.logins.error'));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const addGoogle = async () => {
    setBusy(true);
    setMessage(null);
    const { error } = await createClient().auth.linkIdentity({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback?redirect=/account` },
    });
    if (error) {
      setMessage(/already|exists/i.test(`${error.code ?? ''} ${error.message}`) ? t('accountPage.logins.googleTaken') : t('accountPage.logins.error'));
      setBusy(false);
    }
  };

  return (
    <section id="connexion" className="p-5 rounded-2xl bg-studio-panel/70 border border-studio-border space-y-4">
      <div className="flex items-center gap-2">
        <KeyRound className="w-4 h-4 text-brand-400" aria-hidden="true" />
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t('accountPage.logins.title')}</h2>
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-400">{t('accountPage.logins.hint')}</p>

      <ul className="space-y-2">
        {numbers.map((row) => (
          <li key={row.waId} className="flex items-center justify-between gap-3 text-sm">
            <span>
              {t('accountPage.logins.whatsapp')} <span dir="ltr">{row.masked}</span>
            </span>
            <button type="button" disabled={busy} onClick={() => void remove(row.waId)} className="text-xs font-semibold text-rose-500 hover:underline disabled:opacity-50">
              {t('accountPage.logins.remove')}
            </button>
          </li>
        ))}
        {hasGoogle && <li className="text-sm">{t('accountPage.logins.google')}</li>}
      </ul>

      {message && (
        <p role="status" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs">
          {message}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void linkWhatsapp()}
          className="py-2.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5b] text-white font-bold text-sm disabled:opacity-50"
        >
          {t('accountPage.logins.linkWhatsapp')}
        </button>
        {!hasGoogle && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void addGoogle()}
            className="py-2.5 px-4 rounded-xl bg-white dark:bg-studio-field border-2 border-brand-400 text-slate-900 dark:text-white font-bold text-sm disabled:opacity-50"
          >
            {t('accountPage.logins.addGoogle')}
          </button>
        )}
      </div>
    </section>
  );
}
