'use client';

// A stage on the board: a quiet grey column with the shared status pill, or (Paused, Dropped) a narrow rail that opens into one.
// Both take drops.
import { useDroppable } from '@dnd-kit/core';
import { ArrowRight, ChevronLeft, ChevronRight, ListFilter, MoreHorizontal, PanelRightClose } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { StatusPill } from '@/app/admin/leads/parts';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { cn } from '@/lib/cn';
import { LEAD_STATUS_LABELS, type LeadStatus } from '@/lib/types';

const SURFACE = 'rounded-[14px] bg-[#F3F1EE]';
const SCROLL = '[scrollbar-color:rgba(18,19,24,.18)_transparent] [scrollbar-width:thin]';

export function Column({ status, count, shown, href, onCollapse, children }: {
  status: LeadStatus; count: number; /** Cards in the list. */ shown: number; href: string; onCollapse?: () => void; children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const label = LEAD_STATUS_LABELS[status];
  const more = count - shown;
  return (
    <section ref={setNodeRef} aria-label={`${label}, ${count} ${count === 1 ? 'lead' : 'leads'}`} className={cn(SURFACE, 'flex min-h-0 min-w-0 flex-col', isOver && 'ring-2 ring-inset ring-site-ink/25')}>
      <header className="flex h-11 shrink-0 items-center gap-2 pl-3 pr-2">
        <StatusPill status={status} />
        <span className="text-[14px] tabular-nums text-site-ink/60">{count.toLocaleString('en-US')}</span>
        <span className="ml-auto flex items-center">
          {onCollapse && <IconButton size="sm" label={`Collapse ${label}`} onClick={onCollapse}><ChevronLeft /></IconButton>}
          <Menu
            label={`${label} column`}
            trigger={<IconButton size="sm" label={`${label} column actions`}><MoreHorizontal /></IconButton>}
            items={[
              { key: 'leads', label: 'Open in Leads', icon: <ListFilter />, href },
              ...(onCollapse ? [{ key: 'collapse', label: 'Collapse', icon: <PanelRightClose />, onSelect: onCollapse }] : []),
            ]}
          />
        </span>
      </header>
      {/* The 4px of top padding keeps a ticked or focused card's outline from being cut off. */}
      <div className={cn('-mt-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-[var(--board-foot,8px)] pt-1', SCROLL)}>
        {shown === 0 && more <= 0 ? (
          <div className="grid min-h-24 place-items-center rounded-[12px] border border-dashed border-site-ink/20 px-3 text-center text-[14px] text-site-ink/55">
            {isOver ? 'Drop to move here' : 'No one here'}
          </div>
        ) : (
          <>
            {children}
            {more > 0 && (
              <Link href={href} className="flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] text-[14px] font-medium text-site-ink2 outline-none hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-site-ink/40">
                + {more.toLocaleString('en-US')} more in Leads <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function Rail({ status, count, onExpand }: { status: LeadStatus; count: number; onExpand: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const label = LEAD_STATUS_LABELS[status];
  return (
    <button
      ref={setNodeRef} type="button" onClick={onExpand} aria-expanded={false} aria-label={`Show ${label}, ${count} ${count === 1 ? 'lead' : 'leads'}`}
      className={cn(SURFACE, 'flex min-h-0 w-10 flex-col items-center gap-3 py-3 text-site-ink2 outline-none transition-colors hover:bg-[#ECE9E4] focus-visible:ring-2 focus-visible:ring-site-ink/50', isOver && 'bg-[#E7E3DD] ring-2 ring-inset ring-site-ink/35')}
    >
      <span className="text-[14px] font-medium [writing-mode:vertical-rl]">{label}</span>
      <span className="text-[13px] tabular-nums text-site-ink/60">{count.toLocaleString('en-US')}</span>
      <ChevronRight className="h-4 w-4 text-site-ink/60" aria-hidden="true" />
    </button>
  );
}
