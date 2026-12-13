/**
 * Which ways to pay the credits page shows. 2026-12-02 (user decision): Cash
 * Plus and bank transfer. 2026-12-07 (user decision): the card (Creem) is
 * switched on and off from the CARD_PAYMENT_SHOWN environment variable, with
 * Cash Plus and bank transfer beside it for dirham accounts. Wafacash stays
 * hidden until the owner asks for it again.
 *
 * The server routes are unchanged: only what the customer is offered changes.
 *
 * Pure module: the caller passes the variable's value, this module reads no env.
 */

import type { CardProvider } from '@/lib/billing/config';
import { offersManualPayment, type AppCurrency } from '@/lib/currency';

/**
 * The card checkout: the pack button goes to Creem, with the card price under
 * it. On only when CARD_PAYMENT_SHOWN is "true"; unset or anything else keeps
 * the card hidden. Read on the server (GET /api/credits/checkout and the build
 * of the comparison page): a change in Vercel takes effect at the next deploy.
 */
export function cardPaymentShown(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

/**
 * Whether the credits page offers the card to this account. 2026-12-13 (user
 * decision): an account outside the dirham (Gulf, Europe, dollar) always gets
 * the card through Creem, whatever the switch: Cash Plus and bank transfer go
 * to a Moroccan account in dirhams, so without the card it could not pay at
 * all. A dirham account follows the switch. Stripe charges dirhams only, so the
 * card is forced only when Creem takes the payment. False while the account
 * currency is not known yet.
 */
export function cardOffered(
  switchOn: boolean,
  currency: AppCurrency | null,
  provider: CardProvider | null,
): boolean {
  if (switchOn) return true;
  return currency !== null && !offersManualPayment(currency) && provider === 'creem';
}

/** The RIB / IBAN block next to the Cash Plus number. */
export const RIB_SHOWN = true;
