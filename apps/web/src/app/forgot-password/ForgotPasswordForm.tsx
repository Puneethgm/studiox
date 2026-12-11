'use client';

// Demo mode: this page renders outside AppShell. api() answers from the mock by itself; the import keeps window.fetch patched too (a no-op otherwise).
import '@/lib/mock/installMockFetch';

import { useEffect, useState } from 'react';
import { ArrowLeft, Mail } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { FieldError, Label } from '@/components/ui/Label';
import { api } from '@/lib/api';
import { AUTH_BODY, AUTH_INPUT, AUTH_LABEL, AUTH_PRIMARY, AUTH_SECONDARY, AuthBackLink, AuthTile, AuthTitle } from '@/components/site/AuthCardParts';

const COOLDOWN_SECONDS = 30;
const SEND_FAILED = 'Couldn’t send the email. Try again.';

interface ForgotPasswordFormProps {
  /** When rendered inside /login's modal, the email already typed there — skips useSearchParams. */
  initialEmail?: string;
  /** When rendered inside /login's modal: closes the modal instead of navigating to /login (already there). */
  onBack?: () => void;
}

export function ForgotPasswordForm({ initialEmail, onBack }: ForgotPasswordFormProps = {}) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const [refocus, setRefocus] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Standalone /forgot-password route: /login's "Forgot password?" link carries the typed email
  // as ?email=. Read via window.location rather than useSearchParams, same reasoning as /login's
  // own ?next= handling — keeps this a plain client component with no Suspense boundary required,
  // so it can also be rendered directly inside /login's own modal (initialEmail covers that case).
  useEffect(() => {
    if (initialEmail) return;
    const known = new URLSearchParams(window.location.search).get('email');
    if (known) setEmail(known);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once on mount, like /login's own ?next= effect
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  /** Same answer whether or not the account exists: a 404 from the API looks exactly like a 2xx (no account enumeration). */
  async function send(again: boolean) {
    setSubmitting(true);
    setError(null);
    setResent(false);
    try {
      await api('/api/v1/auth/forgot-password', { method: 'POST', json: { email: email.trim() } });
    } catch (err) {
      if ((err as { status?: number })?.status !== 404) {
        setError(SEND_FAILED);
        setSubmitting(false);
        return;
      }
    }
    setSent(true);
    setResent(again);
    setCooldown(COOLDOWN_SECONDS);
    setSubmitting(false);
  }

  if (sent) {
    return (
      <div className="text-center">
        <AuthTile icon={Mail} tone="sky" />
        <AuthTitle>Check your email</AuthTitle>
        <p className={AUTH_BODY}>
          If an account exists for <span className="break-all font-semibold text-site-ink">{email.trim()}</span>, we’ve sent a link to reset your password. It’s valid for 1 hour and works once.
        </p>
        <div className="mt-8 space-y-3">
          <Button type="button" variant="secondary" size="lg" className={AUTH_SECONDARY} loading={submitting} disabled={cooldown > 0} onClick={() => void send(true)}>
            {cooldown > 0 ? `Resend in ${cooldown} s` : 'Resend link'}
          </Button>
          <Button type="button" variant="ghost" size="lg" className={AUTH_SECONDARY} onClick={() => { setSent(false); setError(null); setResent(false); setRefocus(true); }}>
            Use a different email
          </Button>
        </div>
        {resent && !error && <p role="status" className="mt-4 text-xs font-medium text-emerald-700">We’ve sent the link again.</p>}
        {error && <p role="alert" className="mt-4 text-xs font-medium text-red-600">{error}</p>}
        {onBack ? (
          <button type="button" onClick={onBack} className="mt-8 flex w-full items-center justify-center gap-2 text-[14px] font-medium text-slate-500 transition-colors hover:text-site-ink">
            <ArrowLeft className="h-4 w-4" /> Back to sign in
          </button>
        ) : (
          <AuthBackLink href="/login" className="mt-6">Back to sign in</AuthBackLink>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="mb-10 text-center">
        <AuthTitle>Forgot password?</AuthTitle>
        <p className={AUTH_BODY}>Enter your email and we’ll send you a link to reset it.</p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(false); }} className="space-y-6">
        <div className="space-y-2.5">
          <Label htmlFor="email" className={AUTH_LABEL}>Email address</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            autoFocus={refocus}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className={AUTH_INPUT}
          />
        </div>
        <FieldError message={error ?? undefined} />
        <Button type="submit" className={AUTH_PRIMARY} size="lg" loading={submitting}>
          Send reset link
        </Button>
      </form>
      {onBack ? (
        <button type="button" onClick={onBack} className="mt-8 flex w-full items-center justify-center gap-2 text-[14px] font-medium text-slate-500 transition-colors hover:text-site-ink">
          <ArrowLeft className="h-4 w-4" /> Back to sign in
        </button>
      ) : (
        <AuthBackLink href="/login">Back to sign in</AuthBackLink>
      )}
    </>
  );
}
