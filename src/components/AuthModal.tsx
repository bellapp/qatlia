'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { ArrowRight, Lock, Mail, User, X, Gift, Eye, EyeOff } from 'lucide-react';
import { QatlIALogo } from '@/components/QatlIALogo';
import { useLocale } from '@/components/LocaleProvider';
import type { TranslationKey } from '@/i18n';
import { SIGNUP_FREE_CREDITS } from '@/lib/billing/policy';
import { browserSignupMetadata, loadAcquisition, withAcquisitionTags } from '@/lib/acquisition';
import { ReferralCodeField, referralSignupMetadata } from '@/components/ReferralCodeField';
import { WhatsAppLoginButton } from '@/components/WhatsAppLoginButton';
import { CHROME_HANDOFF_MS, PHOTO_CODE_SESSION_KEY, chromeHandoff, socialAppGoogleHandoff } from '@/lib/open-in-chrome';
import { isStoreAppDocument } from '@/lib/store-app';
import { trackEmailSignUp, trackGoogleStart } from '@/lib/analytics-client';

/**
 * In Facebook's or Instagram's browser, what to do before Google sign-in, which
 * Google refuses there (see src/lib/open-in-chrome.ts). Null anywhere else.
 * Shared with /auth/login.
 */
export function socialAppGoogleHandoffHere(): ReturnType<typeof socialAppGoogleHandoff> {
  try {
    return socialAppGoogleHandoff({
      userAgent: navigator.userAgent,
      // The ad's tags were taken off the address once saved here: Chrome, which
      // cannot read this browser's storage, gets them back in the link.
      pageUrl: withAcquisitionTags(window.location.href, loadAcquisition(window.localStorage, Date.now())?.tags),
      storeApp: isStoreAppDocument(),
    });
  } catch {
    return null;
  }
}

/**
 * Google sign-in in Facebook's or Instagram's browser: Chrome is tried on
 * Android; still on screen after the wait (or on an iPhone), the visitor is
 * told to use their email (`done(true)`); gone to Chrome, `done(false)`.
 * Returns false when the browser is not one of those, and the caller signs in
 * with Google as usual.
 */
export function handleSocialAppGoogle(done: (refused: boolean) => void, surface: 'modal' | 'login' = 'modal'): boolean {
  const social = socialAppGoogleHandoffHere();
  if (!social) return false;
  trackGoogleStart(social.kind, surface);
  if (social.kind === 'blocked') {
    done(true);
    return true;
  }
  window.location.href = social.url;
  setTimeout(() => done(document.visibilityState === 'visible'), CHROME_HANDOFF_MS);
  return true;
}

/** Whether this page is in Facebook's or Instagram's browser; false until mounted (server render). */
export function useInSocialAppBrowser(): boolean {
  const [inSocialApp, setInSocialApp] = useState(false);
  useEffect(() => {
    setInSocialApp(socialAppGoogleHandoffHere() !== null);
  }, []);
  return inSocialApp;
}

/** The Chrome link to open before Google sign-in, or null (see src/lib/open-in-chrome.ts). */
function chromeHandoffHere(): string | null {
  try {
    return chromeHandoff({
      userAgent: navigator.userAgent,
      origin: window.location.origin,
      photoCode: window.sessionStorage.getItem(PHOTO_CODE_SESSION_KEY),
      storeApp: isStoreAppDocument(),
    });
  } catch {
    return null;
  }
}

/**
 * Vision analyses granted on sign-up, read from the credit policy so the copy
 * cannot drift from what the database grants. It is interpolated into the copy
 * rather than written into it, so no locale can quietly promise a different
 * number.
 */
const FREE_VISION_CREDITS = SIGNUP_FREE_CREDITS;

/** Kept in one place: the input constraint and the copy shown when it is not met. */
const MIN_PASSWORD_LENGTH = 6;

/**
 * Supabase returns `code` (or `error_code`) for most auth failures. Matching on
 * the code first is what keeps the mapping stable: the English message text
 * behind a given code has changed more than once across GoTrue releases.
 */
