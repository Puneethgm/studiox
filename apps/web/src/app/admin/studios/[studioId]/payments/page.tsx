import { Suspense } from 'react';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import BusinessPayments from './BusinessPayments';
import { PaymentsSkeleton } from './PaymentsSkeleton';

// Staff without the `payments` permission never get here: the shell shows NoAccess instead of the page (spec 37), and a 403 from the
// API shows it too. The business's name, slug and currency come from the Studio; the page works without them.
export default async function StudioPaymentsPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const me = await requireSession();
  const studio = await serverFetch<Studio>(`/api/v1/me/studios/${studioId}`).catch(() => null);
  return (
    <Suspense fallback={<PaymentsSkeleton />}>
      <BusinessPayments
        studioId={studioId}
        studioSlug={studio?.slug}
        businessName={studio?.name}
        currency={studio?.currency}
        // Only business admins and super admins can disconnect Stripe; whether the API enforces it too is unverified.
        canDisconnect={me.role === 'super_admin' || me.role === 'studio_admin'}
      />
    </Suspense>
  );
}
