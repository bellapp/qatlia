'use client';

import { useLocale } from '@/components/LocaleProvider';
import { whatsappLoginLink } from '@/lib/whatsapp/site-contact';

/**
 * « Se connecter avec WhatsApp » (spec 2026-12-19-whatsapp-connexion §2): the
 * bot's chat opens with the ask written; the bot answers with a one-time login
 * link (src/lib/whatsapp/login-link.ts). No Gmail, no password, and it works in
 * Facebook's and Instagram's own browser, where Google refuses to sign in.
 */
export function WhatsAppLoginButton() {
  const { t, locale } = useLocale();
  return (
    <a
      href={whatsappLoginLink(locale)}
      target="_blank"
      rel="noopener noreferrer"
      className="w-full py-3.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5b] shadow-sm text-white font-black text-base flex items-center justify-center gap-3"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
        <path d="M12.04 2a9.9 9.9 0 0 0-8.5 15l-1.4 5 5.2-1.4A9.9 9.9 0 1 0 12.04 2Zm0 18.1a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3.1.8.8-3-.2-.3a8.2 8.2 0 1 1 7 3.9Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
      </svg>
      {t('auth.whatsapp')}
    </a>
  );
}
