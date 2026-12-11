'use client';

import { useRouter } from 'next/navigation';
import { useState, useEffect, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { FieldError, Label } from '@/components/ui/Label';
import { ApiError, api } from '@/lib/api';
import { withAlpha } from '@/lib/color';
import { sanitizeNextPath } from '@/lib/sessionGuard';
import type { Me } from '@/lib/types';
import Link from 'next/link';
import { siteFontClass } from '@/components/site/fonts';
import { HomeButton } from '@/components/site/AuthShell';
import { SiteSound } from '@/components/site/SiteSound';
import { isMockMode } from '@/lib/mock/mockFetch';
import { PRODUCT } from '@/config/InfAIraSocial';
import { ForgotPasswordForm } from '@/app/forgot-password/ForgotPasswordForm';

// The password step returns either a full session (Me) or, when the
// account has TOTP enrolled, this instead (platform-security-hardening
// task 2.3) — no session cookie yet, pendingToken must reach
// /auth/login/2fa or /auth/login/recovery-code within 5 minutes.
interface TwoFactorRequired {
  twoFactorRequired: true;
  pendingToken: string;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  // Two-factor step (shown after password when the account has TOTP
  // enrolled) — see TwoFactorRequired above.
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [pendingToken, setPendingToken] = useState('');
  const [code, setCode] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [rememberBrowser, setRememberBrowser] = useState(false);

  // Onboarding links here with the new account's address (?email=). Read from window.location, like ?next below.
  useEffect(() => {
    const known = new URLSearchParams(window.location.search).get('email');
    if (known) setEmail(known);
  }, []);

  const [postBrand, setPostBrand] = useState<string | null>(null);

  function completeLogin(me: Me) {
    // A dead-session redirect (idle timeout, revoked session) tags the
    // login URL with ?next=<path they were on> — read via window.location
    // rather than useSearchParams so this stays a plain client page with
    // no Suspense boundary. Sanitized again here even though the server
    // side already validated it, since nothing stops a user from editing
    // the URL by hand.
    const next = sanitizeNextPath(new URLSearchParams(window.location.search).get('next'));
    if (next) {
      router.push(next);
    } else if (me.studioId) {
      // studio_admin and studio_staff are both scoped to one studio —
      // only super_admin (no studioId) belongs on the bare /admin/studios
      // list, which is super-admin-only and 403s for anyone else.
      setPostBrand(me.studio?.brandColor ?? null);
      router.push(`/admin/studios/${me.studioId}`);
    } else {
      router.push('/admin/studios');
    }
    router.refresh();
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await api<Me | TwoFactorRequired>('/api/v1/auth/login', {
        method: 'POST',
        json: { email, password },
      });
      if ('twoFactorRequired' in result && result.twoFactorRequired) {
        setPendingToken(result.pendingToken);
        setStep('code');
        return;
      }
      completeLogin(result as Me);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'account_inactive' || err.code === 'role_inactive')) {
        setError('Your account is turned off. Ask your business admin to turn it back on.');
      } else if (err instanceof ApiError && err.status === 401) {
        setError('Invalid email or password.');
      } else {
        setError('Could not sign in. Try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function onSubmitCode(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const path = useRecoveryCode ? '/api/v1/auth/login/recovery-code' : '/api/v1/auth/login/2fa';
      const me = await api<Me>(path, {
        method: 'POST',
        json: { pendingToken, code, rememberBrowser },
      });
      completeLogin(me);
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) {
        setError('Too many wrong codes — locked for 15 minutes. Try again later.');
      } else if (err instanceof ApiError && (err.status === 401 || err.status === 422)) {
        setError(useRecoveryCode ? 'Invalid or already-used recovery code.' : 'Invalid or expired code.');
      } else {
        setError('Could not verify. Try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function backToPassword() {
    setStep('password');
    setCode('');
    setError(null);
    setUseRecoveryCode(false);
  }

  const themeStyle: CSSProperties = postBrand
    ? ({
        ['--brand' as string]: postBrand,
        ['--brand-soft' as string]: withAlpha(postBrand, 0.08),
        ['--brand-softer' as string]: withAlpha(postBrand, 0.16),
        ['--brand-onbrand' as string]: '#ffffff',
      } as CSSProperties)
    : {};

  const inputCls = 'h-[54px] rounded-[14px] border-slate-200 bg-white text-[16px] text-site-ink placeholder:text-slate-400 focus-visible:border-site-ink focus-visible:ring-4 focus-visible:ring-site-sky focus-visible:ring-offset-0';
  const labelCls = 'text-[16px] font-medium text-site-ink';
  // Platform accent (same token every other primary button uses — ink by default,
  // per-tenant customizable), not a page-scoped blue.
  const buttonCls = 'h-[56px] w-full rounded-full bg-[var(--accent,#121318)] text-[18px] font-medium text-[var(--accent-ink,#fff)] shadow-none hover:opacity-90 hover:-translate-y-px';

  return (
    <main className={`${siteFontClass} relative flex min-h-[100svh] flex-col items-center overflow-hidden bg-site-paper text-site-ink xl:items-stretch`} style={themeStyle}>
      <SiteSound />

      {/* Full-bleed background, scaled to fill the whole screen (cropping is fine here — the
          reserved sky space on the right crops away first, before the headline or the studio
          scene on the left does), anchored top-left so that's what happens. Below `xl` there's no
          room for it to read correctly, so it's swapped for a plain paper background with real
          text instead. Fitness-studio-themed art (requested in place of the earlier generic shop
          scene) — its own headline/subtext/feature callouts are baked into the image itself. The
          fill color is the site's own paper background (same tone as the marketing site), not the
          image's own sky blue, since `bg-contain` leaves the area around the image exposed on
          wide screens. */}
      <div
        aria-hidden
        className="absolute inset-0 hidden bg-site-paper bg-contain bg-left-top bg-no-repeat xl:block"
        style={{ backgroundImage: "url('/login-fitness-studio.png')" }}
      />

      <div className="relative z-10 flex w-full items-center justify-between px-6 py-6 xl:absolute xl:inset-x-0 xl:top-0">
        {/* A frosted glass badge (same site-glass treatment as the card/header pill elsewhere)
            around the wordmark reads as an intentional plate, not a sticker — and it's nudged
            down/right off the corner so it isn't flush against the viewport edge. */}
        <Link href="/" tabIndex={-1} className="site-glass ml-2 mt-2 inline-flex items-center rounded-2xl p-2 xl:ml-3 xl:mt-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- fixed brand artwork */}
          <img src="/logo-script.webp" alt={PRODUCT.name} className="h-10 w-auto xl:h-12" />
        </Link>
        <HomeButton />
      </div>

      {/* Mobile/tablet fallback (<lg): the background image is hidden there, so the headline it
          would otherwise carry is rendered as real text instead of being lost. */}
      <div className="mt-24 px-6 text-center xl:hidden">
        <h1 className="font-display text-[clamp(30px,8vw,44px)] leading-[1.05] tracking-[-0.02em] text-site-ink2">
          Welcome back, <em className="italic">coach</em>.
        </h1>
        <p className="mx-auto mt-3 max-w-[360px] text-[15px] leading-[1.5] text-slate-600">
          Your studio is already in motion. Manage your leads, members, classes, and campaigns — all in one place.
        </p>
      </div>

      {/* Card: sits in the image's empty sky space on desktop (right-aligned), centers on mobile. */}
      <section className="relative z-10 mx-auto mt-10 mb-10 flex w-full max-w-[440px] flex-1 flex-col rounded-2xl bg-[#FAF8F5] px-6 py-8 shadow-xl sm:px-9 sm:py-10 xl:mx-0 xl:mr-[7%] xl:ml-auto xl:mt-36 xl:flex-none">
          <div className="w-full">
            {step === 'password' ? (
              <>
                <h2 className="font-display text-[28px] leading-none tracking-[-0.02em] text-[#1B2142]">Login</h2>
                <p className="mt-3 text-[15px] text-slate-500">Welcome back!</p>

                {/* Demo mode (UI/UX testing): no credentials needed — skip the browser's required/email checks so a bare "Log in" click signs in. */}
                <form onSubmit={onSubmit} noValidate={isMockMode()} className="mt-[clamp(20px,4vh,40px)] space-y-[clamp(16px,2.6vh,24px)]">
                  <div className="space-y-2.5">
                    <Label htmlFor="email" className={labelCls}>Email address</Label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" />
                      <Input
                        id="email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@company.com"
                        className={`${inputCls} pl-[52px] pr-4`}
                        suppressHydrationWarning
                      />
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <Label htmlFor="password" className={labelCls}>Password</Label>
                      {/* Opens as a modal over this same page (not a navigation to /forgot-password) — carries the typed email straight in. */}
                      <button type="button" onClick={() => setShowForgotPassword(true)} className="text-[16px] font-medium text-site-ink underline-offset-4 hover:underline">
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" />
                      <Input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className={`${inputCls} pl-[52px] pr-12`}
                        suppressHydrationWarning
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-500 transition hover:text-site-ink"
                        onClick={() => setShowPassword((value) => !value)}
                      >
                        {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                      </button>
                    </div>
                  </div>
                  <FieldError message={error ?? undefined} />
                  <Button
                    type="submit"
                    className={buttonCls}
                    size="lg"
                    loading={submitting}
                    suppressHydrationWarning
                  >
                    Log in
                  </Button>
                </form>
                <p className="mt-[clamp(20px,4vh,40px)] text-center text-[18px] text-slate-500">
                  Don’t have an account? <Link href="/pricing" className="font-semibold text-site-ink underline-offset-4 hover:underline">Sign up</Link>
                </p>
              </>
            ) : (
              <>
                <button type="button" onClick={backToPassword} className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-site-ink">
                  <ArrowLeft className="h-3.5 w-3.5" /> Back
                </button>
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-site-mint"><ShieldCheck className="h-5 w-5" /></span>
                <h2 className="mt-5 font-display text-[28px] leading-none tracking-[-0.02em] text-site-ink2">
                  {useRecoveryCode ? 'Enter a recovery code' : 'Enter your code'}
                </h2>
                <p className="mt-3 text-[15px] leading-relaxed text-slate-500">
                  {useRecoveryCode
                    ? 'One of the 10 one-time codes you saved when you set up two-factor authentication.'
                    : 'Open your authenticator app and enter the 6-digit code for this account.'}
                </p>

                <form onSubmit={onSubmitCode} className="mt-8 space-y-5">
                  <div className="space-y-1.5">
                    <Label htmlFor="code" className={labelCls}>
                      {useRecoveryCode ? 'Recovery code' : 'Authentication code'}
                    </Label>
                    <Input
                      id="code"
                      type="text"
                      inputMode={useRecoveryCode ? 'text' : 'numeric'}
                      autoComplete="one-time-code"
                      autoFocus
                      required
                      value={code}
                      onChange={(e) => setCode(useRecoveryCode ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder={useRecoveryCode ? 'xxxx-xxxx' : '123456'}
                      className={`${inputCls} px-4 text-center text-lg tracking-[0.3em]`}
                      suppressHydrationWarning
                    />
                  </div>

                  <label className="flex cursor-pointer items-center gap-2.5 text-[14px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={rememberBrowser}
                      onChange={(e) => setRememberBrowser(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 accent-[#121318]"
                    />
                    Remember this browser for 14 days
                  </label>

                  <FieldError message={error ?? undefined} />
                  <Button
                    type="submit"
                    className={buttonCls}
                    size="lg"
                    loading={submitting}
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                    suppressHydrationWarning
                  >
                    Verify
                  </Button>

                  <button
                    type="button"
                    onClick={() => {
                      setUseRecoveryCode((v) => !v);
                      setCode('');
                      setError(null);
                    }}
                    className="flex w-full items-center justify-center gap-1.5 text-[13px] font-medium text-site-ink underline-offset-4 hover:underline"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {useRecoveryCode ? 'Use my authenticator app instead' : 'Lost your phone? Use a recovery code'}
                  </button>
                </form>
              </>
            )}
          </div>
      </section>

      {showForgotPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setShowForgotPassword(false)}>
          <div
            role="dialog"
            aria-modal="true"
            className="site-shadow-block w-full max-w-[420px] rounded-[28px] bg-white p-6 sm:p-[clamp(24px,4vh,36px)]"
            onClick={(e) => e.stopPropagation()}
          >
            <ForgotPasswordForm initialEmail={email} onBack={() => setShowForgotPassword(false)} />
          </div>
        </div>
      )}
    </main>
  );
}
