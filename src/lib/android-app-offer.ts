/**
 * The Android app, offered by a card on the home pages (owner, 29/12/2026) and
 * by a banner under a plan just made (28/12/2026): on an Android phone, outside
 * the app, until it is closed or followed once.
 *
 * Pure module: safe from a client component and a plain Node test.
 */

const KEY = 'qatlia_android_app_offer_closed';
/** Apart from the banner's: a visitor who closes the card is asked once more after a plan. */
const CARD_KEY = 'qatlia_android_install_card_closed';

/** A getter: merely reading `window.localStorage` throws when the browser blocks it. */
export type OfferStorage = () => Pick<Storage, 'getItem' | 'setItem'>;

export function readOfferClosed(storage: OfferStorage, key = KEY): boolean {
  try {
    return storage().getItem(key) === '1';
  } catch {
    return false;
  }
}

export function closeOffer(storage: OfferStorage, key = KEY): void {
  try {
    storage().setItem(key, '1');
  } catch {
    /* blocked storage: the offer simply comes back with the next plan */
  }
}

export const readAndroidCardClosed = (storage: OfferStorage) => readOfferClosed(storage, CARD_KEY);
export const closeAndroidCard = (storage: OfferStorage) => closeOffer(storage, CARD_KEY);

/** The listing was opened from the card, or the app is there: neither the card nor the banner has anything left to say. */
export function endAndroidOffers(storage: OfferStorage): void {
  closeAndroidCard(storage);
  closeOffer(storage);
}

export function shouldOfferAndroidApp(input: { userAgent: string; storeApp: boolean; closed: boolean }): boolean {
  return !input.storeApp && !input.closed && /Android/i.test(input.userAgent);
}
