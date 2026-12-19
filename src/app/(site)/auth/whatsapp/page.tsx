import type { Metadata } from 'next';
import { loginPageView } from '@/lib/whatsapp/login-page';

/**
 * The page of the login link the bot sends (src/lib/whatsapp/login-link.ts,
 * spec 2026-12-19-whatsapp-connexion §1). Opening it does nothing: a link
 * preview or a phone's security scan must not use the one-time token. The tap
 * on the button posts it to ./confirm, which logs in. Owner's choice, 19/12.
 * PostHog sends nothing from here (src/lib/analytics.ts SILENT_PREFIXES).
 */

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'QatliA',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

type SearchParams = Record<string, string | string[] | undefined>;

export default function WhatsAppLoginPage({ searchParams }: { searchParams: SearchParams }) {
  const view = loginPageView({ t: searchParams.t, l: searchParams.l, expired: searchParams.expired });
  const dir = view.lang === 'ar' ? 'rtl' : 'ltr';
  const button =
    'w-full rounded-2xl bg-[#25D366] px-6 py-5 text-xl font-black text-white shadow-lg transition active:scale-[0.98] hover:bg-[#1ebe5b]';

  return (
    <main dir={dir} lang={view.lang} className="min-h-screen flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm text-center space-y-8">
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">{view.title}</h1>
        {view.mode === 'open' ? (
          <form method="post" action="/auth/whatsapp/confirm">
            <input type="hidden" name="t" value={view.token} />
            <input type="hidden" name="l" value={view.lang} />
            <button type="submit" className={button}>
              🔑 {view.button}
            </button>
          </form>
        ) : (
          <>
            <p className="text-lg text-slate-700 dark:text-slate-300">{view.text}</p>
            <a href={view.href} className={`block ${button}`}>
              {view.button}
            </a>
          </>
        )}
      </div>
    </main>
  );
}
