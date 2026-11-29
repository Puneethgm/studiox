'use client';

import * as Tooltip from '@radix-ui/react-tooltip';
import { Info } from 'lucide-react';
import { cn } from '@/lib/cn';
import { ErrorState } from '@/components/ui/ErrorState';

/** Health colours, from the theme's panel tints: green = healthy, yellow = degraded, rose = failing. */
export const HEALTH_COLOR = { great: '#9BD8A9', ok: '#FDE99B', bad: '#F6B9CD', empty: 'rgba(3,3,2,.08)' } as const;

/** A white card (20px corners, the site's block shadow). */
export function Panel({ className, children, id, 'aria-label': ariaLabel }: { className?: string; children: React.ReactNode; id?: string; 'aria-label'?: string }) {
  return <section id={id} aria-label={ariaLabel} className={cn('site-shadow-block rounded-[20px] bg-white', className)}>{children}</section>;
}

export function PanelTitle({ children, sub, right }: { children: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2 xl:text-[24px]">{children}</h2>
        {sub && <p className="text-[13px] leading-5 text-site-ink/65 xl:text-[14px]">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-[20px] bg-white/70 ring-1 ring-black/[0.04]', className)} />;
}

/** One block's failure: friendly copy and "Try again", in a card of its own (the rest of the page keeps working). */
export function BlockError({ what, error, onRetry, className }: { what: string; error: Error; onRetry: () => void; className?: string }) {
  return (
    <Panel className={className}>
      <ErrorState compact title={`Couldn’t load ${what}`} error={error} onRetry={onRetry} />
    </Panel>
  );
}

/** An (i) button with a tooltip that opens on hover and keyboard focus. */
export function InfoTip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={100}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button type="button" aria-label={label} className="inline-grid h-5 w-5 shrink-0 place-items-center rounded-full text-site-ink/55 outline-none transition-colors hover:text-site-ink2 focus-visible:ring-2 focus-visible:ring-site-ink/25">
            <Info className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content side="top" sideOffset={6} collisionPadding={12} className="z-[70] max-w-[260px] rounded-[10px] bg-site-ink px-3 py-2 text-[12px] leading-[17px] text-white/85 shadow-card-hover">
            {children}
            <Tooltip.Arrow className="fill-site-ink" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
