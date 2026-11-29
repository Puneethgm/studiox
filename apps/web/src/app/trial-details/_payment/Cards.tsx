'use client';

// The platform's own cards: loading, the states, and what happens after paying.
import { ArrowUpRight, Check } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { BRAND_INK, readableOn } from '@/lib/brand';
import { cn } from '@/lib/cn';
import type { SlotDay } from './slots';
import { TimePicker } from './TimePicker';

export const CARD = 'rounded-[20px] border border-[#ECE8E2] bg-white px-5 py-8 text-center shadow-[0_1px_2px_rgba(3,3,2,.04),0_16px_40px_-16px_rgba(3,3,2,.14)] min-[480px]:rounded-[24px] min-[480px]:px-6';
const LINK = 'inline-flex min-h-[32px] items-center gap-1 rounded-md text-[14px] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#030302]';

export function StateCard({ title, body, children }: { title: string; body: ReactNode; children?: ReactNode }) {
  return (
    <section className={CARD}>
      <h1 className="font-display text-[26px] font-normal leading-[1.2] tracking-[-0.015em] [text-wrap:balance]">{title}</h1>
      <p className="mx-auto mt-2 max-w-[340px] text-[15px] leading-relaxed text-[#6B6862] [overflow-wrap:anywhere]">{body}</p>
      {children}
    </section>
  );
}

/** The canvas's shape while the lead, business and page load. */
export function SkeletonCard() {
  const bar = 'animate-pulse rounded-[8px] bg-[#030302]/[.06]';
  return (
    <section className={cn(CARD, 'space-y-3 text-left')} aria-busy="true" aria-label="Loading">
      <div className={cn(bar, 'mb-5 h-7 w-44')} />
      <div className={cn(bar, 'h-10')} />
      <div className={cn(bar, 'h-10')} />
      <div className={cn(bar, 'h-10')} />
      <div className={cn(bar, '!mt-6 h-11')} />
    </section>
  );
}

export interface AfterPayment {
  business: string;
  brand: string;
  leadId: string;
  /** Empty when the business has no times to offer (or one is already booked). */
  days: SlotDay[];
  zone: string | undefined;
}

/**
 * After paying (and, with `already`, for someone who paid before): the receipt when there is one, and the time picker
 * when the business has open times.
 */
export function PaidCard({ business, brand, leadId, days, zone, already, sentence, receiptUrl }: AfterPayment & {
  already?: boolean;
  /** "Your trial at Harbour Café is paid." */
  sentence: string;
  receiptUrl?: string;
}) {
  const [booked, setBooked] = useState('');
  const [skipped, setSkipped] = useState(false);
  const picking = days.length > 0 && !booked && !skipped;
  // A colour too pale to carry white text would also be too pale for the tick: ink instead.
  const tick = readableOn(brand) === '#ffffff' ? brand : BRAND_INK;

  const next = already ? null
    : skipped ? `${business} will contact you to arrange a time.`
      : picking ? 'Pick a time that suits you.'
        : `${business} will contact you to arrange your first visit.`;

  const receipt = receiptUrl && (
    <a href={receiptUrl} target="_blank" rel="noopener noreferrer" className={cn(LINK, 'font-medium')}>
      View receipt <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
    </a>
  );

  return (
    <section className={CARD} aria-live="polite">
      <span aria-hidden="true" className="mx-auto grid h-11 w-11 place-items-center rounded-full" style={{ background: `color-mix(in srgb, ${brand} 12%, transparent)`, color: tick }}>
        <Check className="h-6 w-6" />
      </span>
      <h1 className="mt-4 font-display text-[28px] font-normal leading-[1.15] tracking-[-0.02em] [text-wrap:balance]">
        {booked ? 'You’re booked in' : already ? 'You’re all set' : 'Payment received'}
      </h1>
      <p className="mx-auto mt-2 max-w-[360px] text-[15px] leading-relaxed text-[#6B6862] [overflow-wrap:anywhere] [text-wrap:pretty]">
        {booked ? (
          <><span className="block font-medium text-[#030302]">{booked}</span>{business} will confirm with you.</>
        ) : (
          <>{sentence}{next && ` ${next}`}</>
        )}
      </p>

      {picking && (
        <div className="mt-6 border-t border-[#ECE8E2] pt-5">
          <TimePicker days={days} zone={zone} brand={brand} leadId={leadId} onBooked={setBooked} />
        </div>
      )}

      {(picking || receipt) && (
        <div className={cn('mt-4 flex flex-wrap items-center gap-x-4', picking ? 'justify-between' : 'justify-center')}>
          {picking && <button type="button" onClick={() => setSkipped(true)} className={cn(LINK, 'text-[#6B6862]')}>Skip for now</button>}
          {receipt}
        </div>
      )}
    </section>
  );
}
