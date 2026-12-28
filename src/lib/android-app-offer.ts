/**
 * The Android app, offered under a plan just made (owner, 28/12/2026): on an
 * Android phone, outside the app, until it is closed or followed once.
 *
 * Pure module: safe from a client component and a plain Node test.
 */

const KEY = 'qatlia_android_app_offer_closed';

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

export function shouldOfferAndroidApp(input: { userAgent: string; storeApp: boolean; closed: boolean }): boolean {
  return !input.storeApp && !input.closed && /Android/i.test(input.userAgent);
}
