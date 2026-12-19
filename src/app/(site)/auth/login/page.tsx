'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { ArrowRight, Lock, Mail, User, Eye, EyeOff, Gift, ShieldCheck, Scissors } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { QatlIALogo } from '@/components/QatlIALogo';
import { LocaleSwitcher, useLocale } from '@/components/LocaleProvider';
import { authErrorKey, handleSocialAppGoogle, isExistingAccount, useInSocialAppBrowser } from '@/components/AuthModal';
import type { TranslationKey } from '@/i18n';
import { SIGNUP_FREE_CREDITS } from '@/lib/billing/policy';
import { browserSignupMetadata } from '@/lib/acquisition';
import { trackEmailSignUp, trackGoogleStart } from '@/lib/analytics-client';
import { ReferralCodeField, referralSignupMetadata } from '@/components/ReferralCodeField';
import { WhatsAppLoginButton } from '@/components/WhatsAppLoginButton';
import { useCurrency } from '@/components/currency-store';
import { CREDIT_PACKS, formatPrice, packPrice } from '@/lib/billing/catalog';
import { packPriceCurrency, purchaseIntentFromRedirect } from '@/lib/billing/purchase-intent';
import { creditPackLabelKeys } from '@/i18n/domain';

/**
 * Vision analyses granted on sign-up, read from the credit policy so the copy
 * cannot drift from what the database grants, and interpolated into the copy
 * rather than written into it, so no locale can quietly promise a different
 * number.
 */
const FREE_VISION_CREDITS = SIGNUP_FREE_CREDITS;

/** Kept in one place: the input constraint and the copy shown when it is not met. */
const MIN_PASSWORD_LENGTH = 6;

function GoogleMark() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden>
      <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.9C6.2 7.4 8.9 5 12 5z" />
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.8z" />
      <path fill="#FBBC05" d="M5.3 14.7c-.2-.7-.4-1.4-.4-2.2s.2-1.5.4-2.2L1.6 7.4C.6 9.4 0 11.6 0 14.5s.6 5.1 1.6 7.1l3.7-2.9z" />
      <path fill="#34A853" d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.4-6.7-5.3L1.6 16c1.9 3.8 5.8 7 10.4 7z" />
    </svg>
  );
}

