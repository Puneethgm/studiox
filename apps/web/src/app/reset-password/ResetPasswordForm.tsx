'use client';

// Demo mode: this page renders outside AppShell. api() answers from the mock by itself; the import keeps window.fetch patched too (a no-op otherwise).
import '@/lib/mock/installMockFetch';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { FieldError } from '@/components/ui/Label';
import { api } from '@/lib/api';
import { AUTH_BODY, AUTH_PRIMARY, AuthBackLink, AuthLinkButton, AuthTile, AuthTitle } from '@/components/site/AuthCardParts';
import { sortDetails, type ResetErrors } from './errors';
import { PasswordField, PasswordRules, passwordRulesMet } from '@/components/site/PasswordParts';

type View = 'form' | 'expired' | 'done';

const REDIRECT_SECONDS = 3;
const RESET_FAILED = 'Couldn’t reset your password. Try again.';
const focusField = (id: string) => document.getElementById(id)?.focus();

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [view, setView] = useState<View>('form');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [server, setServer] = useState<Partial<ResetErrors>>({});
  const [redirectIn, setRedirectIn] = useState(REDIRECT_SECONDS);

  // After success: count down, then go to sign in. "Go to sign in" skips the wait (leaving the page cancels the timer).
  useEffect(() => {
    if (view !== 'done') return;
    if (redirectIn <= 0) { router.push('/login'); return; }
    const t = setTimeout(() => setRedirectIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [view, redirectIn, router]);

  const mismatch = confirmTouched && confirm !== newPassword;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAttempted(true);
    setConfirmTouched(true);
    if (!passwordRulesMet(newPassword)) return focusField('newPassword');
    if (confirm !== newPassword) return focusField('confirmPassword');
    setServer({});
    setSubmitting(true);
    try {
      await api('/api/v1/auth/reset-password', { method: 'POST', json: { token, newPassword, confirmPassword: confirm } });
      setNewPassword('');
      setConfirm('');
      setView('done');
    } catch (err) {
      const { status, details } = err as { status?: number; details?: Record<string, string> };
      const sorted = details ? sortDetails(details) : undefined;
      // A message about the token, or a bare 400, means the link is dead; other messages belong to their fields.
      if (sorted?.token.length) setView('expired');
      else if (sorted && (sorted.newPassword.length || sorted.confirmPassword.length || sorted.general.length)) setServer(sorted);
      else if (status === 400) setView('expired');
      else setServer({ general: [RESET_FAILED] });
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <div className="text-center">
        <AuthTitle>Invalid link</AuthTitle>
        <p className={AUTH_BODY}>This password reset link is missing its token. Request a new one below.</p>
        <AuthLinkButton href="/forgot-password">Request a new link</AuthLinkButton>
        <AuthBackLink href="/login">Back to sign in</AuthBackLink>
      </div>
    );
  }

  if (view === 'expired') {
    return (
      <div className="text-center">
        <AuthTitle>Link expired</AuthTitle>
        <p className={AUTH_BODY}>This link has expired or was already used.</p>
        <AuthLinkButton href="/forgot-password">Send a new link</AuthLinkButton>
        <AuthBackLink href="/login">Back to sign in</AuthBackLink>
      </div>
    );
  }

  if (view === 'done') {
    return (
      <div className="text-center">
        <AuthTile icon={CheckCircle2} tone="mint" />
        <AuthTitle>Password updated</AuthTitle>
        <AuthLinkButton href="/login">Go to sign in</AuthLinkButton>
        <p className="mt-4 text-[13px] text-slate-500">Taking you there in {Math.max(redirectIn, 1)} s…</p>
      </div>
    );
  }

  const newErrors = server.newPassword ?? [];
  const confirmErrors = server.confirmPassword ?? [];
  return (
    <>
      <div className="mb-10 text-center">
        <AuthTitle>Set a new password</AuthTitle>
        <p className={AUTH_BODY}>Choose a new password for your account.</p>
      </div>
      <form onSubmit={onSubmit} className="space-y-6">
        <PasswordField
          id="newPassword"
          label="New password"
          value={newPassword}
          onChange={(v) => { setNewPassword(v); setServer({}); }}
          show={showNew}
          onToggle={() => setShowNew((v) => !v)}
          toggleLabel="new password"
          invalid={newErrors.length > 0 || (attempted && !passwordRulesMet(newPassword))}
          describedBy="newPassword-rules"
        >
          {newErrors.map((m) => <FieldError key={m} message={m} />)}
          <PasswordRules id="newPassword-rules" value={newPassword} showErrors={attempted} />
        </PasswordField>
        <PasswordField
          id="confirmPassword"
          label="Confirm new password"
          value={confirm}
          onChange={(v) => { setConfirm(v); setServer({}); }}
          onBlur={() => { if (confirm) setConfirmTouched(true); }}
          show={showConfirm}
          onToggle={() => setShowConfirm((v) => !v)}
          toggleLabel="password confirmation"
          invalid={mismatch || confirmErrors.length > 0}
          describedBy="confirmPassword-error"
        >
          <div id="confirmPassword-error" role="alert">
            {mismatch && <FieldError message="Passwords don’t match" />}
            {confirmErrors.map((m) => <FieldError key={m} message={m} />)}
          </div>
        </PasswordField>
        {(server.general ?? []).map((m) => <FieldError key={m} message={m} />)}
        <Button type="submit" className={AUTH_PRIMARY} size="lg" loading={submitting}>
          Reset password
        </Button>
      </form>
      <AuthBackLink href="/login">Back to sign in</AuthBackLink>
    </>
  );
}
