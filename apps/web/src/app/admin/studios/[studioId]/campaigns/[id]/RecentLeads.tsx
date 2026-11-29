// The campaign's ten newest leads, in the Leads page's row style at 44px. The whole row opens the lead through the name link,
// which is stretched over the row. Below 768px each lead is a small stacked item.
import Link from 'next/link';
import { fmtDate } from '@/app/admin/leads/data';
import { StatusPill } from '@/app/admin/leads/parts';
import { Badge } from '@/components/ui/Badge';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { cn } from '@/lib/cn';
import type { Lead } from '@/lib/types';
import { personName } from './data';
import { DetailCard, ViewAll } from './parts';

const COLS = 'md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_112px_108px]';
const dash = <span aria-label="None" className="text-site-ink/45">—</span>;

function Row({ lead: l, studioId }: { lead: Lead; studioId: string }) {
  const name = personName(l);
  const email = l.email?.trim() ?? '', phone = l.phone?.trim() ?? '', plan = l.fitnessPlan?.trim() ?? '';
  return (
    <div
      role="row"
      className={cn(
        'relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-b border-[var(--border-default)] px-3 py-2.5 text-[15px] transition-colors last:border-b-0 hover:bg-site-ink/[.03] md:min-h-11 md:py-0.5',
        COLS,
      )}
    >
      <div role="cell" className="flex min-w-0 items-center gap-2.5">
        <InitialsTile name={name} className="h-6 w-6 rounded-full text-[12px]" />
        <Link
          href={`/admin/studios/${studioId}/leads/${l.id}`} title={name}
          className="min-w-0 truncate text-[15px] font-medium text-site-ink2 outline-none after:absolute after:inset-0 after:rounded-[8px] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-site-ink/35"
        >
          {name}
        </Link>
      </div>
      <div role="cell" className="min-w-0 leading-[18px] max-md:col-span-2 max-md:row-start-2 max-md:pl-[34px]">
        {email || phone ? (
          <>
            <span className="block truncate text-site-ink2">{email || phone}</span>
            {email && phone && <span className="block truncate text-[14px] text-site-ink/60">{phone}</span>}
          </>
        ) : dash}
      </div>
      <div role="cell" className="min-w-0 max-md:row-start-3 max-md:pl-[34px]">
        {plan ? <Badge tone="sand" size="md" className="block max-w-full !w-fit truncate">{plan}</Badge> : dash}
      </div>
      <div role="cell" className="max-md:col-start-2 max-md:row-start-1 max-md:justify-self-end"><StatusPill status={l.status} /></div>
      <div role="cell" suppressHydrationWarning className="whitespace-nowrap text-[14px] tabular-nums text-site-ink/60 max-md:col-start-2 max-md:row-start-3 max-md:justify-self-end">{fmtDate(l.createdAt)}</div>
    </div>
  );
}

export function RecentLeads({ studioId, leads, total, leadsHref }: { studioId: string; leads: Lead[]; total: number; leadsHref: string }) {
  return (
    <DetailCard title="Recent leads" aside={total > 0 ? <ViewAll href={leadsHref}>View all {total} {total === 1 ? 'lead' : 'leads'}</ViewAll> : undefined}>
      {leads.length === 0 ? (
        <p className="mt-2 text-[15px] text-site-ink/60">No leads yet.</p>
      ) : (
        <div role="table" aria-label="Recent leads" className="mt-3">
          <div role="row" className={cn('hidden h-9 items-center gap-x-4 rounded-[10px] bg-site-paper px-3 text-[14px] text-site-ink/60 md:grid', COLS)}>
            {['Lead', 'Contact', 'Plan', 'Status', 'Created'].map((h) => <span key={h} role="columnheader">{h}</span>)}
          </div>
          {leads.map((l) => <Row key={l.id} lead={l} studioId={studioId} />)}
        </div>
      )}
    </DetailCard>
  );
}