const AUTH_ERROR_CODE_KEYS: Record<string, TranslationKey> = {
  invalid_credentials: 'auth.errors.invalidCredentials',
  user_already_exists: 'auth.errors.alreadyRegistered',
  user_already_registered: 'auth.errors.alreadyRegistered',
  email_exists: 'auth.errors.alreadyRegistered',
  email_not_confirmed: 'auth.errors.emailNotConfirmed',
  weak_password: 'auth.errors.weakPassword',
  over_request_rate_limit: 'auth.errors.rateLimited',
  over_email_send_rate_limit: 'auth.errors.rateLimited',
  over_sms_send_rate_limit: 'auth.errors.rateLimited',
};

/**
 * Fallback for the (still common) responses that carry only a message. The
 * patterns cover the wordings GoTrue has shipped for each of these failures;
 * order matters only in that the first match wins.
 */
const AUTH_ERROR_MESSAGE_KEYS: ReadonlyArray<readonly [RegExp, TranslationKey]> = [
  [/invalid login credentials|invalid email or password|invalid credentials/, 'auth.errors.invalidCredentials'],
  [/already registered|already been registered|already exists/, 'auth.errors.alreadyRegistered'],
  [/(email|address) not confirmed|confirm your email|email confirmation/, 'auth.errors.emailNotConfirmed'],
  [/password should be at least|password should contain|password is too short|password.{0,20}too short|weak password/, 'auth.errors.weakPassword'],
  [/rate limit|too many requests|for security purposes|only request this after/, 'auth.errors.rateLimited'],
];

/** HTTP status Supabase uses for throttling, whatever wording accompanies it. */
const RATE_LIMIT_STATUS = 429;

function readAuthErrorFields(error: unknown): { message: string; code: string; status: number | null } {
  if (typeof error === 'string') return { message: error.toLowerCase(), code: '', status: null };
  if (typeof error !== 'object' || error === null) return { message: '', code: '', status: null };
  const fields = error as Record<string, unknown>;
  const rawCode = typeof fields.code === 'string' ? fields.code : fields.error_code;
  return {
    message: typeof fields.message === 'string' ? fields.message.toLowerCase() : '',
    code: typeof rawCode === 'string' ? rawCode.toLowerCase() : '',
    status: typeof fields.status === 'number' ? fields.status : null,
  };
}

/**
 * Localized copy for an auth failure. The upstream message is an English server
 * string, so it is only ever read — never rendered: an error this build does not
 * recognise degrades to `fallback` (the caller's own generic message).
 */
export function authErrorKey(error: unknown, fallback: TranslationKey = 'auth.genericError'): TranslationKey {
  const { message, code, status } = readAuthErrorFields(error);
  const byCode = code ? AUTH_ERROR_CODE_KEYS[code] : undefined;
  if (byCode) return byCode;
  if (status === RATE_LIMIT_STATUS) return 'auth.errors.rateLimited';
  for (const [pattern, key] of AUTH_ERROR_MESSAGE_KEYS) {
    if (pattern.test(message)) return key;
  }
  return fallback;
}

/**
 * With email confirmation on, signing up with an address that already has an
 * account (by password or by Google) is not an error: Supabase answers with a
 * placeholder user that has no identities, sets no password and sends no email.
 */
export function isExistingAccount(user: { identities?: unknown[] } | null | undefined): boolean {
  return !!user && Array.isArray(user.identities) && user.identities.length === 0;
}

/**
 * What the visitor was doing when sign-in was asked for. The wording says it,
 * and for a scan or an optimization it promises the work is kept and resumes
 * right after sign-in (see src/lib/pending-work.ts).
 */
export type AuthPurpose = 'pdf' | 'scan' | 'optimize';

