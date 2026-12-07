/**
 * Which ways to pay the credits page shows. 2026-12-02 (user decision): Cash
 * Plus and bank transfer. 2026-12-07 (user decision): the card (Creem) is back,
 * with Cash Plus and bank transfer beside it for dirham accounts. Wafacash
 * stays hidden until the owner asks for it again.
 *
 * Turning one back on is this flag plus its words in the catalogs
 * (creditsPage.manualPaymentOnly, creditsPage.manual.step1, the wallet block).
 * The server routes are unchanged: only what the customer is offered changes.
 *
 * Pure module: no env, no I/O.
 */

/** The card checkout: the pack button goes to Creem, with the card price under it. */
export const CARD_PAYMENT_SHOWN = true;

/** The RIB / IBAN block next to the Cash Plus number. */
export const RIB_SHOWN = true;
