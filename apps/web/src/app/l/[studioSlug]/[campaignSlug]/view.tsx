import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { brandColor } from '@/lib/brand';
import { LogoTile, PublicFrame } from './frame';
import { Description, HeroMedia } from './media';

/**
 * The public campaign page (screen 44), shared by the live route and the admin previews (New campaign, Add business).
 * "The business's own page": paper with a faint wash of its colour, then the hero, logo, title and description beside
 * the form card (one column below 1024px).
 *
 * `preview` keeps the one-column layout whatever the window width, so it fits inside an admin card, and drops the
 * full-window height and the fade. `only="form"` shows just the form card.
 */
export function CampaignPageView({
  brand,
  name,
  logoUrl,
  heroImageUrl,
  heroVideoUrl,
  campaignName,
  description,
  form,
  preview = false,
  only = 'page',
}: {
  /** The business's raw brand colour; anything unusable becomes ink. */
  brand: string;
  name: string;
  logoUrl?: string | null;
  heroImageUrl?: string;
  heroVideoUrl?: string;
  /** The campaign's title. A node so the New campaign preview can show a grey "Campaign name" while it is empty. */
  campaignName: ReactNode;
  description?: string | null;
  form: ReactNode;
  preview?: boolean;
  only?: 'page' | 'form';
}) {
  const color = brandColor(brand);
  const card = (
    <section className="w-full rounded-[16px] border border-[#ECE8E2] bg-white p-5 shadow-[0_1px_2px_rgba(3,3,2,.04),0_16px_40px_-16px_rgba(3,3,2,.14)] sm:rounded-[20px] sm:p-7">
      {form}
    </section>
  );

  if (only === 'form') {
    return (
      <PublicFrame brand={color} preview={preview}>
        <div className="mx-auto w-full max-w-[552px] px-4 pt-8">{card}</div>
      </PublicFrame>
    );
  }

  return (
    <PublicFrame brand={color} preview={preview}>
      <div className={cn(
        'mx-auto w-full max-w-[552px] px-4 pt-4',
        !preview && 'animate-[site-fade_.2s_ease-out_both] motion-reduce:animate-none sm:pt-6 lg:grid lg:max-w-[1104px] lg:grid-cols-[minmax(0,480px)_minmax(0,480px)] lg:items-center lg:justify-center lg:gap-x-20 lg:px-8 lg:pt-8',
      )}>
        <div className="min-w-0">
          <HeroMedia image={heroImageUrl} video={heroVideoUrl} alt={name} preview={preview} />
          <div className="flex items-center gap-3">
            <LogoTile brand={color} name={name} logoUrl={logoUrl} />
            <p className="min-w-0 text-[15px] font-medium leading-5 [overflow-wrap:anywhere]">{name}</p>
          </div>
          <h1 className={cn('mt-4 font-display text-[32px] font-normal leading-[1.1] tracking-[-0.02em] [overflow-wrap:anywhere]', !preview && 'lg:text-[44px]')}>{campaignName}</h1>
          {description && <Description text={description} preview={preview} />}
        </div>
        <div className={cn('mt-5', !preview && 'lg:mt-0')}>{card}</div>
      </div>
    </PublicFrame>
  );
}
