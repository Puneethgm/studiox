import type { Metadata } from 'next';
import { paymentMetadata } from '../_payment/metadata';
import { PaymentPage } from '../[leadId]/TrialPaymentPage';

type Props = { searchParams: Promise<{ studio?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return paymentMetadata('preview', (await searchParams).studio);
}

// What a customer would see (branding, saved page, card fields) with payments off, so it is safe without a lead.
// Opened by the page builder and by Settings › Trial page.
export default async function TrialPreviewPage({ searchParams }: Props) {
  return <PaymentPage mode="preview" studioSlug={(await searchParams).studio} />;
}
