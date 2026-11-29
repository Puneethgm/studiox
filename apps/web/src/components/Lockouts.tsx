'use client';

// The three full-screen states that replace the whole admin shell (spec 37): set your password, business paused, billing
// problem. One look: the sign-in split layout, a Newsreader title, 13px body and a "Sign out" pill in the top right.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { AuthSplitLayout } from '@/components/site/AuthSplitLayout';
import { Button, buttonClass } from '@/components/ui/Button';
import { glassWhite } from '@/components/ui/glass';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { changeMyPassword } from '@/app/admin/studios/[studioId]/settings/actions';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { clearMockReset } from '@/lib/mock/mockMe';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Me } from '@/lib/types';
import { PRODUCT } from '@/config/InfAIraSocial';

function useSignOut() {
  const router = useRouter();
  return async () => {
    try {
      await api('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  };
}

function Lockout({ title, tabTitle, children }: { title: string; tabTitle: string; children: ReactNode }) {
  const signOut = useSignOut();
  useEffect(() => { document.title = `${tabTitle} · ${PRODUCT.name}`; }, [tabTitle]);
  return (
    <AuthSplitLayout
      topRight={<button type="button" onClick={() => void signOut()} className={cn(glassWhite, 'h-9 px-4 text-[14px] font-medium')}>Sign out</button>}
    >
      <h1 className="font-display text-[30px] leading-tight tracking-[-0.02em] text-site-ink2">{title}</h1>
      {children}
    </AuthSplitLayout>
  );
}

const body = 'mt-2 text-[13px] leading-relaxed text-slate-500';

/** `mustResetPassword`, any role: the temporary password from the welcome email must be replaced before anything else works. */
export function SetPasswordLockout({ me }: { me: Me }) {
  const router = useRouter();
  const signOut = useSignOut();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!currentPassword) return setError('Enter the temporary password from your welcome email.');
    if (newPassword.length < 8) return setError('Use at least 8 characters.');
    if (newPassword !== confirmPassword) return setError('Passwords don’t match.');
    setSaving(true);
    try {
      const res = await changeMyPassword({ currentPassword, newPassword, confirmPassword });
      if (!res.ok) return setError((res.details && Object.values(res.details)[0]) || res.error);
      if (isMockMode()) clearMockReset();
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const fields = [
    { id: 'current', label: 'Temporary password', placeholder: 'From your welcome email', value: currentPassword, set: setCurrentPassword, auto: 'current-password', focus: true },
    { id: 'new', label: 'New password', placeholder: 'At least 8 characters', value: newPassword, set: setNewPassword, auto: 'new-password' },
    { id: 'confirm', label: 'Confirm new password', placeholder: 'Re-enter the password above', value: confirmPassword, set: setConfirmPassword, auto: 'new-password' },
  ];

  return (
    <Lockout title="Set your password" tabTitle="Set your password">
      <p className={body}>Welcome{me.username ? `, ${me.username}` : ''}. Before you continue, choose a password only you know.</p>
      <form onSubmit={onSubmit} className="mt-6 space-y-3">
        {fields.map((f) => (
          <div key={f.id}>
            <Label htmlFor={`pw-${f.id}`} className="text-[12px]">{f.label}</Label>
            <Input id={`pw-${f.id}`} type="password" value={f.value} onChange={(e) => f.set(e.target.value)} placeholder={f.placeholder} invalid={!!error} autoFocus={f.focus} autoComplete={f.auto} />
          </div>
        ))}
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        <Button type="submit" className="w-full" disabled={saving}>{saving ? 'Saving…' : 'Set password and continue'}</Button>
      </form>
      <button type="button" onClick={() => void signOut()} className="mt-5 block w-full text-center text-[13px] text-slate-500 underline-offset-2 hover:text-site-ink hover:underline">
        Sign out instead
      </button>
    </Lockout>
  );
}

/** `studio.active === false`: the platform admin paused this business. */
export function PausedLockout({ me }: { me: Me }) {
  const name = me.studio!.name;
  return (
    <Lockout title={`${name} is paused`} tabTitle="Business paused">
      <p className={body}>
        Your platform admin has paused this business, so campaigns, leads and settings are unavailable for now. If you think this is a
        mistake, contact your platform admin.
      </p>
    </Lockout>
  );
}

/** `subscriptionTier` is past_due or canceled: replaces the old trap modal. The Settings → Billing route is the one place still open. */
export function BillingLockout({ me }: { me: Me }) {
  const canceled = me.studio!.subscriptionTier === 'canceled';
  return (
    <Lockout title="Your subscription needs attention" tabTitle="Subscription">
      <p className={body}>
        {canceled
          ? 'This business’s subscription has ended. Choose a plan to restore access.'
          : 'There’s a problem with this business’s subscription, so the workspace is paused. Update the billing details to restore access.'}
      </p>
      {me.role === 'studio_admin' ? (
        <Link href={`/admin/studios/${me.studioId}/settings/billing`} className={buttonClass('primary', 'md', 'mt-6 w-full')}>Go to billing</Link>
      ) : (
        <p className="mt-6 text-[13px] text-site-ink2">Ask your business admin to update billing.</p>
      )}
    </Lockout>
  );
}
