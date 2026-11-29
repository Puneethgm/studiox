'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowUpRight, ClipboardCheck } from 'lucide-react';
import { buttonClass } from '@/components/ui/Button';
import { DateRangePicker } from '@/components/DateRangePicker';
import { HeaderActions } from '@/components/HeaderActions';
import { parseRange, type RangeParams } from '@/lib/dateRange';
import { AlertsCard } from './AlertsCard';
import { ProviderHealth } from './ProviderHealth';
import { SpendGauge } from './SpendGauge';
import { UsageByBusiness, type View } from './UsageByBusiness';
import { useLlmMonitor } from './useLlmMonitor';
import { VitalSigns } from './VitalSigns';
import { BlockError, Skeleton } from './ui';

const BASE = '/admin/llm-monitoring';

export function LlmMonitor({ sp }: { sp: RangeParams & { view?: string } }) {
  const { range: preset, from, to } = sp;
  const range = useMemo(() => parseRange({ range: preset, from, to }), [preset, from, to]);
  const [view, setView] = useState<View>(sp.view === 'logs' ? 'logs' : 'business');
  const m = useLlmMonitor(range);

  // The tab is part of the address, but switching it doesn't need the server: update the URL in place.
  function changeView(v: View) {
    setView(v);
    const url = new URL(window.location.href);
    if (v === 'logs') url.searchParams.set('view', 'logs'); else url.searchParams.delete('view');
    window.history.replaceState(window.history.state, '', url);
  }

  const { stats } = m;
  return (
    <div className="space-y-4 pb-2">
      <HeaderActions>
        <DateRangePicker range={range} basePath={BASE} keep={{ view: view === 'logs' ? 'logs' : undefined }} />
        <Link href="/admin/eval-report" aria-label="Eval report" className={buttonClass('secondary', 'md', 'max-sm:w-9 max-sm:px-0')}>
          <ClipboardCheck className="h-4 w-4 sm:hidden" /><span className="hidden sm:inline">Eval report</span><ArrowUpRight className="hidden h-4 w-4 sm:block" />
        </Link>
      </HeaderActions>

      {/* xl: vital signs + spend on top, provider health + alerts below (right column 400px). 1024–1279: vital signs, then spend + alerts side by side, then provider health. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_360px] min-[1440px]:grid-cols-[minmax(0,1fr)_420px]">
        <div className="lg:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-1">
          {stats.status === 'loading' ? <Skeleton className="h-[184px]" />
            : stats.status === 'error' ? <BlockError what="AI usage" error={stats.error} onRetry={m.retry.stats} />
            : <VitalSigns totals={stats.data.totals} rangeLabel={range.label} />}
        </div>
        <SpendGauge today={m.today} thresholds={m.thresholds} onRetry={m.retry.gauge} className="xl:col-start-2 xl:row-start-1" />
        <AlertsCard alerts={m.alerts} thresholds={m.thresholds} onRetry={m.retry.alerts} className="xl:col-start-2 xl:row-start-2" />
        <div className="lg:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-2">
          {stats.status === 'loading' ? <Skeleton className="h-[300px]" />
            : stats.status === 'error' ? <BlockError what="provider health" error={stats.error} onRetry={m.retry.stats} />
            : <ProviderHealth providers={stats.data.providers} weekly={stats.data.weekly} range={range} className="h-full" />}
        </div>
      </div>

      {stats.status === 'loading' ? <Skeleton className="h-[460px]" />
        : stats.status === 'error' ? <BlockError what="AI usage by business" error={stats.error} onRetry={m.retry.stats} />
        : <UsageByBusiness businesses={stats.data.businesses} logs={stats.data.logs} view={view} onView={changeView} resetKey={`${range.from}_${range.to}`} />}
    </div>
  );
}
