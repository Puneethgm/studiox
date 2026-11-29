'use client';

import Link from 'next/link';
import { CHART } from '@/app/admin/studios/charts';
import { buttonClass } from '@/components/ui/Button';
import { brandInitials } from '@/lib/color';
import type { Studio } from '@/lib/types';
import { PLAN_LABEL, PLAN_ORDER } from './lib';

/** Plans & health: a stacked plan bar with a legend, then the businesses that need attention (past due, canceled). */
export function PlansHealth({ studios, counts, loading }: { studios: Studio[] | null; counts: Record<string, number>; loading: boolean }) {
  const total = PLAN_ORDER.reduce((n, k) => n + (counts[k] ?? 0), 0);
  const attention = (studios ?? []).filter((s) => s.subscriptionTier === 'past_due' || s.subscriptionTier === 'canceled');
  return (
    <section aria-label="Plans and health" className="site-shadow-block rounded-[24px] bg-white p-5 sm:p-6">
      <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.015em] text-site-ink2">Plans &amp; health</h2>
      {loading || !studios ? (
        <div className="mt-4 animate-pulse space-y-3" aria-busy="true"><div className="h-[18px] rounded-full bg-site-ink/[0.06]" />{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-5 rounded bg-site-ink/[0.05]" />)}</div>
      ) : (
        <>
          <div className="mt-4 flex h-[18px] overflow-hidden rounded-full bg-site-ink/[0.07]" role="img" aria-label={PLAN_ORDER.map((k) => `${PLAN_LABEL[k]} ${counts[k] ?? 0}`).join(', ')}>
            {PLAN_ORDER.filter((k) => (counts[k] ?? 0) > 0).map((k) => <span key={k} style={{ width: `${((counts[k] ?? 0) / Math.max(total, 1)) * 100}%`, background: CHART.plans[k] }} />)}
          </div>
          <ul className="mt-4 space-y-2">
            {PLAN_ORDER.map((k) => (
              <li key={k} className="flex items-center gap-2.5 text-[14px] text-site-ink2">
                <span aria-hidden className="h-3 w-3 rounded-full ring-1 ring-black/10" style={{ background: CHART.plans[k] }} />
                <span className="flex-1">{PLAN_LABEL[k]}</span>
                <span className="tabular-nums">{counts[k] ?? 0}</span>
              </li>
            ))}
          </ul>
          {attention.length > 0 && (
            <ul className="mt-4 border-t border-site-ink/[0.07]">
              {attention.map((s) => {
                const past = s.subscriptionTier === 'past_due';
                return (
                  <li key={s.id} className="flex items-center gap-3 border-b border-site-ink/[0.07] py-3 last:border-b-0">
                    <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-site-sand text-[13px] font-semibold text-site-ink2">{brandInitials(s.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-site-ink2" title={s.name}>{s.name}</span>
                      <span className="block text-[13px] text-site-ink/55">{past ? 'Past due' : 'Canceled'}</span>
                    </span>
                    <Link href={past ? `/admin/studios/${s.id}/settings?tab=billing` : `/admin/studios/${s.id}`} className={buttonClass('primary', 'sm', 'shrink-0')}>{past ? 'Review' : 'View'}</Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
