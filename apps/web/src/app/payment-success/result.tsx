import Link from 'next/link';
import { cache } from 'react';
import { MessageCircle } from 'lucide-react';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { buttonClass } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { withAlpha } from '@/lib/color';
import { fetchPublicStudio, type PublicStudio } from '@/lib/public';

// Shared by /payment-success and /payment-cancelled (Stripe Checkout return pages): the business behind the `?studio=` slug.
// `whatsappNumber` and `activeCampaignSlug` are not confirmed on the real API (BACKEND-NEEDS.md §2.2): without them the buttons they power
// stay hidden. `/l/{slug}` on its own is a 404, so "Back to {business}" / "Try again" need a campaign.
export type ResultStudio = PublicStudio & { whatsappNumber?: string; activeCampaignSlug?: string };
export type ResultParams = Promise<{ studio?: string | string[]; session_id?: string | string[] }>;

export const firstParam = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** The business for a slug, or null (no slug, unknown slug, API down): the pages then say "the business". Cached so the title and the page share one fetch. */
export const getResultStudio = cache(async (slug?: string): Promise<ResultStudio | null> => {
  if (!slug) return null;
  try { return await fetchPublicStudio(slug); } catch { return null; }
});

/** `https://wa.me/{digits}`, or undefined when the number is missing or too short to be one. */
export function whatsappHref(number?: string) {
  const digits = (number ?? '').replace(/\D/g, '');
  return digits.length >= 7 ? `https://wa.me/${digits}` : undefined;
}

/** The business's active campaign page (`/l/{slug}/{campaign}`), or undefined when the public record names none (or something that isn't a slug). */
export function campaignHref(studio: ResultStudio | null): string | undefined {
  const campaign = studio?.activeCampaignSlug?.trim();
  return studio && campaign && /^[a-z0-9][a-z0-9-]*$/i.test(campaign) ? `/l/${encodeURIComponent(studio.slug)}/${campaign}` : undefined;
}

/** The business's 48px logo (or its sand initials tile) beside its name, at the top of the card. */
export function BusinessBadge({ studio }: { studio: ResultStudio | null }) {
  if (!studio) return null;
  return (
    <div className="mb-[clamp(16px,3vh,24px)] flex items-center justify-center gap-3">
      {studio.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={studio.logoUrl} alt="" className="h-12 w-12 shrink-0 rounded-[14px] bg-white object-cover" style={{ boxShadow: `0 0 0 1px ${withAlpha(studio.brandColor, 0.25)}` }} />
      ) : (
        <InitialsTile name={studio.name} className="h-12 w-12 rounded-[14px] text-[16px]" />
      )}
      <p className="min-w-0 max-w-[240px] line-clamp-2 break-words text-left text-[15px] font-semibold leading-tight text-site-ink">{studio.name}</p>
    </div>
  );
}

/** "Message on WhatsApp", only when the business has a number. `secondary` when another button is the main one. */
export function WhatsAppButton({ studio, secondary }: { studio: ResultStudio | null; secondary?: boolean }) {
  const href = whatsappHref(studio?.whatsappNumber);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClass(secondary ? 'secondary' : 'primary', 'lg', cn(secondary ? 'mt-3' : 'mt-[clamp(16px,3vh,28px)]', 'h-12 w-full text-[14px]'))}>
      <MessageCircle className="h-4 w-4" /> Message on WhatsApp
    </a>
  );
}

/** The main button back to the business's campaign page ("Back to {Business}" / "Try again"), only when there is one. */
export function CampaignButton({ href, children }: { href: string | undefined; children: React.ReactNode }) {
  if (!href) return null;
  return <Link href={href} className={buttonClass('primary', 'lg', 'mt-[clamp(16px,3vh,28px)] h-12 w-full text-[14px]')}><span className="truncate">{children}</span></Link>;
}
