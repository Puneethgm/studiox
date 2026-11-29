'use client';

// Settings → Billing: this business's subscription to the platform. A current-plan card, then one card per platform plan.
// "Choose plan" opens Stripe Checkout in a new tab while this page polls the sync endpoint every 2 s (up to 5 min) and
// refreshes when the plan changes. Everything goes through api() (CSRF header, session cookie); nothing reads a stored token.

import { Check, CreditCard, ExternalLink } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { PLATFORM_CURRENCY } from '@/app/admin/payments/lib';
import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { formatPrice, sentence } from '../plans/format';

/** A plan from GET /api/v1/public/platform/plans. `price` is in whole units; `currency` is optional (the platform bills in its own). */
export interface PlatformPlan { name: string; price?: number | string; cycle?: string; description?: string; features?: string[]; highlight?: boolean; currency?: string }

type State = 'none' | 'active' | 'past_due' | 'canceled';
const stateOf = (tier: string): State => {
  const t = tier.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (t === 'past_due') return 'past_due';
  if (t === 'canceled' || t === 'cancelled') return 'canceled';
  return !t || t === 'trial_pass' ? 'none' : 'active';
};

const NOTE: Record<Exclude<State, 'active'>, string> = {
  past_due: 'Your last payment didn’t go through. Choose a plan or update your card to restore access.',
  canceled: 'Your subscription was canceled. Choose a plan to restore access.',
  none: 'Your business isn’t on a plan yet. Choose one below.',
};

/** The API's own message when it sent one, else ours. */
const reason = (e: unknown, fallback: string) => (e instanceof Error && e.message && !/^HTTP \d+$/.test(e.message) ? e.message : fallback);

function perText(cycle?: string): string {
  const c = (cycle ?? 'monthly').toLowerCase().replace(/[\s_]+/g, '-');
  return c === 'one-time' ? 'one time' : c === 'yearly' ? '/ year' : '/ month';
}

type Sync = { synced?: boolean; tier?: string };

