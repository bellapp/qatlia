/**
 * QatliA on an iPhone's home screen (owner, 28/12/2026): there is no iPhone
 * app, and iOS shows no install button. A card offers it on the home pages and
 * in the atelier, then a banner under a plan just made.
 *
 * Pure module: safe from a client component and a plain Node test.
 */

import { closeOffer, readOfferClosed, type OfferStorage } from '@/lib/android-app-offer';
import { isSocialAppBrowser } from '@/lib/open-in-chrome';

const KEY = 'qatlia_iphone_home_screen_closed';
/** Apart from the banner's: a visitor who closes the card is asked once more after a plan. */
const CARD_KEY = 'qatlia_iphone_install_card_closed';

export const readHomeScreenClosed = (storage: OfferStorage) => readOfferClosed(storage, KEY);
export const closeHomeScreenOffer = (storage: OfferStorage) => closeOffer(storage, KEY);
export const readInstallCardClosed = (storage: OfferStorage) => readOfferClosed(storage, CARD_KEY);
export const closeInstallCard = (storage: OfferStorage) => closeOffer(storage, CARD_KEY);

const HOME_PAGES: readonly string[] = ['/', '/en', '/ar', '/ar-sa'];
export const isHomePage = (pathname: string): boolean => HOME_PAGES.includes(pathname);

/**
 * Safari and the browsers built like it (Chrome on iPhone) name « Safari/ » in
 * their user agent; an app's own web view does not, and cannot add the page.
 */
export function shouldOfferHomeScreen(input: { userAgent: string; standalone: boolean; closed: boolean }): boolean {
  return (
    !input.standalone &&
    !input.closed &&
    /iPhone/.test(input.userAgent) &&
    /Safari\//.test(input.userAgent) &&
    !isSocialAppBrowser(input.userAgent)
  );
}

/** Safari itself: « Version/ » is its own, Chrome says CriOS/, Firefox FxiOS/, Edge EdgiOS/. */
export function isIphoneSafari(userAgent: string): boolean {
  return /Version\//.test(userAgent) && !/(CriOS|FxiOS|EdgiOS|OPiOS|OPT)\//.test(userAgent);
}
