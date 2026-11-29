'use client';

// Demo mode: this page renders outside AppShell, so install the browser fetch mock here (a no-op otherwise).
import '@/lib/mock/installMockFetch';

import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CheckCircle2, Download } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { FieldError, FieldHint, Label } from '@/components/ui/Label';
import { installRecoverMock } from '@/lib/mock/publicRecovery';
import { AUTH_BODY, AUTH_INPUT, AUTH_LABEL, AUTH_PRIMARY, AUTH_SECONDARY, AuthBackLink, AuthTile, AuthTitle } from '@/components/site/AuthCardParts';

// Demo mode: the shared fetch patch can only answer 200 JSON; this adds a real ZIP / 4xx for /api/v1/recover (no-op otherwise).
installRecoverMock();

type View = 'form' | 'expired' | 'done';

const FILE_NAME = 'account-archive.zip';
const FAILED = 'Couldn’t recover this account.';

// The API's wording isn't in this repo, so "expired" is recognised by a 410, a `code`, or the word in its message.
const isExpired = (status: number, body: { error?: string; code?: string } | null) =>
  status === 410 || body?.code === 'expired' || /expired/i.test(body?.error ?? '');

export function RecoverForm() {
  const token = useSearchParams().get('token') ?? '';
  const [email, setEmail] = useState('');
  const [view, setView] = useState<View>('form');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A plain fetch on purpose: this page is public (the account is already deleted), so there is no session cookie and no CSRF
  // token to send, and api() would add both. The response is a ZIP on success and JSON `{ error }` otherwise.
  async function download() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, email: email.trim() }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        if (isExpired(res.status, body)) setView('expired');
        else setError(body?.error ?? FAILED);
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = FILE_NAME;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setView('done');
    } catch {
      setError(`${FAILED} Try again.`);
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <div className="text-center">
        <AuthTitle>Invalid link</AuthTitle>
        <p className={AUTH_BODY}>This recovery link is missing its token. Go back to your email and use the link exactly as sent.</p>
        <AuthBackLink href="/">Back home</AuthBackLink>
      </div>
    );
  }

  if (view === 'expired') {
    return (
      <div className="text-center">
        <AuthTitle>Archive expired</AuthTitle>
        <p className={AUTH_BODY}>This archive is no longer available. Archives are kept for 7 days after an account is deleted.</p>
        <AuthBackLink href="/">Back home</AuthBackLink>
      </div>
    );
  }

  if (view === 'done') {
    return (
      <div className="text-center">
        <AuthTile icon={CheckCircle2} tone="mint" />
        <AuthTitle>Download started</AuthTitle>
        <p className={AUTH_BODY}>
          Your account archive (<span className="font-semibold text-site-ink">{FILE_NAME}</span>) should now be downloading. If nothing happened, check your browser’s download prompt or pop-up blocker.
        </p>
        <Button type="button" variant="secondary" size="lg" className={`${AUTH_SECONDARY} mt-8`} loading={busy} onClick={() => void download()}>
          Download again
        </Button>
        {error && <p role="alert" className="mt-4 text-xs font-medium text-red-600">{error}</p>}
        <AuthBackLink href="/" className="mt-6">Back home</AuthBackLink>
      </div>
    );
  }

  return (
    <>
      <div className="mb-10 text-center">
        <AuthTile icon={Download} tone="sky" />
        <AuthTitle>Recover your data</AuthTitle>
        <p className={AUTH_BODY}>
          A recovery archive of your deleted account is available for 7 days from the day it was deleted. Confirm your registered email to download it. After 7 days, the archive expires and can no longer be recovered.
        </p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void download(); }} className="space-y-6">
        <div className="space-y-2.5">
          <Label htmlFor="email" className={AUTH_LABEL}>Account email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@yourbusiness.com"
            className={AUTH_INPUT}
          />
          <FieldHint>Use the email the business account was registered with.</FieldHint>
        </div>
        <FieldError message={error ?? undefined} />
        <Button type="submit" className={AUTH_PRIMARY} size="lg" loading={busy}>
          Download archive
        </Button>
      </form>
      <AuthBackLink href="/">Back home</AuthBackLink>
    </>
  );
}