function AuthForm() {
  const { t } = useLocale();
  const searchParams = useSearchParams();
  // /signup redirects here with ?mode=signup, so directories and the « free account »
  // buttons can open the form straight in sign-up mode.
  const [isLogin, setIsLogin] = useState(searchParams?.get('mode') !== 'signup');
  // Sign-up leads with Google (no password, no email to confirm); the email
  // form stays folded until asked for. Sign-in shows it, as in AuthModal.
  const [emailOpen, setEmailOpen] = useState(false);
  // Facebook's or Instagram's browser: Google refuses there, the email form is the way in.
  const inSocialApp = useInSocialAppBrowser();
  const showEmailForm = isLogin || emailOpen || inSocialApp;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const router = useRouter();
  const redirectTo = searchParams?.get('redirect') || '/atelier';

  // Sent here by a pack button (src/lib/billing/purchase-intent.ts): the pack
  // and its price stay in view while the account is created, and the sign-in
  // comes back to that pack's payment.
  const buying = purchaseIntentFromRedirect(redirectTo);
  const buyingPack = buying ? CREDIT_PACKS[buying.packId] : null;
  const { currency } = useCurrency();
  // Whether a euro account is charged in euros: asked as the purchase page
  // asks it, so both pages show the same price. Null until answered.
  const [euroCard, setEuroCard] = useState<boolean | null>(null);
  const buyingCurrency = currency === null || euroCard === null ? null : packPriceCurrency(currency, euroCard);

  useEffect(() => {
    if (!buyingPack) return;
    let cancelled = false;
    (async () => {
      let euro = false;
      try {
        const res = await fetch('/api/credits/checkout');
        if (res.ok) euro = (await res.json())?.euroCard === true;
      } catch {
        /* the dollar price is the one charged without the euro products */
      }
      if (!cancelled) setEuroCard(euro);
    })();
    return () => {
      cancelled = true;
    };
  }, [buyingPack]);

  useEffect(() => {
    async function checkUser() {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) router.push(redirectTo);
    }
    checkUser();
  }, [redirectTo, router]);

  useEffect(() => {
    // Coming back from Google with the Back button restores this page from the
    // browser cache as it was left: still "redirecting", every button disabled.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setOauthLoading(false);
      setLoading(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  /**
   * Supabase answers in English; the upstream string is only ever mapped, never
   * rendered, and an unrecognised failure degrades to the caller's own
   * localized fallback.
   */
  const showAuthError = (error: unknown, fallback: TranslationKey) => {
    setErrorMsg(t(authErrorKey(error, fallback), { min: MIN_PASSWORD_LENGTH }));
  };

  const handleOAuthGoogle = async () => {
    setOauthLoading(true);
    setErrorMsg(null);
    // Facebook's or Instagram's browser: Google refuses, Chrome is tried on Android.
    const social = handleSocialAppGoogle((refused) => {
      if (refused) setErrorMsg(t('auth.inAppBrowser'));
      setOauthLoading(false);
    }, 'login');
    if (social) return;
    trackGoogleStart('direct', 'login');
    const supabase = createClient();
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://qatlia.vercel.app';
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${origin}/auth/callback?redirect=${encodeURIComponent(redirectTo)}` },
      });
      if (error) throw error;
    } catch (err: unknown) {
      showAuthError(err, 'auth.googleError');
      setOauthLoading(false);
    }
  };

  const passwordMismatch = !isLogin && confirmPassword !== '' && confirmPassword !== password;

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMsg(null);
    if (!isLogin && confirmPassword !== password) {
      setErrorMsg(t('auth.errors.passwordMismatch'));
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    const supabase = createClient();

    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push(redirectTo);
        router.refresh();
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName, ...browserSignupMetadata(), ...referralSignupMetadata() } },
        });
        if (error) throw error;
        if (isExistingAccount(data.user)) {
          setErrorMsg(t('auth.errors.alreadyRegistered'));
          setIsLogin(true);
        } else if (data.session) {
          trackEmailSignUp('login', true);
          router.push(redirectTo);
          router.refresh();
        } else {
          trackEmailSignUp('login', false);
          setSuccessMsg(t('loginPage.signupPending'));
          setIsLogin(true);
        }
      }
    } catch (err: unknown) {
      showAuthError(err, 'auth.genericError');
    } finally {
      setLoading(false);
    }
  };

  const perks = [
    { icon: Gift, label: t('loginPage.perkCredits', { count: FREE_VISION_CREDITS }) },
    { icon: Scissors, label: t('loginPage.perkHistory') },
    { icon: ShieldCheck, label: t('loginPage.perkSecurity') },
  ];

  return (
    <div className="min-h-screen bg-studio-canvas text-slate-900 dark:text-slate-100 font-sans antialiased grid lg:grid-cols-2">
      <aside className="hidden lg:flex flex-col justify-between p-12 border-e border-studio-border/80 bg-[radial-gradient(1200px_circle_at_0%_0%,rgba(245,166,35,0.12),transparent_45%)]">
        <div className="flex items-center gap-3">
          <div className="text-brand-400"><QatlIALogo size="lg" /></div>
          <div>
            <p className="font-display font-extrabold text-lg tracking-tight">QatliA</p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">{t('loginPage.brandTagline')}</p>
          </div>
        </div>

        <div className="space-y-8 max-w-md">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-400/80">{t('loginPage.eyebrow')}</p>
            <h2 className="text-4xl font-black leading-tight mt-2">{t('loginPage.asideTitle')}</h2>
            <p className="text-slate-600 dark:text-slate-400 mt-3 text-sm leading-relaxed">
              {t('loginPage.asideBody')}
            </p>
          </div>
          <ul className="space-y-3 text-sm">
            {perks.map((item) => (
              <li key={item.label} className="flex items-center gap-3 text-slate-700 dark:text-slate-300">
                <span className="w-8 h-8 rounded-lg bg-studio-panel border border-studio-border flex items-center justify-center text-brand-400">
                  <item.icon className="w-4 h-4" aria-hidden="true" />
                </span>
                {item.label}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[11px] text-slate-600">{t('loginPage.asideFooter')}</p>
      </aside>

      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[420px] space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="lg:hidden flex items-center gap-3">
              <div className="text-brand-400"><QatlIALogo size="sm" /></div>
              <span className="font-display font-extrabold">QatliA</span>
            </div>
            <LocaleSwitcher className="ms-auto" />
          </div>

          {buyingPack && (
            <div data-testid="purchase-intent" className="rounded-xl border-2 border-brand-400 bg-brand-400/10 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">{t('loginPage.buyingLabel')}</p>
              <p className="mt-1 flex items-baseline justify-between gap-3 text-slate-900 dark:text-white">
                <span className="text-lg font-black">{t(creditPackLabelKeys(buyingPack.id).name)}</span>
                <span dir="ltr" translate="no" className="text-lg font-black whitespace-nowrap">
                  {buyingCurrency ? formatPrice(packPrice(buyingPack, buyingCurrency), buyingCurrency) : '…'}
                </span>
              </p>
            </div>
          )}

          <div>
            <h1 className="text-2xl font-black text-slate-900 dark:text-white">
              {buyingPack
                ? t(isLogin ? 'loginPage.titleBuyLogin' : 'loginPage.titleBuySignup')
                : isLogin ? t('nav.login') : t('loginPage.titleSignup')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {buyingPack
                ? t('loginPage.buyingNext')
                : isLogin
                  ? t('loginPage.subtitleLogin')
                  : t('loginPage.subtitleSignup', { count: FREE_VISION_CREDITS })}
            </p>
          </div>

          {errorMsg && (
            <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium">{errorMsg}</div>
          )}
          {successMsg && (
            <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium">{successMsg}</div>
          )}

          {inSocialApp && errorMsg !== t('auth.inAppBrowser') && (
            <p role="note" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs font-medium">{t('auth.inAppBrowser')}</p>
          )}

          <button
            type="button"
            onClick={handleOAuthGoogle}
            disabled={oauthLoading || loading}
            aria-busy={oauthLoading}
            className="w-full py-3.5 px-4 rounded-xl bg-white dark:bg-studio-field hover:bg-slate-100 dark:hover:bg-studio-border border-2 border-brand-400 shadow-sm text-slate-900 dark:text-white font-black text-base flex items-center justify-center gap-3 disabled:opacity-50"
          >
            <GoogleMark />
            {oauthLoading ? t('auth.googleRedirect') : t('auth.google')}
          </button>
          {!isLogin && !inSocialApp && <p className="-mt-3 text-center text-xs text-slate-600 dark:text-slate-400">{t('auth.googleHint')}</p>}

          <WhatsAppLoginButton />

          {/* A friend's code rides on both the Google button and the email form. */}
          {!isLogin && <ReferralCodeField />}

          {!showEmailForm && (
            <button
              type="button"
              onClick={() => setEmailOpen(true)}
              className="w-full text-center text-sm text-slate-600 dark:text-slate-400 underline underline-offset-4"
            >
              {t('auth.useEmail')}
            </button>
          )}

          {showEmailForm && (
          <div className="relative flex items-center">
            <div className="border-t border-studio-border w-full" />
            <span className="shrink-0 whitespace-nowrap px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-studio-canvas">{t('auth.orEmail')}</span>
          </div>
          )}

          {showEmailForm && (
          <form onSubmit={handleAuth} className="space-y-3.5">
            {!isLogin && (
              <label className="block">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">{t('auth.namePlaceholder')}</span>
                <div className="relative mt-1">
                  <User className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute start-3 top-3" aria-hidden="true" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={t('loginPage.namePlaceholder')}
                    className="w-full bg-studio-field border border-studio-border rounded-xl ps-9 pe-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-600 focus:border-brand-500/50 outline-none"
                  />
                </div>
              </label>
            )}
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">{t('auth.emailLabel')}</span>
              <div className="relative mt-1">
                <Mail className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute start-3 top-3" aria-hidden="true" />
                {/* An address is a Latin identifier whatever the page direction is. */}
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('auth.emailPlaceholder')}
                  className="w-full bg-studio-field border border-studio-border rounded-xl ps-9 pe-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-600 focus:border-brand-500/50 outline-none"
                />
              </div>
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">{t('auth.passwordPlaceholder')}</span>
              <div className="relative mt-1">
                <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute start-3 top-3" aria-hidden="true" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-studio-field border border-studio-border rounded-xl ps-9 pe-10 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-600 focus:border-brand-500/50 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute end-3 top-2.5 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:text-slate-300"
                  aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>
            {!isLogin && (
              <label className="block">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">{t('auth.confirmPasswordLabel')}</span>
                <div className="relative mt-1">
                  <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute start-3 top-3" aria-hidden="true" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    aria-invalid={passwordMismatch}
                    className={`w-full bg-studio-field border rounded-xl ps-9 pe-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-600 outline-none ${passwordMismatch ? 'border-rose-500/60' : 'border-studio-border focus:border-brand-500/50'}`}
                  />
                </div>
              </label>
            )}

            <button
              type="submit"
              disabled={loading || oauthLoading}
              aria-busy={loading}
              className="w-full py-3.5 rounded-xl bg-brand-400 hover:bg-brand-500 text-slate-950 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isLogin ? t('loginPage.submitLogin') : t('auth.submitSignup')}
              <ArrowRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
            </button>
          </form>
          )}

          <button
            type="button"
            onClick={() => {
              setIsLogin(!isLogin);
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            className="w-full text-center text-sm text-brand-400 hover:text-brand-400 font-semibold"
          >
            {isLogin
              ? t('loginPage.switchToSignup', { count: FREE_VISION_CREDITS })
              : t('auth.switchToLogin')}
          </button>

          <p className="text-center text-[11px] text-slate-600">
            <Link href="/atelier" className="hover:text-slate-600 dark:text-slate-400">
              {t('loginPage.backToAtelier')}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

function AuthFormFallback() {
  const { t } = useLocale();
  return (
    <div className="min-h-screen bg-studio-canvas flex items-center justify-center text-slate-600 dark:text-slate-400 text-sm">
      {t('common.loading')}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthFormFallback />}>
      <AuthForm />
    </Suspense>
  );
}
