import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import PlatformPayments from './PlatformPayments';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata = { title: `Payments · ${PRODUCT.name} admin` };

// Platform billing "The ledger" (super admin only). A business user who types the URL lands on their own payments page.
export default async function SuperAdminPaymentsPage() {
  const me = await requireSession();
  if (me.role !== 'super_admin') redirect(me.studioId ? `/admin/studios/${me.studioId}/payments` : '/admin');
  return (
    <Suspense fallback={null}>
      <PlatformPayments />
    </Suspense>
  );
}
