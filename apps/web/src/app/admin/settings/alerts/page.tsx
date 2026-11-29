import { unstable_rethrow } from 'next/navigation';
import { serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';
import { SectionHeader } from '../SectionHeader';
import type { PlatformAlert } from '../ai-provider-actions';
import { AlertHistory } from './AlertHistory';
import type { Thresholds } from './logic';
import { ThresholdsCard } from './ThresholdsCard';

/** One block's data, or `null` when it failed (that block then shows its own error). A login redirect still goes through. */
async function load<T>(path: string): Promise<T | null> {
  try {
    return await serverFetch<T>(path);
  } catch (e) {
    unstable_rethrow(e);
    return null;
  }
}

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const sp = await searchParams;
  // Demo mode only: ?demo=quiet | over | error | budget:6.5 picks a scenario (see lib/mock/mockFetch.ts); ignored otherwise.
  const demo = isMockMode() && /^(quiet|over|error|budget:[\d.]+)$/.test(sp.demo ?? '') ? encodeURIComponent(sp.demo!) : '';
  const q = demo ? `?demo=${demo}` : '';

  const [thresholds, alerts, studios] = await Promise.all([
    load<Thresholds>(`/api/v1/admin/ai-providers/alert-thresholds${q}`),
    load<{ alerts?: PlatformAlert[] }>(`/api/v1/admin/ai-providers/alerts${q}`),
    load<{ studios?: Studio[] }>('/api/v1/admin/studios'), // names for the Business column; without them it shows "—"
  ]);
  const businesses = Object.fromEntries((studios?.studios ?? []).map((s) => [s.id, s.name]));

  return (
    <>
      <SectionHeader title="Alerts & budget">When to warn you about AI failures and spend.</SectionHeader>
      <div className="space-y-4">
        {/* `key` remounts the form when "Retry" turns a failed load into a good one. */}
        <ThresholdsCard key={thresholds ? 'loaded' : 'failed'} initial={thresholds} spendQuery={demo ? `&demo=${demo}` : ''} />
        <AlertHistory alerts={alerts ? (Array.isArray(alerts.alerts) ? alerts.alerts : []) : null} businesses={businesses} />
      </div>
    </>
  );
}
