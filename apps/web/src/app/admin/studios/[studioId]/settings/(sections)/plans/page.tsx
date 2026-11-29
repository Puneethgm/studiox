import { PLATFORM_CURRENCY } from '@/app/admin/payments/lib';
import { serverFetch } from '@/lib/auth';
import type { Plan, Studio } from '@/lib/types';
import { PlansClient } from './PlansClient';

// A failed load throws to error.tsx ("Try again"), so an error is never shown as an empty list.
export default async function PlansPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const [studio, data] = await Promise.all([
    serverFetch<Studio>(`/api/v1/me/studios/${studioId}`),
    serverFetch<{ plans?: Plan[] | null }>(`/api/v1/me/studios/${studioId}/plans`),
  ]);
  // Plan prices are in the business's own currency. (A business with none stored falls back to the platform's, as before.)
  return <PlansClient studioId={studioId} currency={studio.currency || PLATFORM_CURRENCY} initial={data.plans ?? []} />;
}
