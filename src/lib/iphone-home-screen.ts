/**
 * QatliA on an iPhone's home screen, offered under a plan just made (owner,
 * 28/12/2026): there is no iPhone app, and iOS shows no install button.
 *
 * Pure module: safe from a client component and a plain Node test.
 */

import { closeOffer, readOfferClosed, type OfferStorage } from '@/lib/android-app-offer';
import { isSocialAppBrowser } from '@/lib/open-in-chrome';

const KEY = 'qatlia_iphone_home_screen_closed';

export const readHomeScreenClosed = (storage: OfferStorage) => readOfferClosed(storage, KEY);
export const closeHomeScreenOffer = (storage: OfferStorage) => closeOffer(storage, KEY);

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
