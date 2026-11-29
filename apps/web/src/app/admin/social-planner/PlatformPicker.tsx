'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { BrandLogo, type BrandName } from '@/components/site/BrandLogo';
import { cn } from '@/lib/cn';
import { PLATFORMS, PLATFORM_SHORT, type Connected, type PlatformName } from './data';

const LOGO: Record<PlatformName, BrandName> = { Instagram: 'Instagram', Facebook: 'Facebook', 'Google Ads': 'Google Ads', 'X (Twitter)': 'X' };

export type { Connected };

/**
 * Four platform buttons with their official logos. A platform is selectable when this business has it connected
 * (`connected`), or when it is the post's own platform (`keep`, so editing an old post never loses its platform).
 * `connectHref` (a business's planner) puts a "Connect" link under each platform that isn't connected, in place of "Manage channels".
 */
export function PlatformPicker({ labelId, businessId, value, onChange, connected, status, keep, onRetry, connectHref }: {
  labelId: string; businessId: string; value: PlatformName | ''; onChange: (p: PlatformName) => void;
  connected: Connected | null; status: 'idle' | 'loading' | 'ready' | 'error'; keep?: PlatformName; onRetry: () => void;
  connectHref?: (p: PlatformName) => string;
}) {
  const on = (p: PlatformName) => status !== 'loading' && (connected?.[p] === true || p === keep);
  const none = status === 'ready' && !PLATFORMS.some(on);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span id={labelId} className="text-[14px] font-medium text-slate-700">Platform</span>
        {businessId && !connectHref && (
          <Link href={`/admin/studios/${businessId}/channels`} className="rounded text-[14px] text-site-ink2 underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30">
            Manage channels
          </Link>
        )}
      </div>
      <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
        {PLATFORMS.map((p) => {
          const enabled = on(p);
          const selected = value === p;
          const name = PLATFORM_SHORT[p];
          const tile = (
            <button
              key={connectHref ? undefined : p} type="button" role="radio" aria-checked={selected} disabled={!enabled}
              aria-label={enabled || status === 'loading' || !businessId ? name : `${name} · Not connected`}
              onClick={() => onChange(p)}
              className={cn(
                'flex min-h-11 items-center gap-2.5 rounded-[12px] border bg-white px-3 py-1.5 text-left text-[15px] leading-tight text-site-ink2 outline-none transition-[border-color,box-shadow] duration-150',
                'focus-visible:ring-2 focus-visible:ring-site-ink/30',
                selected ? 'border-site-ink2 shadow-[0_0_0_1px_#030302]' : 'border-[var(--border-default)] hover:border-zinc-300',
                !enabled && 'cursor-not-allowed bg-site-ink/[.03] text-site-ink/50 hover:border-[var(--border-default)]',
                status === 'loading' && 'animate-pulse',
              )}
            >
              <BrandLogo name={LOGO[p]} size={20} className={!enabled ? 'opacity-50' : ''} />
              <span className="min-w-0">
                {name}
                {/* The accessible name already says "· Not connected"; on screen the note sits on its own line so every tile wraps the same way. */}
                {!enabled && status !== 'loading' && businessId && <span aria-hidden="true" className="block text-[13px] leading-4">Not connected</span>}
              </span>
            </button>
          );
          if (!connectHref) return tile;
          return (
            <div key={p} className="flex flex-col gap-1">
              {tile}
              {!enabled && status === 'ready' && (
                <Link href={connectHref(p)} className="self-start rounded px-1 text-[13px] text-site-ink2 underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30">
                  Connect {name}
                </Link>
              )}
            </div>
          );
        })}
      </div>
      {!businessId && <p className="mt-1.5 text-[13px] text-site-ink/60">Pick a business first.</p>}
      {none && <p className="mt-1.5 text-[13px] text-site-ink/60">This business has no connected platforms yet.</p>}
      {status === 'error' && (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[14px] text-red-600">
          Couldn’t check this business’s channels.
          <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button>
        </div>
      )}
    </div>
  );
}
