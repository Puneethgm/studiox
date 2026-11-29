'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { formatDayMonthTime } from '@/lib/datetime';
import { cn } from '@/lib/cn';
import { alertTitle, isOpen, sortAlerts, thresholdsLine } from './selectors';
import type { Resource } from './useLlmMonitor';
import type { AIAlert, AIAlertThresholds } from './types';
import { BlockError, Panel, PanelTitle, Skeleton } from './ui';

const SHOWN = 4;

export function AlertsCard({ alerts, thresholds, onRetry, className }: { alerts: Resource<AIAlert[]>; thresholds: Resource<AIAlertThresholds>; onRetry: () => void; className?: string }) {
  const [all, setAll] = useState(false);
  if (alerts.status === 'loading') return <Skeleton className={cn('min-h-[260px]', className)} />;
  if (alerts.status === 'error') return <BlockError what="alerts" error={alerts.error} onRetry={onRetry} className={className} />;

  const t = thresholds.status === 'ready' ? thresholds.data : null;
  const list = sortAlerts(alerts.data);
  const open = list.filter(isOpen).length;
  const line = thresholdsLine(t);
  const windowMin = t?.failureRateWindowMinutes;

  return (
    <Panel className={cn('flex flex-col', className)}>
      <div className="px-5 pb-1 pt-4">
        <PanelTitle right={open > 0 ? <span className="inline-flex h-8 items-center rounded-full bg-site-blush px-3.5 text-[14px] font-semibold text-site-ink2">{open} open</span> : null}>Alerts</PanelTitle>
      </div>

      {list.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-8 text-center">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-site-mint text-emerald-800"><Check className="h-5 w-5" strokeWidth={2.2} /></span>
          <p className="text-[14px] text-site-ink2">No alerts. All providers healthy.</p>
        </div>
      ) : (
        <>
          <ul className="flex flex-1 flex-col justify-center px-5">
            {list.slice(0, SHOWN).map((a) => <AlertRow key={a.id} a={a} windowMin={windowMin} onNavigate={() => setAll(false)} />)}
          </ul>
          {list.length > SHOWN && (
            <div className="px-5 pb-2">
              <button type="button" onClick={() => setAll(true)} className="inline-flex items-center gap-1 text-[13px] font-medium text-site-ink/70 underline decoration-site-ink/20 underline-offset-4 hover:text-site-ink2">
                View all {list.length} alerts <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </>
      )}

      <div className="mx-3 mb-3 mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[12px] bg-site-paper px-3 py-2 text-[12px] leading-4 text-site-ink/70">
        <span>{line || 'Alert thresholds are set in Settings.'}</span>
        <Link href="/admin/settings" className="inline-flex shrink-0 items-center gap-1 font-medium text-site-ink2 underline decoration-site-ink/25 underline-offset-4 hover:decoration-site-ink">Edit in Settings <ArrowRight className="h-3.5 w-3.5" /></Link>
      </div>

      <Dialog open={all} onClose={() => setAll(false)} placement="right" widthClassName="max-w-md">
        <DialogHeader title="All alerts" onClose={() => setAll(false)} />
        <ul className="flex-1 overflow-y-auto px-6 pb-6">
          {list.map((a) => <AlertRow key={a.id} a={a} windowMin={windowMin} onNavigate={() => setAll(false)} />)}
        </ul>
      </Dialog>
    </Panel>
  );
}

function AlertRow({ a, windowMin, onNavigate }: { a: AIAlert; windowMin?: number; onNavigate: () => void }) {
  const open = isOpen(a);
  const when = formatDayMonthTime(a.createdAt);
  const sub = a.kind === 'provider_failure_rate' && windowMin ? `over ${windowMin} min · ${when}` : when;
  // A business alert opens that business; a provider alert jumps to its row in Provider health.
  const href = a.studioId ? `/admin/studios/${a.studioId}` : a.detail?.provider ? `#provider-${a.detail.provider}` : null;
  const body = (
    <>
      <span className={cn('mt-[7px] h-3 w-3 shrink-0 self-start rounded-full', open ? 'bg-site-pulse/80' : 'bg-site-ink/25')} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-5 text-site-ink2 min-[1440px]:text-[17px] min-[1440px]:leading-[22px]">{alertTitle(a)}</span>
        <span className="block text-[13px] leading-5 text-site-ink/65 min-[1440px]:text-[14px]">{sub}</span>
      </span>
      <span className={cn('shrink-0 rounded-full px-3.5 py-1.5 text-[14px] font-semibold min-[1440px]:text-[15px]', open ? 'bg-site-blush text-site-ink2' : 'bg-site-sand text-site-ink/65')}>{open ? 'Open' : 'Resolved'}</span>
    </>
  );
  const row = 'flex min-h-[64px] items-center gap-3 py-2.5';
  return (
    <li className="border-t border-[var(--border-default)] first:border-t-0">
      {href ? <Link href={href} onClick={onNavigate} className={cn(row, 'rounded-[10px] transition-colors hover:bg-site-paper -mx-2 px-2')}>{body}</Link> : <div className={row}>{body}</div>}
    </li>
  );
}
