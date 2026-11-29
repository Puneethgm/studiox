'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Link2Off } from 'lucide-react';
import { authTitle } from '@/components/site/AuthShell';
import { Button } from '@/components/ui/Button';
import { FieldError } from '@/components/ui/Label';
import { api } from '@/lib/api';
import { PRODUCT } from '@/config/InfAIraSocial';

type View = 'confirm' | 'done' | 'expired';

const para = 'mt-4 text-[15px] leading-relaxed text-slate-500';
const backHome = (
  <Link href="/" className="mt-8 inline-flex items-center gap-2 text-[14px] font-medium text-site-ink underline-offset-4 hover:underline">
    <ArrowLeft className="h-4 w-4" /> Back home
  </Link>
);

/** The card's shape while the token is read, so the page doesn't flash an empty card. */
export function ConfirmSkeleton() {
  return (
    <div className="text-center" aria-hidden="true">
      <div className="mx-auto mb-6 h-14 w-14 rounded-2xl bg-site-sand" />
      <div className="mx-auto h-9 w-3/4 rounded-xl bg-site-sand" />
      <div className="mx-auto mt-5 h-4 w-full rounded-full bg-site-sand/70" />
      <div className="mx-auto mt-2 h-4 w-11/12 rounded-full bg-site-sand/70" />
      <div className="mx-auto mt-2 h-4 w-2/3 rounded-full bg-site-sand/70" />
      <div className="mt-8 h-12 w-full rounded-full bg-site-sand" />
    </div>
  );
}

export function ConfirmDeleteForm() {
  const token = useSearchParams().get('token') ?? '';
  const [asked, setAsked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('confirm');

  async function onConfirm() {
    setError(null);
    setSubmitting(true);
    try {
      await api('/api/v1/account/delete/confirm', { method: 'POST', json: { token } });
      setView('done');
    } catch (err) {
      // 400, 404 and 410: the token is unknown, old or already used. The server's own text (or "HTTP 4xx") is never shown.
      const status = (err as { status?: number } | null)?.status;
      if (status === 400 || status === 404 || status === 410) setView('expired');
      else setError('Couldn’t delete the account. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <div className="text-center">
        <h1 className={authTitle}>Invalid link</h1>
        <p className={para}>This deletion link is missing its token. Go back to your email and use the link exactly as sent.</p>
        {backHome}
      </div>
    );
  }

  if (view === 'expired') {
    return (
      <div className="text-center">
        <div className="mx-auto mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-site-sand text-site-ink2">
          <Link2Off className="h-6 w-6" />
        </div>
        <h1 className={authTitle}>Link expired</h1>
        <p className={para}>This link has expired or was already used. Request deletion again from Settings.</p>
        {backHome}
      </div>
    );
  }

  if (view === 'done') {
    return (
      <div className="text-center">
        <div className="mx-auto mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-site-mint text-emerald-800">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h1 className={authTitle}>Account deleted</h1>
        <p className={para}>
          Your account and its data have been deleted. We’ve sent a separate email with a recovery link. It stays valid for 7 days, after which the backup is removed for good.
        </p>
        {backHome}
      </div>
    );
  }

  return (
    <>
      <div className="text-center">
        <div className="mx-auto mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-site-blush text-rose-700">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className={authTitle}>Delete this account?</h1>
        <p className={para}>
          This permanently deletes the account, the business and all its conversations and data. You’ll get a separate link to download a copy within 7 days.
        </p>
      </div>
      {/* The API can't describe the token (no business name, email or date to show), so a deliberate tick stands in for "yes, this is mine". */}
      <label className="mt-8 flex cursor-pointer items-start gap-2.5 text-[14px] leading-5 text-site-ink">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-site-ink2" checked={asked} onChange={(e) => setAsked(e.target.checked)} />
        <span>I asked to delete my {PRODUCT.name} account</span>
      </label>
      <div role="alert"><FieldError message={error ?? undefined} /></div>
      <Button type="button" variant="danger" size="lg" onClick={onConfirm} loading={submitting} disabled={!asked} className="mt-6 h-12 w-full text-[15px]">
        Yes, delete this account
      </Button>
      <Link href="/" className="mt-8 flex items-center justify-center gap-2 text-[14px] font-medium text-slate-500 hover:text-site-ink">
        <ArrowLeft className="h-4 w-4" /> Cancel, keep my account
      </Link>
    </>
  );
}
