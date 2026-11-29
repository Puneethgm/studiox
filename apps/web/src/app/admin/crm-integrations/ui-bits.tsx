'use client';

// Small shared pieces for the CRM page: initials tile, status pill, readiness meter, tooltip, sheet, combobox.

import * as Tooltip from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { OPERATION_CATALOG } from './types';
import type { OpState } from './crm-data';

export { InitialsTile } from '@/components/ui/InitialsTile';

/** Sentence-case status pill: Active = mint, Draft = butter. */
export function StatusPill({ status, className }: { status: 'active' | 'draft'; className?: string }) {
  return (
    <span className={cn('inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium leading-none text-site-ink2', status === 'active' ? 'bg-site-mint' : 'bg-site-butter', className)}>
      {status === 'active' ? 'Active' : 'Draft'}
    </span>
  );
}

export const STATE_LABEL: Record<OpState, string> = { reviewed: 'Reviewed', review: 'Needs review', missing: 'Not found' };

const SEG: Record<OpState, string> = {
  reviewed: 'bg-site-green ring-1 ring-inset ring-black/10',
  review: 'bg-site-yellow ring-1 ring-inset ring-black/10',
  missing: 'bg-transparent ring-1 ring-inset ring-site-ink/20',
};

/** Six segments, one per operation, coloured by that operation's state. `wide` = the detail card's 8px meter with tooltips. */
export function Meter({ states, wide = false, className }: { states: OpState[]; wide?: boolean; className?: string }) {
  return (
    <div role="img" aria-label={`${states.filter((s) => s !== 'missing').length} of ${states.length} operations mapped`} className={cn('flex', wide ? 'gap-1' : 'gap-[3px]', className)}>
      {states.map((s, i) => {
        const seg = <span className={cn('block rounded-full', wide ? 'h-2 flex-1' : 'h-2 w-[18px]', SEG[s])} />;
        return wide
          ? <Tip key={i} label={`${OPERATION_CATALOG[i]!.label} · ${STATE_LABEL[s]}`} className="flex-1">{seg}</Tip>
          : <span key={i} className={cn('block h-2 w-[18px] rounded-full', SEG[s])} />;
      })}
    </div>
  );
}

/** Instant ink tooltip (hover and keyboard focus). Wraps a non-interactive span so disabled buttons can carry one too. */
export function Tip({ label, children, className, side = 'top' }: { label: ReactNode; children: ReactNode; className?: string; side?: 'top' | 'bottom' }) {
  return (
    <Tooltip.Provider delayDuration={80}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild><span className={cn('inline-flex', className)}>{children}</span></Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content side={side} sideOffset={6} collisionPadding={12} className="z-[130] rounded-[10px] bg-site-ink px-3 py-1.5 text-[13px] leading-[17px] text-white/90 shadow-card-hover">
            {label}
            <Tooltip.Arrow className="fill-site-ink" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

/** Scroll the Connect card into view (when a business is picked from the map or a list). */
export function focusConnectCard() {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById('connect-business')?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}

export { Sheet } from '@/components/ui/Sheet';

export { Combobox, type ComboItem } from '@/components/ui/Combobox';
