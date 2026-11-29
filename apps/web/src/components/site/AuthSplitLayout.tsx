import Link from 'next/link';
import type { ReactNode } from 'react';
import { SiteLogo } from './Logo';
import { SiteSound } from './SiteSound';
import { SkyCloud, SkyLayers } from './Sky';
import { siteFontClass } from './fonts';
import { PRODUCT } from '@/config/InfAIraSocial';

/**
 * The sign-in split layout: sky panel on the left (hidden below 1024px), white form panel on the right with a pill
 * pinned to its top-right corner (`topRight`, normally "Sign out"). Extracted from the 2FA setup page so the 2FA page
 * and the in-app lockout screens (set password, business paused, billing) share one look.
 */
export function AuthSplitLayout({
  headline,
  lead,
  illustration = '/assets/auth-community.webp',
  topRight,
  children,
}: {
  /** Sky-panel headline; leave out for a plain logo-and-illustration panel. */
  headline?: ReactNode;
  lead?: ReactNode;
  illustration?: string;
  topRight?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className={`${siteFontClass} min-h-[100svh] bg-site-paper p-3 text-site-ink sm:p-4 lg:h-[100svh] lg:overflow-hidden`}>
      <SiteSound />
      <div className="grid min-h-[calc(100svh-24px)] gap-3 sm:min-h-[calc(100svh-32px)] lg:h-full lg:min-h-0 lg:grid-cols-[1.2fr_1fr] lg:gap-3.5">
        {/* Brand panel: the same sky, clouds and paper-cut illustration as the login page */}
        <section aria-hidden className="relative isolate hidden min-h-0 flex-col overflow-clip rounded-[24px] lg:flex">
          <SkyLayers />
          <SkyCloud variant={2} className="right-[-220px] top-[-10px] w-[440px]" />
          <SkyCloud variant={1} className="left-[-200px] top-[150px] w-[380px]" />
          <span className="relative z-10 ml-10 mt-[clamp(20px,4vh,36px)] self-start rounded-full bg-white/75 px-6 py-3 backdrop-blur"><SiteLogo className="h-9 w-auto" /></span>
          {headline && (
            <div className="relative z-10 mt-[clamp(16px,4.5vh,56px)] w-full px-10">
              <h1 className="font-display text-[clamp(34px,min(3.6vw,6vh),52px)] leading-[1.05] tracking-[-0.025em] text-site-ink2">{headline}</h1>
              {lead && <p className="mt-[clamp(8px,1.6vh,14px)] text-[clamp(14px,2vh,16px)] leading-[1.5] text-slate-700">{lead}</p>}
            </div>
          )}
          <div className="relative z-0 mt-[clamp(8px,2vh,24px)] min-h-0 flex-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={illustration} alt="" width={1600} height={1045} className="pointer-events-none absolute inset-x-0 bottom-[-2%] h-[102%] w-full select-none object-contain object-bottom" />
          </div>
        </section>

        {/* Form panel */}
        <section className="site-shadow-block relative flex flex-col rounded-[24px] border border-slate-200/70 bg-white px-5 py-6 sm:px-10 lg:min-h-0 lg:overflow-y-auto lg:px-16 lg:py-[clamp(16px,3vh,32px)]">
          <div className="mx-auto flex w-full max-w-[460px] items-center justify-between gap-3 lg:absolute lg:right-[39px] lg:top-[calc(clamp(20px,4vh,36px)+11px)] lg:mx-0 lg:w-auto lg:max-w-none">
            <Link href="/" aria-label={PRODUCT.name} className="lg:hidden"><SiteLogo className="h-8 w-auto" /></Link>
            {topRight}
          </div>
          <div className="mx-auto my-auto w-full max-w-[460px] py-[clamp(12px,3vh,32px)] lg:pt-14">{children}</div>
        </section>
      </div>
    </main>
  );
}
