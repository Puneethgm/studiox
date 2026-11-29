import { redirect } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import { EvalReportView } from './EvalReportView';
import { parseSort, parseView } from './grades';
import type { EvalReport } from './types';

export default async function EvalReportPage({ searchParams }: { searchParams: Promise<{ view?: string; sort?: string; demo?: string }> }) {
  const me = await requireSession();
  // Backend-enforced too (identity.RequireRole(RoleSuperAdmin) on this route group) — this redirect is just so a
  // non-super-admin never sees a generic error-boundary crash for what's really "you can't be here."
  if (me.role !== 'super_admin') {
    redirect(me.studioId ? `/admin/studios/${me.studioId}` : '/admin/studios');
  }

  const sp = await searchParams;
  // Demo only: ?demo=empty / ?demo=error pick a mock variant for screenshots. Ignored outside mock mode.
  const demo = isMockMode() && (sp.demo === 'empty' || sp.demo === 'error') ? `?demo=${sp.demo}` : '';

  let report: EvalReport | null = null;
  let loadError: string | null = null;
  try {
    report = await serverFetch<EvalReport>(`/api/v1/admin/eval-report${demo}`);
  } catch (err) {
    // serverFetch throws a plain Error("API <path>: <status>") for a non-401/403-totp failure. A 404 just
    // means no eval has been run on this host yet: the normal first-time state, not an error.
    if (err instanceof Error && err.message.includes(': 404')) {
      report = null;
    } else {
      loadError = 'Could not load the eval report.';
    }
  }

  // A body without a grades list (empty/partial response) is the same as "no report yet", not a crash.
  if (report && !Array.isArray(report.grades)) report = null;

  return <EvalReportView report={report} loadError={loadError} initialView={parseView(sp.view)} initialSort={parseSort(sp.sort)} />;
}
