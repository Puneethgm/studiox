// "Where these {n} leads are": one thin stacked bar and a legend that links to the Leads page. The counts cover every lead in the campaign.
import { Copy } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { LEAD_STATUS_LABELS, type LeadStatus } from '@/lib/types';
import { STAGES, memberPercent, stageTitle, type CampaignLeads } from './data';
import { DetailCard, ViewAll } from './parts';

// The status pills' colours; the two greys are a step apart so Contacted and Dropped read as different.
const FILL: Record<LeadStatus, string> = {
  new: 'bg-site-sky', contacted: 'bg-[#E4E1DC]', trial_booked: 'bg-site-butter', member: 'bg-site-mint',
  paused: 'bg-white ring-1 ring-inset ring-site-ink/30', dropped: 'bg-[#C6C2BB]',
};

export function StageCard({ leads, leadsHref, canCopy, onCopy }: { leads: CampaignLeads; leadsHref: string; canCopy: boolean; onCopy: () => void }) {
  const { total, counts } = leads;
  if (total === 0) {
    return (
      <DetailCard title="Where these leads are">
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-3">
          <p className="text-[15px] text-site-ink/60">No leads yet. Share the link to start collecting them.</p>
          <Button variant="secondary" size="sm" disabled={!canCopy} onClick={onCopy} leftIcon={<Copy className="h-4 w-4" />}>Copy link</Button>
        </div>
      </DetailCard>
    );
  }
  return (
    <DetailCard
      title={stageTitle(total)}
      aside={
        <div className="flex flex-wrap items-center gap-x-4">
          <span className="text-[14px] text-site-ink/60">{memberPercent(counts.member, total)}% became members</span>
          <ViewAll href={leadsHref}>View all leads</ViewAll>
        </div>
      }
    >
      {/* The legend below says the same in words, so the bar is hidden from screen readers. */}
      <div aria-hidden="true" data-testid="stage-bar" className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full">
        {STAGES.filter((s) => counts[s] > 0).map((s) => (
          <Tooltip key={s} label={`${LEAD_STATUS_LABELS[s]}: ${counts[s]}`}>
            <span className={cn('block h-full min-w-1', FILL[s])} style={{ flex: `${counts[s]} 1 0%` }} />
          </Tooltip>
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-3 min-[1100px]:flex min-[1100px]:flex-wrap min-[1100px]:gap-x-8">
        {STAGES.map((s) => {
          const body = (
            <>
              <span aria-hidden="true" className={cn('h-2.5 w-2.5 shrink-0 rounded-full', FILL[s])} />
              <span>{LEAD_STATUS_LABELS[s]}</span>
              <span className="font-semibold tabular-nums">{counts[s]}</span>
            </>
          );
          const cls = '-mx-1.5 inline-flex h-7 items-center gap-2 whitespace-nowrap rounded-full px-1.5 text-[15px]';
          return (
            <li key={s}>
              {counts[s] > 0
                ? <Link href={`${leadsHref}&status=${s}`} className={cn(cls, 'text-site-ink2 outline-none transition-colors hover:bg-site-ink/[.05] focus-visible:ring-2 focus-visible:ring-site-ink/30')}>{body}</Link>
                : <span className={cn(cls, 'text-site-ink/55')}>{body}</span>}
            </li>
          );
        })}
      </ul>
    </DetailCard>
  );
}
