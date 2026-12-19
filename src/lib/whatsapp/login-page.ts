/**
 * What the page of the login link shows (src/app/(site)/auth/whatsapp/page.tsx,
 * spec 2026-12-19-whatsapp-connexion §1): one button that posts the token, or,
 * the link used or expired, the way to ask the bot for another. Darija unless
 * the chat was in French (`l`, set by login-link.ts).
 */

import { whatsappLoginLink } from '@/lib/whatsapp/site-contact';

type Param = string | string[] | undefined;
type PageLang = 'ar' | 'fr';

export type LoginPageView =
  | { mode: 'open'; lang: PageLang; token: string; title: string; button: string }
  | { mode: 'expired'; lang: PageLang; token: null; title: string; text: string; button: string; href: string };

const first = (value: Param): string => (Array.isArray(value) ? value[0] ?? '' : value ?? '');

export function pageLang(value: Param): PageLang {
  return first(value) === 'fr' ? 'fr' : 'ar';
}

const TITLE: Record<PageLang, string> = { ar: 'الحساب ديالك فـ QatliA', fr: 'Votre compte QatliA' };
const OPEN: Record<PageLang, string> = { ar: 'افتح الحساب ديالي', fr: 'Ouvrir mon compte' };
const EXPIRED: Record<PageLang, string> = {
  ar: 'هاد الرابط سالا. طلب رابط جديد فواتساب.',
  fr: 'Ce lien a expiré. Demandez-en un nouveau sur WhatsApp.',
};
const RETRY: Record<PageLang, string> = { ar: 'حل واتساب', fr: 'Ouvrir WhatsApp' };

export function loginPageView(params: { t?: Param; l?: Param; expired?: Param }): LoginPageView {
  const lang = pageLang(params.l);
  const token = first(params.t).trim();
  if (token && first(params.expired) !== '1') {
    return { mode: 'open', lang, token, title: TITLE[lang], button: OPEN[lang] };
  }
  return {
    mode: 'expired',
    lang,
    token: null,
    title: TITLE[lang],
    text: EXPIRED[lang],
    button: RETRY[lang],
    href: whatsappLoginLink(lang),
  };
}
