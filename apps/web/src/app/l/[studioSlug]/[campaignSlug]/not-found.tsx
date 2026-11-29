import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { SiteLogo } from '@/components/site/Logo';
import { brandColor } from '@/lib/brand';
import { getStudio } from './data';
import { LogoTile, PublicFrame } from './frame';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Link not found · ${PRODUCT.name}`, robots: { index: false, follow: false } };

export default async function CampaignNotFound() {
  // not-found.tsx gets no params, so the business comes from the path middleware.ts puts on each request.
  const slug = ((await headers()).get('x-pathname') ?? '').match(/^\/l\/([^/?#]+)/)?.[1];
  const studio = slug ? await getStudio(slug).catch(() => null) : null;

  // The business exists; this offer doesn't (or is switched off).
  if (studio) {
    return (
      <PublicFrame brand={brandColor(studio.brandColor)} center>
        <div className="mx-auto w-full max-w-[520px] px-4 py-10 text-center">
          <div className="flex items-center justify-center gap-3">
            <LogoTile brand={studio.brandColor} name={studio.name} logoUrl={studio.logoUrl} />
            <p className="min-w-0 text-left text-[15px] font-medium leading-5 [overflow-wrap:anywhere]">{studio.name}</p>
          </div>
          <h1 className="mt-6 font-display text-[32px] font-normal leading-[1.15] tracking-[-0.02em]">This offer isn’t available</h1>
          <p className="mx-auto mt-3 max-w-[400px] text-[15px] leading-relaxed text-[#6B6862] [overflow-wrap:anywhere]">
            It may have ended, or the link may be wrong. Contact {studio.name} directly for help.
          </p>
        </div>
      </PublicFrame>
    );
  }

  return (
    <PublicFrame center footer={false}>
      <div className="mx-auto w-full max-w-[440px] px-4 py-10 text-center">
        <SiteLogo className="mx-auto h-12 w-auto text-site-ink2" />
        <div className="mt-8 rounded-[20px] border border-[#ECE8E2] bg-white p-8 shadow-[0_1px_2px_rgba(3,3,2,.04),0_16px_40px_-16px_rgba(3,3,2,.14)]">
          <h1 className="font-display text-[32px] font-normal leading-[1.15] tracking-[-0.02em]">Link not found</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-[#6B6862]">Check the link and try again.</p>
          <Link href="/" className="mt-5 inline-block rounded-md text-[15px] font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2">Go to {PRODUCT.name}</Link>
        </div>
      </div>
    </PublicFrame>
  );
}
