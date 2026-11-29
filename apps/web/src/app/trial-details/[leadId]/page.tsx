import type { Metadata } from 'next';
import { paymentMetadata } from '../_payment/metadata';
import { PaymentPage } from './TrialPaymentPage';

type Props = { params: Promise<{ leadId: string }>; searchParams: Promise<{ studio?: string; planId?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { studio, planId } = await searchParams;
  return paymentMetadata(planId ? 'plan' : 'trial', studio, planId);
}

// The trial link the assistant sends a lead. With ?planId= it takes payment for that plan instead.
export default async function TrialDetailsPage({ params, searchParams }: Props) {
  const { leadId } = await params;
  const { studio, planId } = await searchParams;
  return <PaymentPage mode={planId ? 'plan' : 'trial'} leadId={leadId} studioSlug={studio} planId={planId} />;
}
