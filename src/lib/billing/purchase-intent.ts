/**
 * The pack a buyer chose before signing in, kept across the sign-in.
 *
 * A signed-out visitor who picks a pack is asked for an account. The sign-in
 * page used to say nothing of the pack and came back to the pack list, where
 * the buyer had to choose again. The choice now rides in the post-login
 * destination (`/credits?pack=standard`): the sign-in page reads it to show
 * what is being bought, and the purchase page opens that pack's payment.
 *
 * Pure module: no env, no network, no Next import. Safe from a client
 * component or a plain Node test.
 */

import { isPackId, type PackId } from './catalog';
import type { AppCurrency } from '../currency';

/** How the buyer asked to pay: by card, or to a Moroccan account (wallet, cash, transfer). */
export type PurchaseMethod = 'card' | 'manual';

export interface PurchaseIntent {
  packId: PackId;
  method: PurchaseMethod;
}

export const PURCHASE_PATH = '/credits';
export const PACK_PARAM = 'pack';
export const METHOD_PARAM = 'pay';

/** The purchase page, opening the payment of that pack. */
export function purchaseReturnPath(intent: PurchaseIntent): string {
  const query = new URLSearchParams({ [PACK_PARAM]: intent.packId });
  if (intent.method === 'manual') query.set(METHOD_PARAM, 'manual');
  return `${PURCHASE_PATH}?${query.toString()}`;
}

/**
 * Where a signed-out buyer goes when they pick a pack: the account page in
 * sign-up mode (Google first, which also signs an existing customer in), then
 * back to the payment of that pack. An unknown pack comes back to the list.
 */
export function signInToBuyHref(packId: unknown, method: PurchaseMethod): string {
  if (!isPackId(packId)) return `/auth/login?redirect=${PURCHASE_PATH}`;
  return `/auth/login?mode=signup&redirect=${encodeURIComponent(purchaseReturnPath({ packId, method }))}`;
}

/** The purchase named by a query string (`?pack=standard&pay=manual`), or null. */
export function purchaseIntentFromQuery(query: string | null | undefined): PurchaseIntent | null {
  if (typeof query !== 'string') return null;
  const params = new URLSearchParams(query);
  const packId = params.get(PACK_PARAM);
  if (!isPackId(packId)) return null;
  return { packId, method: params.get(METHOD_PARAM) === 'manual' ? 'manual' : 'card' };
}

/** The purchase a post-login destination comes back to, or null when it is any other page. */
export function purchaseIntentFromRedirect(redirect: string | null | undefined): PurchaseIntent | null {
  if (typeof redirect !== 'string' || !redirect.startsWith(`${PURCHASE_PATH}?`)) return null;
  return purchaseIntentFromQuery(redirect.slice(PURCHASE_PATH.length + 1));
}

/**
 * The currency a pack price is shown in: the account's, except a euro account
 * before the euro products exist, which is charged (so shown) in dollars.
 */
export function packPriceCurrency(currency: AppCurrency, euroProductsAvailable: boolean): AppCurrency {
  return currency === 'EUR' && !euroProductsAvailable ? 'USD' : currency;
}
