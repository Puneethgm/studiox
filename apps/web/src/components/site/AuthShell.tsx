import Link from 'next/link';
import { SiteLogo } from './Logo';
import { siteFontClass } from './fonts';
import { SiteSound } from './SiteSound';
import { SkyCloud, SkyLayers } from './Sky';
import { PRODUCT } from '@/config/InfAIraSocial';

/** The one visible way back to the website from the login / account pages: a 36px "Home" pill (nav button size). */
export function HomeButton({ className = '', href = '/' }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={`inline-flex h-9 shrink-0 items-center rounded-full border border-slate-200 bg-white/80 px-4 text-[14px] font-medium text-site-ink backdrop-blur transition-colors hover:bg-white ${className}`}>
      Home
    </Link>
  );
}

/** Shared sky (Sky.tsx) with the logo and a centred card: used by the small account/status pages. */
/** `homeHref` points the "Home" pill somewhere else (a business's own page, say); the logo always goes to the website. */
export function AuthShell({ children, wide = false, homeHref = '/' }: { children: React.ReactNode; wide?: boolean; homeHref?: string }) {
  return (
    <main className={`${siteFontClass} min-h-[100svh] bg-site-paper p-3 text-site-ink sm:p-4`}>
      <SiteSound />
      <div className="relative isolate flex min-h-[calc(100svh-24px)] flex-col items-center overflow-clip rounded-[24px] px-4 py-[clamp(12px,2.5vh,24px)] sm:min-h-[calc(100svh-32px)]">
        <SkyLayers />
        <SkyCloud variant={2} className="right-[-260px] top-[40px] w-[500px]" />
        <SkyCloud variant={1} className="left-[-240px] top-[38%] w-[480px]" />
        <div className="relative z-10 flex w-full items-center justify-between gap-3 sm:px-2">
          <Link href="/" aria-label={`${PRODUCT.name} home`} className="rounded-full bg-white/70 px-4 py-2 backdrop-blur">
            <SiteLogo className="h-7 w-auto" />
          </Link>
          <HomeButton href={homeHref} />
        </div>
        <div className={`relative z-10 my-auto w-full py-[clamp(12px,3vh,40px)] ${wide ? 'max-w-[560px]' : 'max-w-[420px]'}`}>
          <div className="site-shadow-block rounded-[28px] bg-white p-6 sm:p-[clamp(24px,4vh,36px)]">{children}</div>
        </div>
        <p className="relative z-10 text-[12px] text-slate-600">© {new Date().getFullYear()} {PRODUCT.name} · <Link href="/privacy" className="hover:underline">Privacy</Link> · <Link href="/terms" className="hover:underline">Terms</Link></p>
      </div>
    </main>
  );
}

/** Shared visual tokens for forms on the marketing/auth pages. */
export const authInput = 'h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-[15px] text-site-ink placeholder:text-slate-400 outline-none transition focus:border-site-ink focus:ring-4 focus:ring-site-sky';
export const authLabel = 'mb-1.5 block text-[13px] font-medium text-slate-600';
export const authButton = 'inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-site-ink px-6 text-[15px] font-medium text-white transition-transform hover:-translate-y-px disabled:opacity-60 disabled:hover:translate-y-0';
export const authTitle = 'font-display text-[40px] leading-[1] tracking-[-0.02em]';