export function BillingClient({ studioId, tier: initialTier, plans }: { studioId: string; tier: string; plans: PlatformPlan[] | null }) {
  const router = useRouter();
  const [tier, setTier] = useState(initialTier);
  useEffect(() => { setTier(initialTier); }, [initialTier]);
  const tierRef = useRef(tier);
  tierRef.current = tier;

  const [choosing, setChoosing] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; text: string } | null>(null);
  const timers = useRef<{ poll?: ReturnType<typeof setInterval>; stop?: ReturnType<typeof setTimeout> }>({});

  const base = `/api/v1/me/studios/${studioId}/billing`;
  const sync = () => api<Sync>(`${base}/sync`, { method: 'POST' });

  const stopPolling = useCallback(() => {
    clearInterval(timers.current.poll);
    clearTimeout(timers.current.stop);
    timers.current = {};
    setWaiting(false);
  }, []);
  useEffect(() => stopPolling, [stopPolling]);

  /** The plan changed: show it, drop ?upgrade=success, and let the server re-render so the shell and every other page see it too. */
  const changed = useCallback((next: string) => {
    stopPolling();
    setTier(next);
    setError(null);
    setLink(null);
    toast('Your plan was updated');
    const url = new URL(window.location.href);
    url.searchParams.delete('upgrade');
    window.history.replaceState(null, '', url);
    router.refresh();
  }, [router, stopPolling]);

  const startPolling = useCallback(() => {
    stopPolling();
    setWaiting(true);
    timers.current.poll = setInterval(async () => {
      try {
        const d = await sync();
        if (d.synced && d.tier && d.tier.toLowerCase() !== tierRef.current.toLowerCase()) changed(d.tier);
      } catch { /* a missed poll is fine: the next one tries again */ }
    }, 2000);
    timers.current.stop = setTimeout(() => {
      stopPolling();
      setError('We haven’t seen your payment yet. If you finished checkout, refresh this page in a minute.');
    }, 5 * 60 * 1000);
  }, [changed, stopPolling]); // eslint-disable-line react-hooks/exhaustive-deps -- `sync` only closes over studioId

  // On arrival: ask the API to pull the latest from Stripe. Coming back from Checkout (?upgrade=success), wait for the plan to show.
  useEffect(() => {
    const returned = new URLSearchParams(window.location.search).get('upgrade') === 'success';
    let live = true;
    sync().then((d) => {
      if (!live) return;
      if (returned && d.synced) changed(d.tier || tierRef.current);
      else if (returned) startPolling();
    }).catch(() => {
      if (live) setError(returned ? 'We couldn’t confirm your payment yet. Refresh this page in a minute.' : 'Couldn’t check your latest payment status. Refresh the page to try again.');
    });
    return () => { live = false; };
  }, [studioId]); // eslint-disable-line react-hooks/exhaustive-deps -- once per business

  /** Stripe's pages open in a new tab. If the browser blocks it, the link stays on the page. */
  function open(url: string, text: string) {
    const w = window.open(url, '_blank');
    if (w) w.opener = null;
    else setLink({ url, text });
  }

  async function choose(plan: PlatformPlan) {
    setChoosing(plan.name);
    setError(null);
    setLink(null);
    try {
      const d = await api<{ url?: string }>(`${base}/upgrade`, { method: 'POST', json: { tier: plan.name } });
      if (!d?.url) throw new Error('Couldn’t start checkout. Try again.');
      open(d.url, 'Open checkout');
      startPolling();
    } catch (e) {
      setError(reason(e, 'Couldn’t start checkout. Try again.'));
    } finally {
      setChoosing(null);
    }
  }

  async function portal() {
    setOpening(true);
    setError(null);
    setLink(null);
    try {
      const d = await api<{ url?: string }>(`${base}/portal`, { method: 'POST' });
      if (!d?.url) throw new Error('Couldn’t open payment methods and invoices. Try again.');
      open(d.url, 'Open payment methods and invoices');
    } catch (e) {
      setError(reason(e, 'Couldn’t open payment methods and invoices. Try again.'));
    } finally {
      setOpening(false);
    }
  }

  const state = stateOf(tier);
  const current = state === 'active' ? plans?.find((p) => p.name.toLowerCase() === tier.trim().toLowerCase()) : undefined;
  const heading = state === 'active' ? current?.name ?? sentence(tier.replace(/[_-]+/g, ' ').trim()) : state === 'past_due' ? 'Payment past due' : state === 'canceled' ? 'Subscription canceled' : 'No plan yet';
  const needsAttention = state === 'past_due' || state === 'canceled';

  return (
    <>
      <SectionHeader title="Billing">Your business’s subscription. Switch plans, or update how you pay.</SectionHeader>

      <div className="space-y-4">
        <Card
          title="Current plan" serifTitle
          action={<Badge size="md" tone={state === 'active' ? 'mint' : needsAttention ? 'blush' : 'neutral'}>{state === 'active' ? 'Active' : needsAttention ? 'Needs attention' : 'No plan'}</Badge>}
        >
          <div className="space-y-4">
            <p className="text-[24px] font-semibold leading-tight text-[var(--text-primary)]">{heading}</p>
            {state !== 'active' && <p className="rounded-[12px] bg-site-blush/40 px-3.5 py-3 text-[14px] leading-snug text-site-ink2">{NOTE[state]}</p>}
            {error && <p role="alert" className="text-[14px] font-medium text-red-600 dark:text-red-400">{error}</p>}
            {waiting && <p role="status" className="text-[14px] text-[var(--text-secondary)]">Finish checkout in the new tab. This page updates when your plan changes.</p>}
            {link && (
              <p className="text-[14px] text-[var(--text-secondary)]">
                Your browser blocked the new tab.{' '}
                <a href={link.url} target="_blank" rel="noopener noreferrer" className="font-medium text-[var(--text-primary)] underline underline-offset-2">{link.text}</a>
              </p>
            )}
            {state !== 'none' && (
              <Button variant="secondary" size="sm" loading={opening} leftIcon={<ExternalLink className="h-4 w-4" />} onClick={portal}>Manage payment methods and invoices</Button>
            )}
          </div>
        </Card>

        {plans === null ? (
          <Card><ErrorState compact title="Plans didn’t load" error={new Error()} onRetry={() => router.refresh()} /></Card>
        ) : plans.length === 0 ? (
          <Card><EmptyState icon={<CreditCard />} title="No plans to choose from yet" description="The platform hasn’t published any plans. Check back soon." /></Card>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(216px,1fr))] gap-4">
            {plans.map((p) => {
              const isCurrent = current === p;
              return (
                <Card
                  key={p.name}
                  serifTitle title={<span className="block truncate">{p.name}</span>}
                  // Equal-height cards with the button pinned to the bottom: the card body grows into the space.
                  className={cn('flex flex-col [&>:last-child]:flex [&>:last-child]:flex-1 [&>:last-child]:flex-col', isCurrent && '!border-site-ink2 ring-1 ring-site-ink2')}
                >
                  <p className="text-[24px] font-semibold leading-tight tabular-nums text-[var(--text-primary)]">
                    {p.price == null || p.price === '' || !Number.isFinite(Number(p.price)) ? '—' : formatPrice(Math.round(Number(p.price) * 100), p.currency || PLATFORM_CURRENCY, true)}
                    <span className="ml-1 text-[14px] font-normal text-[var(--text-secondary)]">{perText(p.cycle)}</span>
                  </p>
                  {p.description && <p className="mt-2 text-[14px] leading-snug text-[var(--text-secondary)]">{p.description}</p>}
                  {!!p.features?.length && (
                    <ul className="mt-4 space-y-2">
                      {p.features.map((f, i) => (
                        <li key={i} className="flex items-start gap-2 text-[14px] leading-snug text-[var(--text-primary)]">
                          <Check className="mt-px h-4 w-4 shrink-0 text-site-ink2" aria-hidden="true" />
                          <span className="min-w-0">{f}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-auto pt-5">
                    <Button
                      className="w-full" variant={isCurrent ? 'secondary' : 'primary'}
                      loading={choosing === p.name} disabled={isCurrent || (choosing !== null && choosing !== p.name)}
                      onClick={() => void choose(p)}
                    >
                      {isCurrent ? 'Current plan' : state === 'active' ? 'Switch to this plan' : 'Choose plan'}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
