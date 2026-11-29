'use client';

// Cell pieces of the Leads table that the platform page and a business's page share, so both look the same:
// truncating text, the status pill, the flag icons and the source logo. `large` is the business page's 24px pill and 18px icons.

import { Bell, CircleCheck, Flame, Footprints, Globe, Hand, Link2 as LinkIcon, Moon, Users } from 'lucide-react';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { LEAD_STATUS_LABELS, type LeadStatus } from '@/lib/types';
import { JOURNEY, STATUS_PILL, humanizeSource, journeyStep, sourceLogo, type Flag } from './data';

const FLAG_ICON = { hot: Flame, person: Hand, reminder: Bell, dnd: Moon, trial: CircleCheck } as const;
const SOURCE_ICON: Record<string, React.ElementType> = { referral: Users, 'walk-in': Footprints, website: LinkIcon };

/** One line of text that truncates, with the full text in a tooltip. */
export function Clip({ text, className }: { text: string; className?: string }) {
  return <Tooltip label={text}><span className={cn('block truncate', className)}>{text}</span></Tooltip>;
}

/** The pill's shape; `className` gives its colour. Also the Inbox's scheduled-message statuses. */
export function Pill({ large, className, children }: { large?: boolean; className: string; children: React.ReactNode }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full font-medium', large ? 'h-6 px-3 text-[13px]' : 'h-[22px] px-2.5 text-[12px]', className)}>{children}</span>;
}

export function StatusPill({ status, large }: { status: LeadStatus; large?: boolean }) {
  return <Pill large={large} className={STATUS_PILL[status] ?? STATUS_PILL.dropped}>{LEAD_STATUS_LABELS[status] ?? status}</Pill>;
}

/** Four dots filled up to the lead's stage. Nothing for Paused and Dropped. The pill beside it says the same in words. */
export function JourneyDots({ status }: { status: LeadStatus }) {
  const step = journeyStep(status);
  if (!step) return null;
  return (
    <span aria-hidden="true" data-journey={step} className="flex shrink-0 items-center gap-[3px]">
      {JOURNEY.map((s, i) => <span key={s} className={cn('h-1.5 w-1.5 rounded-full', i < step ? 'bg-site-fill-mint' : 'ring-1 ring-inset ring-site-ink/25')} />)}
    </span>
  );
}

export function Flags({ flags, large }: { flags: Flag[]; large?: boolean }) {
  return (
    <>
      {flags.map((fl) => {
        const Icon = FLAG_ICON[fl.key];
        return (
          <Tooltip key={fl.key} label={fl.label}>
            <span className="inline-flex"><Icon aria-label={fl.label} role="img" className={cn(large ? 'h-[18px] w-[18px]' : 'h-4 w-4', fl.overdue ? 'text-rose-500' : 'text-site-ink/70')} strokeWidth={1.75} /></span>
          </Tooltip>
        );
      })}
    </>
  );
}

/** A source's mark on its own: the official logo for Instagram, Facebook, TikTok and WhatsApp, a plain icon for the rest. */
export function SourceIcon({ raw, className = 'h-4 w-4' }: { raw: string; className?: string }) {
  const logo = sourceLogo(raw), Icon = SOURCE_ICON[raw.trim().toLowerCase()] ?? Globe;
  return logo
    // eslint-disable-next-line @next/next/no-img-element -- the official logo, never recoloured
    ? <img src={logo} alt="" width={16} height={16} className={cn('shrink-0', className)} />
    : <Icon className={cn('shrink-0 text-site-ink/60', className)} strokeWidth={1.75} aria-hidden="true" />;
}

/** The source's mark, then the readable name. */
export function Source({ raw }: { raw: string }) {
  if (!raw.trim()) return <span aria-label="None" className="text-site-ink/45">—</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <SourceIcon raw={raw} />
      <Clip text={humanizeSource(raw)} className="text-site-ink2" />
    </span>
  );
}
