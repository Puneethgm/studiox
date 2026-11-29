import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { isMockMode } from '@/lib/mock/mockFetch';
import { brandColor } from '@/lib/brand';
import { getCampaign, getStudio, isLive } from './data';
import { LeadForm } from './form';
import { CampaignPageView } from './view';
import { PRODUCT } from '@/config/InfAIraSocial';

type Params = Promise<{ studioSlug: string; campaignSlug: string }>;

const NOT_FOUND_TITLE = `Link not found · ${PRODUCT.name}`;

/** The address this page is being read at: NEXT_PUBLIC_SITE_URL when set, else the request's own host. */
async function siteOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '');
  if (configured) return configured;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3010';
  const proto = h.get('x-forwarded-proto')?.split(',')[0] ?? (/^(localhost|127\.)/.test(host) ? 'http' : 'https');
  return `${proto}://${host}`;
}

const absolute = (origin: string, url: string | undefined) => {
  if (!url) return undefined;
  try { return new URL(url, `${origin}/`).toString(); } catch { return undefined; }
};

// What a shared link shows: the offer, the business, and its photo or logo.
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { studioSlug, campaignSlug } = await params;
  const [studio, campaign] = await Promise.all([getStudio(studioSlug), getCampaign(studioSlug, campaignSlug)]);
  if (!studio || !isLive(campaign)) return { title: NOT_FOUND_TITLE, robots: { index: false, follow: false } };

  const origin = await siteOrigin();
  const title = `${campaign.name} · ${studio.name}`;
  const description = (campaign.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 160).trim()
    || `Leave your details and ${studio.name} will get back to you.`;
  const url = `${origin}/l/${encodeURIComponent(studio.slug)}/${encodeURIComponent(campaign.slug)}`;
  const image = absolute(origin, studio.bookingHeroImageUrl || studio.logoUrl);
  const images = image ? [image] : [];
  return {
    title,
    description,
    openGraph: { type: 'website', title, description, url, images },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images },
  };
}

export default async function CampaignFormPage({ params, searchParams }: { params: Params; searchParams: Promise<{ demo?: string }> }) {
  const { studioSlug, campaignSlug } = await params;
  // Demo mode only: ?demo=error shows the error page; ?demo=pale tries a pale brand colour.
  const demo = isMockMode() ? (await searchParams).demo : undefined;
  if (demo === 'error') throw new Error('Demo: the API is down');

  // Both at once. When only the campaign is missing, not-found.tsx can still name the business.
  const [studio, campaign] = await Promise.all([getStudio(studioSlug), getCampaign(studioSlug, campaignSlug)]);
  if (!studio || !isLive(campaign)) notFound();

  const brand = demo === 'pale' ? '#F8E9AE' : brandColor(studio.brandColor);
  // The API calls these `fitnessPlans` (and the pick `fitnessPlan`); to the page they are the form's options.
  const options = campaign.fitnessPlans ?? [];

  return (
    <CampaignPageView
      brand={brand}
      name={studio.name}
      logoUrl={studio.logoUrl}
      heroImageUrl={studio.bookingHeroImageUrl}
      heroVideoUrl={studio.bookingHeroVideoUrl}
      campaignName={campaign.name}
      description={campaign.description}
      form={<LeadForm studioSlug={studio.slug} campaignSlug={campaign.slug} options={options} brandColor={brand} businessName={studio.name} />}
    />
  );
}
