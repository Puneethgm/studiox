'use client';

// Small pieces the queue, the calendar and the sheets share: the message-status pill, the dot beside a name, the Do not disturb chip
// and the 32px image thumbnail.

import { Moon } from 'lucide-react';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { DOT_LABEL, STATUS_LABEL, type BirthdayApproval, type BirthdayApprovalStatus, type Dot as DotKind } from './logic';

/** Pending butter, Approved sky, Sent mint, Rejected rose, Expired grey: soft sentence-case pills like the Leads status pills. */
const PILL: Record<BirthdayApprovalStatus, string> = {
  pending: 'bg-site-butter text-site-ink2',
  approved: 'bg-site-sky text-site-ink2',
  sent: 'bg-site-mint text-site-ink2',
  rejected: 'bg-site-blush text-site-ink2',
  expired: 'bg-site-ink/[.07] text-site-ink/70',
};

/** The message's status; with no message yet (`status` undefined) a white pill with a grey outline, like "Paused" on Leads. */
export function StatusPill({ status }: { status?: BirthdayApprovalStatus }) {
  return (
    <span className={cn('inline-flex h-6 items-center whitespace-nowrap rounded-full px-3 text-[13px] font-medium', status ? PILL[status] ?? PILL.expired : 'bg-white text-site-ink/70 ring-1 ring-inset ring-site-ink/25')}>
      {status ? STATUS_LABEL[status] ?? status : DOT_LABEL.none}
    </span>
  );
}

// The dot is decoration: the name's own label says the status. A ring keeps the pale fills visible on white.
const DOT: Record<DotKind, string> = {
  none: 'bg-white ring-site-ink/35',
  pending: 'bg-site-butter ring-site-ink/25',
  approved: 'bg-site-sky ring-site-ink/25',
  sent: 'bg-site-mint ring-site-ink/25',
  closed: 'bg-site-ink/25 ring-site-ink/25',
};
export function Dot({ kind, className }: { kind: DotKind; className?: string }) {
  return <span aria-hidden="true" className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-inset', DOT[kind], className)} />;
}

const DND_TEXT = 'This customer asked not to be contacted. Their message won’t be sent.';
/** The grey "Do not disturb" chip. The explanation is a tooltip and also readable text for screen readers. */
export function DndChip() {
  return (
    <Tooltip label={DND_TEXT}>
      <span className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-site-ink/[.07] px-2.5 text-[13px] text-site-ink/70">
        <Moon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        Do not disturb
        <span className="sr-only">. {DND_TEXT}</span>
      </span>
    </Tooltip>
  );
}

/** The message's picture, 32px, opening full size in a new tab. */
export function Thumb({ approval }: { approval: Pick<BirthdayApproval, 'imageUrl'> }) {
  if (!approval.imageUrl) return null;
  return (
    <a href={approval.imageUrl} target="_blank" rel="noopener noreferrer" aria-label="Open the attached image" className="shrink-0 rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30">
      {/* eslint-disable-next-line @next/next/no-img-element -- a user-supplied URL; plain <img> */}
      <img src={approval.imageUrl} alt="" className="h-8 w-8 rounded-[8px] border border-[var(--border-default)] object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
    </a>
  );
}
