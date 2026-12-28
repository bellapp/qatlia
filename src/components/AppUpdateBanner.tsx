'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { RefreshCw, X } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';
import { useTyping } from '@/components/WhatsAppContact';
import {
  APP_VERSION,
  applyUpdate,
  fetchLiveVersion,
  hasWorkOnScreen,
  isNewVersion,
  isUpdatePage,
  updateWaits,
} from '@/lib/app-update';

/** Going back and forth between two apps asks the server once a minute at most. */
const CHECK_EVERY_MS = 60_000;
/** How soon the banner notices that a reading, a run or a save started or ended. */
const WAIT_POLL_MS = 1_000;

const browserFetch = (url: string, init: RequestInit) => fetch(url, init);

/** The version in production when it is not this page's, checked each time the person comes back. */
function useNewVersion(): string | null {
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    if (APP_VERSION === '') return;
    // The page has just been loaded: it is the live version.
    let checkedAt = Date.now();
    let checking = false;
    const check = async () => {
      if (document.visibilityState !== 'visible' || checking || Date.now() - checkedAt < CHECK_EVERY_MS) return;
      checking = true;
      const live = await fetchLiveVersion(browserFetch);
      checking = false;
      // No connection yet as the phone wakes up: asked again at the next return.
      if (live === null) return;
      checkedAt = Date.now();
      setFound(isNewVersion(APP_VERSION, live) ? live : null);
    };
    const onReturn = () => void check();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('pageshow', onReturn);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
    };
  }, []);
  return found;
}

export type UpdateProblem = 'offline' | 'not-kept';

export function AppUpdateBannerView({ onUpdate, onClose, problem = null, keepsWork = false, updating = false }: {
  onUpdate: () => void;
  onClose: () => void;
  problem?: UpdateProblem | null;
  /** A job is on screen: said to be kept. */
  keepsWork?: boolean;
  updating?: boolean;
}) {
  const { t, dir } = useLocale();
  const note = problem === 'offline'
    ? t('appUpdate.offline')
    : problem === 'not-kept'
    ? t('appUpdate.notKept')
    : keepsWork
    ? t('appUpdate.kept')
    : null;
  return (
    <div
      dir={dir}
      role="status"
      data-testid="app-update-banner"
      // Under the sticky header and its bar (128 px), under the dialogs (z-50 and up).
      className="fixed inset-x-4 top-[calc(8.5rem+env(safe-area-inset-top))] z-[45] mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl shadow-black/20 dark:border-studio-border dark:bg-studio-panel print:hidden"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-slate-900 dark:text-white">{t('appUpdate.text')}</p>
          {note && <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-200">{note}</p>}
        </div>
        <button
          type="button"
          aria-label={t('common.close')}
          onClick={onClose}
          className="-me-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 dark:text-slate-400"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        onClick={onUpdate}
        disabled={updating}
        // Not orange: that colour is the page's own main action (owner, 28/12/2026).
        className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200 disabled:opacity-60"
      >
        <RefreshCw className={`h-4 w-4 ${updating ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
        {t('appUpdate.cta')}
      </button>
    </div>
  );
}

/** Mounted for every page, shown on those of the app, while nothing on screen would be lost. */
export function AppUpdateBanner() {
  const version = useNewVersion();
  const [closed, setClosed] = useState<string | null>(null);
  const [problem, setProblem] = useState<UpdateProblem | null>(null);
  const [updating, setUpdating] = useState(false);
  const updatingRef = useRef(false);
  const [waits, setWaits] = useState(true);
  const typing = useTyping();
  const onPage = isUpdatePage(usePathname() ?? '');
  const offered = version !== null && version !== closed && onPage;

  useEffect(() => {
    if (!offered) return;
    const look = () => setWaits(updateWaits());
    look();
    const timer = window.setInterval(look, WAIT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [offered]);

  if (!offered || waits || typing) return null;

  const update = async () => {
    if (updatingRef.current) return;
    updatingRef.current = true;
    setUpdating(true);
    setProblem(null);
    const outcome = await applyUpdate({ fetchImpl: browserFetch, reload: () => window.location.reload() });
    if (outcome === 'reloading') return;
    updatingRef.current = false;
    setUpdating(false);
    if (outcome === 'waiting') setWaits(true);
    else setProblem(outcome);
  };

  return (
    <AppUpdateBannerView
      onUpdate={() => void update()}
      onClose={() => {
        setClosed(version);
        setProblem(null);
      }}
      problem={problem}
      keepsWork={hasWorkOnScreen()}
      updating={updating}
    />
  );
}
