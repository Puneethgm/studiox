import { PLATFORM_CURRENCY } from '@/app/admin/payments/lib';
import { serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import type { Offer } from './actions';
import { OffersClient } from './OffersClient';

// A failed load throws to error.tsx ("Try again"), so an error is never shown as an empty list.
export default async function OffersPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const [studio, data] = await Promise.all([
    serverFetch<Studio>(`/api/v1/me/studios/${studioId}`),
    serverFetch<{ offers?: Offer[] | null }>(`/api/v1/me/studios/${studioId}/offers`),
  ]);
  // Offer prices are in the business's own currency. (A business with none stored falls back to the platform's, as Plans does.)
  const offers = data.offers ?? [];
  // Keyed by the ids, so a reload that changes the list (an offer added or deleted elsewhere) replaces the client's copy.
  return <OffersClient key={offers.map((o) => o.id).join()} studioId={studioId} currency={studio.currency || PLATFORM_CURRENCY} initial={offers} />;
}
