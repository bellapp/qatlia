'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Share, SquarePlus, TextAlignStart, X } from 'lucide-react';
import { INSTALL_BUTTON, InstallCard } from '@/components/InstallCard';
import { useLocale } from '@/components/LocaleProvider';
import { useTyping } from '@/components/WhatsAppContact';
import type { OfferStorage } from '@/lib/android-app-offer';
import {
  closeInstallCard,
  isHomePage,
  isIphoneSafari,
  readInstallCardClosed,
  shouldOfferHomeScreen,
} from '@/lib/iphone-home-screen';

/**
 * « Install » on an iPhone (owner, 28/12/2026). iOS lets no site open an install
 * window: the card opens the steps, drawn, that the person does in the browser.
 */

export const browserStorage = () => window.localStorage;

/** Whether this browser can be offered the home screen; false until mounted. */
export function useHomeScreenOffer(readClosed: (storage: OfferStorage) => boolean): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const standalone =
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
    setShown(shouldOfferHomeScreen({ userAgent: navigator.userAgent, standalone, closed: readClosed(browserStorage) }));
  }, [readClosed]);
  return [shown, () => setShown(false)];
}

function Step({ name, number, text, note, children }: {
  name: string;
  number: number;
  text: string;
  note?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li data-step={name} className="flex gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-400 text-sm font-black text-slate-950" aria-hidden="true">
        {number}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-base font-bold text-slate-900 dark:text-white">{text}</p>
        {/* The drawing repeats the sentence: not read out twice. */}
        <div className="mt-2" aria-hidden="true">{children}</div>
        {note && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{note}</p>}
      </div>
    </li>
  );
}

const ROW = 'flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-studio-border bg-slate-100 dark:bg-studio-field px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-white';
const TARGET = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-2 ring-brand-500 bg-brand-400/20 text-slate-900 dark:text-white';

/** The browser's address bar, with the button to touch ringed. */
function AddressBar({ icon: Icon }: { icon: typeof Share }) {
  return (
    <div className="flex items-center gap-2 rounded-full border border-slate-200 dark:border-studio-border bg-slate-100 dark:bg-studio-field p-1.5">
      <span className={TARGET}><Icon className="h-5 w-5" /></span>
      <span dir="ltr" className="flex-1 pe-9 text-center text-sm font-semibold text-slate-900 dark:text-white">qatlia.ma</span>
    </div>
  );
}

export function IphoneInstallSteps({ safari }: { safari: boolean }) {
  const { t } = useLocale();
  const first = safari ? 1 : 0;
  return (
    <ol className="space-y-5">
      {safari && (
        <Step
          name="menu"
          number={1}
          text={t('iphoneHomeScreen.stepMenu')}
          note={
            <span className="flex items-center gap-2">
              <Share className="h-5 w-5 shrink-0" aria-hidden="true" />
              {t('iphoneHomeScreen.stepMenuNote')}
            </span>
          }
        >
          <AddressBar icon={TextAlignStart} />
        </Step>
      )}
      <Step name="share" number={first + 1} text={t(safari ? 'iphoneHomeScreen.stepShare' : 'iphoneHomeScreen.stepShareIcon')}>
        {safari ? (
          <div className={ROW}>{t('iphoneHomeScreen.share')}<Share className="h-5 w-5 shrink-0" /></div>
        ) : (
          <AddressBar icon={Share} />
        )}
      </Step>
      <Step name="add" number={first + 2} text={t('iphoneHomeScreen.stepAdd')} note={t('iphoneHomeScreen.stepAddNote')}>
        <div className={ROW}>{t('iphoneHomeScreen.addToHome')}<SquarePlus className="h-5 w-5 shrink-0" /></div>
      </Step>
      <Step name="confirm" number={first + 3} text={t('iphoneHomeScreen.stepConfirm')} note={t('iphoneHomeScreen.stepConfirmNote')}>
        <div className={ROW}>
          <span className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-192.png" alt="" width={28} height={28} className="rounded-md" />
            QatliA
          </span>
          <span className="rounded-full bg-[#007AFF] px-3 py-1 text-white">{t('iphoneHomeScreen.add')}</span>
        </div>
      </Step>
    </ol>
  );
}

/** The steps over the page. In a portal: a blurred or moved ancestor would pin it. */
export function IphoneInstallGuide({ onClose }: { onClose: () => void }) {
  const { t, dir } = useLocale();
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const before = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
      // The close button is the only control: the focus stays on it.
      if (event.key === 'Tab') {
        event.preventDefault();
        closeRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div dir={dir} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 print:hidden" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="iphone-install-guide"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[88dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-studio-border bg-white p-5 shadow-2xl dark:bg-studio-panel"
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-lg font-black text-slate-900 dark:text-white">{t('iphoneHomeScreen.guideTitle')}</h2>
          <button
            ref={closeRef}
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="-me-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 dark:text-slate-400"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <IphoneInstallSteps safari={isIphoneSafari(navigator.userAgent)} />
      </div>
    </div>,
    document.body,
  );
}

export function IphoneInstallCardView({ onClose, onHow, aboveWhatsApp = false }: {
  onClose: () => void;
  onHow: () => void;
  aboveWhatsApp?: boolean;
}) {
  const { t } = useLocale();
  return (
    <InstallCard data-testid="iphone-install-card" text={t('iphoneHomeScreen.cardText')} onClose={onClose} aboveWhatsApp={aboveWhatsApp}>
      <button type="button" onClick={onHow} className={INSTALL_BUTTON}>
        {t('iphoneHomeScreen.how')}
      </button>
    </InstallCard>
  );
}

/** The card, until it is closed once; it steps aside while a field has the keyboard. */
export function IphoneInstallCard({ aboveWhatsApp }: { aboveWhatsApp?: boolean }) {
  const [shown, hide] = useHomeScreenOffer(readInstallCardClosed);
  const [guide, setGuide] = useState(false);
  const typing = useTyping();
  if (!shown) return null;
  return (
    <>
      {!typing && (
        <IphoneInstallCardView
          aboveWhatsApp={aboveWhatsApp}
          onHow={() => setGuide(true)}
          onClose={() => {
            closeInstallCard(browserStorage);
            hide();
          }}
        />
      )}
      {guide && <IphoneInstallGuide onClose={() => setGuide(false)} />}
    </>
  );
}

/** Mounted for every page, shown on the home pages; the atelier places its own card. */
export function IphoneInstallHomeCard() {
  return isHomePage(usePathname() ?? '') ? <IphoneInstallCard aboveWhatsApp /> : null;
}
