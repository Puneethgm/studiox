import { unstable_rethrow } from 'next/navigation';
import { serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import { BillingClient, type PlatformPlan } from './BillingClient';

const isPlan = (p: unknown): p is PlatformPlan => !!p && typeof p === 'object' && typeof (p as { name?: unknown }).name === 'string' && !!(p as { name: string }).name;

// Billing loads only its own data: the business (for its current plan) and the platform's plans. A failed business load
// goes to error.tsx; a failed plan list is shown inside the page, so the current plan and the portal still work.
export default async function BillingPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const studio = await serverFetch<Studio>(`/api/v1/me/studios/${studioId}`);
  let plans: PlatformPlan[] | null = null;
  try {
    const data = await serverFetch<unknown>('/api/v1/public/platform/plans'); // a bare array
    if (Array.isArray(data)) plans = data.filter(isPlan);
  } catch (e) {
    unstable_rethrow(e); // a login / 2FA redirect from serverFetch must not be swallowed
  }
  // `key` remounts the client when "Try again" turns a failed plan list into a good one.
  return <BillingClient key={plans ? 'loaded' : 'failed'} studioId={studioId} tier={studio.subscriptionTier ?? ''} plans={plans} />;
}
