import type { Metadata } from 'next';
import { CheckCircle2, Receipt } from 'lucide-react';
import { AuthShell } from '@/components/site/AuthShell';
import { CopyReference } from './CopyReference';
import { BusinessBadge, CampaignButton, WhatsAppButton, campaignHref, firstParam, getResultStudio, type ResultParams } from './result';
import { PRODUCT } from '@/config/InfAIraSocial';

// Stripe Checkout's return page. Nothing here can confirm the payment: the repo has no endpoint that looks a checkout session up, so the page
// says it is being confirmed rather than "Payment received", and shows only the end of the session id as a reference.
export async function generateMetadata({ searchParams }: { searchParams: ResultParams }): Promise<Metadata> {
  const studio = await getResultStudio(firstParam((await searchParams).studio));
  return { title: `Payment received · ${studio?.name ?? PRODUCT.name}` };
}

export default async function PaymentSuccessPage({ searchParams }: { searchParams: ResultParams }) {
  const params = await searchParams;
  const studio = await getResultStudio(firstParam(params.studio));
  const sessionId = firstParam(params.session_id);
  const reference = sessionId?.slice(-8);
  const back = campaignHref(studio);

  return (
    <AuthShell homeHref={back}>
      <div className="site-in text-center">
        <BusinessBadge studio={studio} />
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-site-mint"><CheckCircle2 className="h-7 w-7 text-emerald-700" /></span>
        <h1 className="mt-[clamp(12px,2.5vh,24px)] font-display text-[clamp(28px,4.2vh,36px)] leading-[1.05] tracking-[-0.02em] [text-wrap:balance]">Thanks, your payment is being confirmed</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-500">
          <span className="font-semibold text-site-ink">{studio?.name ?? 'The business'}</span> will be in touch with the details.
        </p>

        {reference && (
          <div className="mt-[clamp(14px,3vh,28px)] flex items-center gap-3 rounded-2xl bg-site-paper p-3 text-left">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white"><Receipt className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-slate-500">Reference</p>
              <p className="font-mono text-[14px] font-semibold tracking-wide text-site-ink">{reference}</p>
            </div>
            <CopyReference value={reference} />
          </div>
        )}

        <CampaignButton href={back}>Back to {studio?.name}</CampaignButton>
        <WhatsAppButton studio={studio} secondary={!!back} />
      </div>
    </AuthShell>
  );
}
