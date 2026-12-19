/**
 * The ways into an account (spec 2026-12-19-whatsapp-connexion §3): Google, a
 * real e-mail, and its WhatsApp numbers (several since migration 033). Pure.
 */

const BOT_DOMAIN = '@whatsapp.qatlia.ma';

/** The technical address of an account the WhatsApp bot made (src/lib/whatsapp/account.ts). */
export function isBotEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.toLowerCase().endsWith(BOT_DOMAIN);
}

/** The number a bot account was made for, from its technical address; null otherwise. */
export function botNumber(email: string | null | undefined): string | null {
  return isBotEmail(email) ? (email as string).slice(0, -BOT_DOMAIN.length).replace(/\D/g, '') : null;
}

/** +212 6•• ••• 530 */
export function maskNumber(waId: string): string {
  const digits = waId.replace(/\D/g, '');
  return `+${digits.slice(0, 3)} ${digits.slice(3, 4)}•• ••• ${digits.slice(-3)}`;
}

/**
 * A number may go unless it is the last way in (no Google, no real e-mail), or
 * the number the bot made the account for: at its next sheet the bot would
 * find the account again by its address and link it back.
 */
export function canRemoveNumber(input: { numbers: number; hasGoogle: boolean; hasRealEmail: boolean; ownNumber: boolean }): boolean {
  if (input.ownNumber) return false;
  return input.numbers > 1 || input.hasGoogle || input.hasRealEmail;
}
