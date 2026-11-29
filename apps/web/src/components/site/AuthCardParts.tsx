import Link from 'next/link';
import { ArrowLeft, type LucideIcon } from 'lucide-react';
import { buttonClass } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

// Small pieces shared by the three password / recovery cards (forgot password, reset password, recover your data), so their
// states read as one family: one Newsreader 36px title, one back link, one icon tile, one field and button look.
// AuthShell itself is untouched; these only live inside its card.

/** Card heading, Newsreader 36px in every state. */
export function AuthTitle({ children }: { children: React.ReactNode }) {
  return <h1 className="font-display text-[36px] leading-none tracking-[-0.02em]">{children}</h1>;
}

/** The one "back" link: 14px medium slate-500 with an ArrowLeft, ink on hover. */
export function AuthBackLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn('mt-8 flex items-center justify-center gap-2 text-[14px] font-medium text-slate-500 transition-colors hover:text-site-ink', className)}>
      <ArrowLeft className="h-4 w-4" /> {children}
    </Link>
  );
}

/** 56px state tile: sky for "go and look" (mail, download), mint for "done". */
export function AuthTile({ icon: Icon, tone }: { icon: LucideIcon; tone: 'sky' | 'mint' }) {
  return (
    <div className={cn('mx-auto mb-6 grid h-14 w-14 place-items-center rounded-2xl', tone === 'sky' ? 'bg-site-sky text-site-ink' : 'bg-site-mint text-emerald-800')}>
      <Icon className="h-6 w-6" aria-hidden />
    </div>
  );
}

/** 15px body copy under a title. */
export const AUTH_BODY = 'mt-4 text-[15px] leading-relaxed text-slate-500 [text-wrap:balance]';
/** 48px field, ink focus ring with the site-sky halo (the sign-in page's look at card scale). */
export const AUTH_INPUT = 'h-12 rounded-xl border-slate-200 bg-white px-4 text-[15px] focus-visible:border-site-ink focus-visible:ring-4 focus-visible:ring-site-sky focus-visible:ring-offset-0';
/** Same field, in error: red border and halo (the ui Input's own `invalid` look would lose to the classes above). */
export const AUTH_INPUT_INVALID = 'border-red-500 focus-visible:border-red-500 focus-visible:ring-red-500/15';
/** Full-width 48px pill buttons (use on Button or on `buttonClass(...)` links). */
export const AUTH_PRIMARY = 'h-12 w-full rounded-full bg-site-ink text-[15px] font-medium text-white hover:brightness-100';
export const AUTH_SECONDARY = 'h-12 w-full rounded-full text-[15px]';
export const AUTH_LABEL = 'text-[13px] font-medium text-slate-600';

/** A link that looks like the card's full-width pill button (primary = ink, secondary = white with a hairline). */
export function AuthLinkButton({ href, variant = 'primary', children, className }: { href: string; variant?: 'primary' | 'secondary'; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn(buttonClass(variant, 'lg', variant === 'primary' ? AUTH_PRIMARY : AUTH_SECONDARY), 'mt-8', className)}>
      {children}
    </Link>
  );
}

/** What the card shows while the page's Suspense boundary resolves: a title bar and two fields, so the card never flashes empty. */
export function AuthCardSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="animate-pulse">
      <div className="mx-auto h-9 w-3/4 rounded-lg bg-site-ink/[.07]" />
      <div className="mx-auto mt-4 h-4 w-5/6 rounded-md bg-site-ink/[.05]" />
      <div className="mt-10 space-y-6">
        <div className="space-y-2.5">
          <div className="h-3.5 w-24 rounded bg-site-ink/[.06]" />
          <div className="h-12 rounded-xl bg-site-ink/[.05]" />
        </div>
        <div className="space-y-2.5">
          <div className="h-3.5 w-32 rounded bg-site-ink/[.06]" />
          <div className="h-12 rounded-xl bg-site-ink/[.05]" />
        </div>
        <div className="h-12 rounded-full bg-site-ink/[.08]" />
      </div>
    </div>
  );
}
