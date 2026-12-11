/**
 * Eastern Arabic (٠-٩) and Persian (۰-۹) digits brought to 0-9, the Arabic
 * decimal comma (٫) to a comma, the Arabic thousands mark (٬) dropped. Every
 * size check of the bot reads 0-9 only: the first prospect from abroad (+966,
 * 11/12/2026) wrote his sheet and his sizes in Eastern digits.
 */
export function toLatinDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ',')
    .replace(/٬/g, '');
}
