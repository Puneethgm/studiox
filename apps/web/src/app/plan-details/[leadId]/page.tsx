import type { Metadata } from 'next';
import { paymentMetadata } from '../../trial-details/_payment/metadata';
import { PaymentPage } from '../../trial-details/[leadId]/TrialPaymentPage';

type Props = { params: Promise<{ leadId: string }>; searchParams: Promise<{ studio?: string; planId?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { studio, planId } = await searchParams;
  return paymentMetadata(planId ? 'plan' : 'trial', studio, planId);
}

// The same branded page as the trial-details flow (same component, same studio-designed layout) — the ?planId=
// query param is what switches it from "pay the trial fee" to "pay for this membership plan". See
// buildPlanCheckoutBody (messaging/service.go), which links here instead of a hosted Stripe Checkout redirect.
export default async function PlanDetailsPage({ params, searchParams }: Props) {
  const { leadId } = await params;
  const { studio, planId } = await searchParams;
  return <PaymentPage mode={planId ? 'plan' : 'trial'} leadId={leadId} studioSlug={studio} planId={planId} />;
}
