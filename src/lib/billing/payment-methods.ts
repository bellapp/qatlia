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

/**
 * The card checkout: the pack button goes to Creem, with the card price under
 * it. On only when CARD_PAYMENT_SHOWN is "true"; unset or anything else keeps
 * the card hidden. Read on the server (GET /api/credits/checkout and the build
 * of the comparison page): a change in Vercel takes effect at the next deploy.
 */
export function cardPaymentShown(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

/** The RIB / IBAN block next to the Cash Plus number. */
export const RIB_SHOWN = true;
