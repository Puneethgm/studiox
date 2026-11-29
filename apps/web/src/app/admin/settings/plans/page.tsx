import { unstable_rethrow } from 'next/navigation';
import { serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import { PlansClient, type Plan } from './PlansClient';

// The endpoint returns a bare array. Anything else is a load failure: the client then shows no Save at all,
// so a bad response can never overwrite the real plans.
export default async function PlansPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  // Demo mode only: ?demo=error | empty picks a scenario (lib/mock/platformPlans.ts); ignored otherwise.
  const { demo } = await searchParams;
  const scenario = isMockMode() && (demo === 'error' || demo === 'empty') ? `?demo=${demo}` : '';
  let plans: Plan[] | null = null;
  try {
    const data = await serverFetch<unknown>(`/api/v1/public/platform/plans${scenario}`);
    if (Array.isArray(data) && data.every((p) => p && typeof p === 'object' && !Array.isArray(p))) plans = data as Plan[];
  } catch (e) {
    unstable_rethrow(e); // a login / 2FA redirect from serverFetch must not be swallowed
  }
  // `key` remounts the editor when "Retry" turns a failed load into a good one.
  return <PlansClient key={plans ? 'loaded' : 'failed'} initial={plans} />;
}
