// The tab title for each mode (server side). A title is never worth breaking the page for: any failure leaves the plain one.
import type { Metadata } from 'next';
import { fetchPublicPlans, fetchPublicStudio } from '@/lib/public';
import { pageTitle, type PayMode } from './logic';

export async function paymentMetadata(mode: PayMode, studioSlug?: string, planId?: string): Promise<Metadata> {
  let business: string | undefined;
  let planName: string | undefined;
  try {
    if (studioSlug) {
      business = (await fetchPublicStudio(studioSlug))?.name;
      if (mode === 'plan') planName = (await fetchPublicPlans(studioSlug)).find((p) => p.id === planId)?.planName;
    }
  } catch { /* the business can't be read: the plain title */ }
  // A payment link is for one customer: never indexed.
  return { title: pageTitle(mode, business, planName), robots: { index: false, follow: false } };
}
