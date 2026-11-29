import type { Metadata } from 'next';
import { paymentMetadata } from '../../_payment/metadata';
import { PaymentPage } from '../../[leadId]/TrialPaymentPage';

type Props = { params: Promise<{ studioSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return paymentMetadata('signup', (await params).studioSlug);
}

// The static signup link, safe to share anywhere (a broadcast, a bio link): the lead is created when they pay,
// unlike the per-lead /trial-details/{leadId} link sent after a specific conversation.
export default async function TrialSignupPage({ params }: Props) {
  const { studioSlug } = await params;
  return <PaymentPage mode="signup" studioSlug={studioSlug} />;
}
