/**
 * Which ways to pay the credits page shows (user decision, 2026-12-02): Cash
 * Plus only, for now. The card (Creem) is not activated yet, and bank transfer
 * and Wafacash are hidden until the owner asks for them again.
 *
 * Turning one back on is this flag plus its words in the catalogs
 * (creditsPage.manualPaymentOnly, creditsPage.manual.step1, the wallet block).
 * The server routes are unchanged: only what the customer is offered changes.
 *
 * Pure module: no env, no I/O.
 */

/** The card checkout: the pack button goes to Creem, with the card price under it. */
export const CARD_PAYMENT_SHOWN = false;

/** The RIB / IBAN block next to the Cash Plus number. */
export const RIB_SHOWN = false;
