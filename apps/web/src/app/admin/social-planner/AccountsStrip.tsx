'use client';

import Link from 'next/link';
import { BrandLogo, type BrandName } from '@/components/site/BrandLogo';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { PLATFORMS, PLATFORM_SHORT, connectHref, type Connected, type PlatformName } from './data';

const LOGO: Record<PlatformName, BrandName> = { Instagram: 'Instagram', Facebook: 'Facebook', 'Google Ads': 'Google Ads', 'X (Twitter)': 'X' };

/**
 * One row at the top of a business's planner: each platform, and whether this business can post to it right now (real data:
 * Meta app credentials for Facebook, an active channel for the rest). A failed lookup says so; it is never read as "not connected".
 */
export function AccountsStrip({ businessId, connected, status, onRetry }: {
  businessId: string; connected: Connected | null; status: 'idle' | 'loading' | 'ready' | 'error'; onRetry: () => void;
}) {
  return (
    <div className="border-b border-[var(--border-default)] px-4 py-3.5">
      {status === 'error' || !connected ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px] text-site-ink2">
          {status === 'loading' ? 'Checking accounts…' : 'Couldn’t check accounts'}
          {status !== 'loading' && <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button>}
        </div>
      ) : (
        <ul aria-label="Accounts" className="flex flex-wrap items-center gap-x-8 gap-y-2.5 text-[15px]">
          {PLATFORMS.map((p) => {
            const on = connected[p];
            return (
              <li key={p} className="flex items-center gap-2">
                <BrandLogo name={LOGO[p]} size={16} />
                <span className="font-medium text-site-ink2">{PLATFORM_SHORT[p]}</span>
                <span className="inline-flex items-center gap-1.5 text-site-ink/60">
                  <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', on ? 'bg-site-green' : 'bg-site-ink/25')} />
                  {on ? 'Connected' : 'Not connected'}
                </span>
                {!on && <Link href={connectHref(businessId, p)} className="rounded text-site-ink2 underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30">Connect</Link>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
