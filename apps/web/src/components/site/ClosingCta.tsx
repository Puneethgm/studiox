import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SkyCloud, SkyLayers } from './Sky';

type CtaLink = { href: string; label: string };

/**
 * Closing banner above the footer on every marketing page: the home page's sky panel with our two halftone
 * clouds (1080px, 32px radius), a serif headline, a short line and an ink + white button pair.
 */
export function ClosingCta({
  title,
  text = 'Set up in minutes. Connect your channels, add your FAQs, and let your first agent go live today.',
  primary = { href: '/pricing', label: 'Get started' },
  secondary = { href: '/about', label: 'Talk to us' },
}: {
  title: React.ReactNode;
  text?: string;
  primary?: CtaLink;
  secondary?: CtaLink | null;
}) {
  return (
    <section data-reveal className="px-3 pt-[140px] sm:px-6 sm:pt-[180px]">
      <div className="relative isolate mx-auto max-w-[1080px] overflow-clip rounded-[32px] px-6 py-20 text-center sm:py-24">
        <SkyLayers />
        <SkyCloud variant={1} className="left-[-200px] top-[-40px] w-[400px]" />
        <SkyCloud variant={2} className="bottom-[-60px] right-[-220px] w-[440px]" />
        <h2 className="relative mx-auto max-w-[16ch] font-display text-[44px] leading-[1] tracking-[-0.02em] sm:text-[64px]">{title}</h2>
        <p className="relative mx-auto mt-5 max-w-[44ch] text-[16px] text-slate-700">{text}</p>
        <div className="relative mt-8 flex flex-wrap justify-center gap-2.5">
          <Link href={primary.href} className="inline-flex items-center gap-2 rounded-full bg-site-ink px-6 py-3.5 text-[15px] font-medium text-white transition-transform hover:-translate-y-0.5">
            {primary.label} <ArrowRight className="h-4 w-4" />
          </Link>
          {secondary && (
            <Link href={secondary.href} className="site-shadow-sm inline-flex items-center rounded-full bg-white/85 px-6 py-3.5 text-[15px] font-medium transition-transform hover:-translate-y-0.5">
              {secondary.label}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
