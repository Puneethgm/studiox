import type { Metadata } from 'next';
import { XCircle } from 'lucide-react';
import { AuthShell } from '@/components/site/AuthShell';
import { BusinessBadge, CampaignButton, WhatsAppButton, campaignHref, firstParam, getResultStudio, whatsappHref, type ResultParams } from '../payment-success/result';
import { PRODUCT } from '@/config/InfAIraSocial';

export async function generateMetadata({ searchParams }: { searchParams: ResultParams }): Promise<Metadata> {
  const studio = await getResultStudio(firstParam((await searchParams).studio));
  return { title: `Payment cancelled · ${studio?.name ?? PRODUCT.name}` };
}

export default async function PaymentCancelledPage({ searchParams }: { searchParams: ResultParams }) {
  const studio = await getResultStudio(firstParam((await searchParams).studio));
  const name = studio?.name ?? 'the business';
  const back = campaignHref(studio);

  return (
    <AuthShell homeHref={back}>
      <div className="site-in text-center">
        <BusinessBadge studio={studio} />
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-site-blush"><XCircle className="h-8 w-8 text-rose-700" /></span>
        <h1 className="mt-6 font-display text-[40px] leading-none tracking-[-0.02em]">Payment cancelled</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-500">No charge was made.</p>
        <p className="mt-6 rounded-2xl bg-site-paper p-4 text-left text-[14px] leading-relaxed text-slate-600">
          Changed your mind? You can try again whenever you’re ready
          {whatsappHref(studio?.whatsappNumber) ? <>, or message <span className="font-semibold text-site-ink">{name}</span> on WhatsApp.</> : '.'}
        </p>
        <CampaignButton href={back}>Try again</CampaignButton>
        <WhatsAppButton studio={studio} secondary={!!back} />
      </div>
    </AuthShell>
  );
}
