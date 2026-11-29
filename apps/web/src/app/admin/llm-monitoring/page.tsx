import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { LlmMonitor } from './LlmMonitor';

// Super admin LLM monitor, "Vital signs".
// The date range and tab live in the URL (?range= or ?from=&to=, ?view=); the data loads in the browser, block by block.

export default async function LlmMonitorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireSession();
  // Backend-enforced too (identity.RequireRole(RoleSuperAdmin) on this route group) — this redirect is just so a
  // non-super-admin never sees a generic error-boundary crash for what's really "you can't be here."
  if (me.role !== 'super_admin') {
    redirect(me.studioId ? `/admin/studios/${me.studioId}` : '/admin/studios');
  }
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return <LlmMonitor sp={{ range: one(sp.range), from: one(sp.from), to: one(sp.to), view: one(sp.view) }} />;
}