const PURPOSE_KEYS: Record<AuthPurpose, { title: TranslationKey; subtitle: TranslationKey; loginSubtitle: TranslationKey; submitLogin: TranslationKey }> = {
  pdf: { title: 'auth.defaultTitle', subtitle: 'auth.defaultSubtitle', loginSubtitle: 'auth.loginSubtitle', submitLogin: 'auth.submitLogin' },
  scan: { title: 'auth.scan.title', subtitle: 'auth.scan.subtitle', loginSubtitle: 'auth.scan.loginSubtitle', submitLogin: 'auth.scan.submitLogin' },
  optimize: { title: 'auth.optimize.title', subtitle: 'auth.optimize.subtitle', loginSubtitle: 'auth.optimize.loginSubtitle', submitLogin: 'auth.optimize.submitLogin' },
};

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialMode?: 'login' | 'signup';
  /** What sign-in is for; picks the wording. Defaults to the PDF export. */
  purpose?: AuthPurpose;
  /** Overrides the localized default heading (used by callers with their own context). */
  title?: string;
  subtitle?: string;
}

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

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialMode = 'signup',
  purpose = 'pdf',
  title,
  subtitle,
}) => {
  const { t } = useLocale();
  const keys = PURPOSE_KEYS[purpose];
  const [isLogin, setIsLogin] = useState(initialMode === 'login');
  /**
   * Signing up with Google needs no password and no email to confirm, so it is
   * the way in: the email form stays folded until asked for. Most email
   * sign-ups never came back from the confirmation email (owner, 21/11/2026).
   * Signing in shows the form, for the accounts made with an email.
   */
  const [emailOpen, setEmailOpen] = useState(false);
  /** Facebook's or Instagram's browser: Google refuses there, the email form is the way in. Known after mount. */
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
  /** Shown after a sign-up that still needs its email confirmed. */
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  /** Ties `aria-labelledby` to the heading, and stays the same for the life of the modal. */
  const headingId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  // Read through a ref so the focus/Escape effect depends on `isOpen` alone: a
  // caller passing an inline `onClose` would otherwise re-run it — and steal the
  // focus back — on every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      // Whatever opened the modal gets the caret back, even if the modal closed
      // because the sign-in succeeded rather than because it was dismissed.
      previouslyFocused?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    // Coming back from Google with the Back button restores the page from the
    // browser cache as it was left: still "redirecting", every button disabled.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setOauthLoading(false);
      setLoading(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  if (!isOpen) return null;

  const passwordMismatch = !isLogin && confirmPassword !== '' && confirmPassword !== password;

  const showAuthError = (error: unknown, fallback: TranslationKey) => {
    setErrorMsg(t(authErrorKey(error, fallback), { min: MIN_PASSWORD_LENGTH }));
  };

  const handleOAuthGoogle = () => {
    setOauthLoading(true);
    setErrorMsg(null);
    // Facebook's or Instagram's browser: Google refuses, Chrome is tried on Android.
    const social = handleSocialAppGoogle((refused) => {
      if (refused) setErrorMsg(t('auth.inAppBrowser'));
      setOauthLoading(false);
    });
    if (social) return;
    // In WhatsApp's browser on Android, Google lists none of the phone's
    // accounts: the plan opens in Chrome first. Still on screen after the
    // wait, Chrome did not open, and the sign-in goes on here as before.
    const chrome = chromeHandoffHere();
    if (chrome) {
      trackGoogleStart('whatsapp_chrome', 'modal');
      window.location.href = chrome;
      setTimeout(() => {
        if (document.visibilityState === 'visible') void signInWithGoogle();
        else setOauthLoading(false);
      }, CHROME_HANDOFF_MS);
      return;
    }
    trackGoogleStart('direct', 'modal');
    void signInWithGoogle();
  };

  const signInWithGoogle = async () => {
    const supabase = createClient();
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://qatlia.vercel.app';
      // Back to the page the visitor was on (the atelier keeps their work),
      // not the home page.
      const back = typeof window !== 'undefined' ? window.location.pathname : '/';
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${origin}/auth/callback?redirect=${encodeURIComponent(back)}` },
      });
      if (error) throw error;
    } catch (err: unknown) {
      showAuthError(err, 'auth.googleError');
      setOauthLoading(false);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLogin && confirmPassword !== password) {
      setErrorMsg(t('auth.errors.passwordMismatch'));
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const supabase = createClient();
    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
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
          return;
        }
        trackEmailSignUp('modal', data.session !== null);
        // Email confirmation is on: the account exists but nobody is signed
        // in yet. Say so instead of closing as if it had worked.
        if (!data.session) {
          setInfoMsg(t('auth.checkEmail', { email }));
          setIsLogin(true);
          setPassword('');
          setConfirmPassword('');
          return;
        }
      }
      onSuccess();
      onClose();
    } catch (err: unknown) {
      showAuthError(err, 'auth.genericError');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="relative w-full max-w-[420px] p-6 sm:p-7 rounded-3xl bg-studio-panel border border-studio-border shadow-2xl space-y-5 animate-in zoom-in-95 slide-in-from-bottom-4 duration-200 outline-none"
      >
        <button onClick={onClose} className="absolute end-4 top-4 p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:text-white rounded-full hover:bg-studio-field transition-colors" aria-label={t('common.close')}><X className="w-5 h-5" /></button>

        <div className="space-y-2 pe-8">
          <div className="text-brand-400"><QatlIALogo size="md" /></div>
          <h2 id={headingId} className="text-xl font-black text-slate-900 dark:text-white">{title ?? t(keys.title)}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isLogin
              ? t(keys.loginSubtitle)
              : subtitle ?? t(keys.subtitle, { count: FREE_VISION_CREDITS })}
          </p>
        </div>

        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-brand-400/10 border border-brand-500/20 text-brand-600 dark:text-brand-300 text-xs font-semibold">
          <Gift className="w-4 h-4 text-brand-400 shrink-0" />
          {t('auth.perk', { count: FREE_VISION_CREDITS })}
        </div>

        {errorMsg && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">{errorMsg}</div>
        )}
        {infoMsg && (
          <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs">{infoMsg}</div>
        )}

        {inSocialApp && errorMsg !== t('auth.inAppBrowser') && (
          <p role="note" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs">{t('auth.inAppBrowser')}</p>
        )}

        <button
          type="button"
          onClick={handleOAuthGoogle}
          disabled={oauthLoading || loading}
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
          <span className="shrink-0 whitespace-nowrap px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-studio-panel">{t('auth.orEmail')}</span>
        </div>
        )}

        {showEmailForm && (
        <form onSubmit={handleAuth} className="space-y-3">
          {!isLogin && (
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute start-3 top-3" aria-hidden="true" />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t('auth.namePlaceholder')}
                aria-label={t('auth.namePlaceholder')}
                className="w-full bg-studio-field border border-studio-border rounded-xl ps-9 pe-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-600 outline-none focus:border-brand-500/50"
              />
            </div>
          )}
          {/* The placeholder is a sample address, identical in every locale, so
              the accessible name has to be the field's purpose instead. */}
          <div className="relative">
            <Mail className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute start-3 top-3" aria-hidden="true" />
            <input
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('auth.emailPlaceholder')}
              aria-label={t('auth.emailLabel')}
              className="w-full bg-studio-field border border-studio-border rounded-xl ps-9 pe-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-600 outline-none focus:border-brand-500/50"
            />
          </div>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute start-3 top-3" aria-hidden="true" />
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('auth.passwordPlaceholder')}
              aria-label={t('auth.passwordPlaceholder')}
              className="w-full bg-studio-field border border-studio-border rounded-xl ps-9 pe-10 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-600 outline-none focus:border-brand-500/50"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
              aria-pressed={showPassword}
              className="absolute end-3 top-2.5 text-slate-500 dark:text-slate-400"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {!isLogin && (
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute start-3 top-3" aria-hidden="true" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t('auth.confirmPasswordLabel')}
                aria-label={t('auth.confirmPasswordLabel')}
                aria-invalid={passwordMismatch}
                className={`w-full bg-studio-field border rounded-xl ps-9 pe-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-600 outline-none ${passwordMismatch ? 'border-rose-500/60' : 'border-studio-border focus:border-brand-500/50'}`}
              />
            </div>
          )}
          <button
            type="submit"
            disabled={loading || oauthLoading}
            className="w-full py-3 rounded-xl bg-brand-400 hover:bg-brand-500 text-slate-950 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isLogin ? t(keys.submitLogin) : t('auth.submitSignup')}
            <ArrowRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
          </button>
        </form>
        )}

        <button
          type="button"
          onClick={() => {
            setIsLogin(!isLogin);
            setErrorMsg(null);
          }}
          className="w-full text-center text-sm text-brand-400 font-semibold"
        >
          {isLogin
            ? t('auth.switchToSignup', { count: FREE_VISION_CREDITS })
            : t('auth.switchToLogin')}
        </button>
      </div>
    </div>
  );
};
