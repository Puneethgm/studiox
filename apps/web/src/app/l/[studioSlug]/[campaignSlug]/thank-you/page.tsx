import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Check, Clock, MessageCircle } from 'lucide-react';
import { BRAND_INK, brandColor, readableOn } from '@/lib/brand';
import { isMockMode } from '@/lib/mock/mockFetch';
import { getCampaign, getStudio, isLive } from '../data';
import { LogoTile, PublicFrame } from '../frame';
import { ThanksGate } from './ThanksGate';
import { PRODUCT } from '@/config/InfAIraSocial';

type Params = Promise<{ studioSlug: string; campaignSlug: string }>;

// A thank-you page is only for the person who just sent the form: never indexed.
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { studioSlug, campaignSlug } = await params;
  const [studio, campaign] = await Promise.all([getStudio(studioSlug), getCampaign(studioSlug, campaignSlug)]);
  return {
    title: studio && isLive(campaign) ? `Thanks · ${studio.name}` : `Link not found · ${PRODUCT.name}`,
    robots: { index: false, follow: false },
  };
}

export default async function ThankYouPage({ params, searchParams }: { params: Params; searchParams: Promise<{ demo?: string }> }) {
  const { studioSlug, campaignSlug } = await params;
  // Demo mode only: ?demo=pale tries a pale brand colour, as on the campaign page.
  const demo = isMockMode() ? (await searchParams).demo : undefined;

  // Both at once, as on the campaign page: an unknown business or offer gets its not-found page.
  const [studio, campaign] = await Promise.all([getStudio(studioSlug), getCampaign(studioSlug, campaignSlug)]);
  if (!studio || !isLive(campaign)) notFound();

  const brand = demo === 'pale' ? '#F8E9AE' : brandColor(studio.brandColor);
  // The tick sits on the white card. A colour that wouldn't carry white text is too pale to be the tick there: ink.
  const tick = readableOn(brand) === '#ffffff' ? brand : BRAND_INK;
  const campaignHref = `/l/${encodeURIComponent(studio.slug)}/${encodeURIComponent(campaign.slug)}`;

  return (
    <PublicFrame brand={brand} center>
      <div className="mx-auto w-full max-w-[472px] px-4 py-10">
        <ThanksGate studioSlug={studio.slug} campaignSlug={campaign.slug}>
          <section className="rounded-[16px] border border-[#ECE8E2] bg-white p-5 text-center shadow-[0_1px_2px_rgba(3,3,2,.04),0_16px_40px_-16px_rgba(3,3,2,.14)] sm:rounded-[20px] sm:p-7">
            <div className="flex items-center justify-center gap-3">
              <LogoTile brand={brand} name={studio.name} logoUrl={studio.logoUrl} />
              <p className="min-w-0 text-left text-[15px] font-medium leading-5 [overflow-wrap:anywhere]">{studio.name}</p>
            </div>

            <span aria-hidden="true" className="mx-auto mt-6 grid h-12 w-12 place-items-center rounded-full" style={{ background: `color-mix(in srgb, ${brand} 12%, transparent)`, color: tick }}>
              <Check className="h-6 w-6" />
            </span>

            <h1 className="mt-4 font-display text-[32px] font-normal leading-[1.15] tracking-[-0.02em] [text-wrap:balance]">Thanks, we’ve got your details</h1>
            <p className="mt-3 text-[16px] leading-relaxed text-[#6B6862] [overflow-wrap:anywhere] [text-wrap:balance]">
              {studio.name} will be in touch soon about <strong className="font-semibold text-site-ink2">{campaign.name}</strong>.
            </p>

            {/* What happens next. The public business record has no response-time setting, so no time is promised. */}
            <ul className="mt-6 space-y-3 rounded-[12px] bg-site-sand p-4 text-left text-[14px] leading-5">
              <li className="flex gap-3">
                <MessageCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                <span>They’ll message or call you soon.</span>
              </li>
              <li className="flex gap-3">
                <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Keep an eye on your phone and inbox.</span>
              </li>
            </ul>

            <Link href={campaignHref} className="mt-6 inline-flex items-start gap-2 rounded-md text-[14px] font-medium leading-5 text-site-ink2 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2">
              <ArrowLeft aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 text-left [overflow-wrap:anywhere]">Back to {campaign.name}</span>
            </Link>
          </section>
        </ThanksGate>
      </div>
    </PublicFrame>
  );
}
