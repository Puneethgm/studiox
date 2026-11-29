'use client';

import { useEffect, useState } from 'react';
import { ErrorState } from '@/components/ui/ErrorState';
import { api } from '@/lib/api';
import type { Studio, TrialPageLayout } from '@/lib/types';
import { TrialPageBuilder } from './TrialPageBuilder';

/**
 * Reads the saved layout and the business in the browser, because the builder saves through the browser's api() (PUT + CSRF):
 * reading and writing on the same side is what lets demo mode show a saved layout again after a refresh.
 * Either read failing is a load error, never an empty page.
 */
export function TrialPageEditor({ studioId }: { studioId: string }) {
  const [state, setState] = useState<{ layout: TrialPageLayout | null; studio: Studio } | { error: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState(null);
    Promise.all([
      api<TrialPageLayout>(`/api/v1/me/studios/${studioId}/trial-page-layout`),
      api<Studio>(`/api/v1/me/studios/${studioId}`),
    ]).then(
      ([layout, studio]) => live && setState({ layout, studio }),
      (e) => live && setState({ error: e instanceof Error ? e : new Error('Request failed') }),
    );
    return () => { live = false; };
  }, [studioId, attempt]);

  if (!state) return <TrialPageEditorSkeleton />;
  if ('error' in state) {
    return <ErrorState error={state.error} onRetry={() => setAttempt((n) => n + 1)} title="Trial page didn’t load" homeHref={`/admin/studios/${studioId}/settings/trial-page`} homeLabel="Back to Settings" />;
  }
  const { layout, studio } = state;
  return (
    <TrialPageBuilder
      key={`${studioId}:${attempt}`}
      studioId={studioId}
      slug={studio.slug ?? ''}
      brandColor={studio.brandColor ?? ''}
      currency={studio.currency}
      trialAmountSgd={studio.trialAmountSgd}
      initialBlocks={layout?.blocks ?? null}
      initialBackground={layout?.background ?? null}
    />
  );
}

/** The builder's three columns while the business loads: block list and background, the phone canvas, the settings panel. */
export function TrialPageEditorSkeleton() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  const card = 'rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card';
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-4">
      <div className={`${bar} h-5 w-96 max-w-full`} />
      <div className="grid items-start gap-4 xl:grid-cols-[224px_minmax(0,1fr)_288px]">
        <div className="hidden space-y-4 xl:block">
          <div className={`${card} space-y-2 p-4`}>
            <div className={`${bar} mb-3 h-5 w-28`} />
            {Array.from({ length: 10 }, (_, i) => <div key={i} className={`${bar} h-9 w-full rounded-full`} />)}
          </div>
          <div className={`${card} space-y-3 p-4`}>
            <div className={`${bar} h-5 w-36`} />
            <div className={`${bar} h-9 w-full`} />
            <div className={`${bar} h-9 w-full`} />
          </div>
        </div>
        <div className={`${card} h-[560px] overflow-hidden`}>
          <div className="h-12 border-b border-[var(--border-default)]" />
          <div className="flex justify-center bg-zinc-100 p-6 dark:bg-zinc-900"><div className={`${bar} h-[460px] w-[390px] max-w-full rounded-2xl`} /></div>
        </div>
        <div className={`${card} hidden space-y-3 p-4 xl:block`}>
          <div className={`${bar} h-5 w-24`} />
          <div className={`${bar} h-4 w-full`} />
          <div className={`${bar} h-4 w-5/6`} />
          <div className={`${bar} h-4 w-4/6`} />
        </div>
      </div>
    </div>
  );
}
