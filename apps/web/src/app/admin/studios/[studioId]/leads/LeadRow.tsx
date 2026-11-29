'use client';

// The Leads table's header and rows. Text is 15px (names 16px), rows at least 60px, like the platform Campaigns table.
// Columns by width: 1280px+ adds Contact and Source, 1440px+ Attempts and Last contacted, 1700px+ Owner (only when a lead on the
// page has one). Below 1280px they drop out in that order; below 1024px each lead is a small stacked item.

import { ArrowDown, ArrowUp, ArrowUpRight, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Menu } from '@/components/ui/Menu';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import type { Lead } from '@/lib/types';
import { Clip, Flags, Source, StatusPill } from '@/app/admin/leads/parts';
import { DEFAULT_SORT, bizFlags, fmtDate, leadName, splitTags, type Sort, type SortKey } from './data';
import { deleteLeadWithConfirm } from './deleteLead';
import { LeadRowCheckbox } from './LeadRowCheckbox';
import { useLeadSelection } from './LeadSelectionContext';
import { SelectAllCheckbox } from './SelectAllCheckbox';

// DOM order of the cells in the header and in every row: ☐, Lead, Contact, Campaign, Source, Status, Attempts, Last contacted, Flags, Created, Owner, ⋯.
// A cell hidden at a width (display: none) leaves the grid, so each template lists exactly the cells shown there.
const COLS = cn(
  'lg:grid-cols-[16px_minmax(0,1.5fr)_minmax(0,1.1fr)_100px_104px_104px_36px]',                                                       // 1024–1279: Lead, Campaign, Status, Flags, Created
  'xl:grid-cols-[16px_minmax(0,1.4fr)_minmax(0,1.4fr)_minmax(0,1fr)_104px_100px_104px_104px_36px]',                                    // 1280–1439: + Contact, Source
  'min-[1440px]:grid-cols-[16px_minmax(0,1.4fr)_minmax(0,1.4fr)_minmax(0,1fr)_104px_100px_60px_100px_104px_104px_36px]',               // 1440+: + Attempts, Last contacted
);
const COLS_OWNER = 'min-[1700px]:grid-cols-[16px_minmax(0,1.4fr)_minmax(0,1.4fr)_minmax(0,1fr)_104px_100px_60px_100px_104px_104px_96px_36px]'; // 1700+: + Owner
const dash = <span aria-label="None" className="text-site-ink/45">—</span>;
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

export function LeadsHeader({ leads, showOwner, sort, onSort }: { leads: Lead[]; showOwner: boolean; sort: Sort | null; onSort: (key: SortKey) => void }) {
  const eff = sort ?? DEFAULT_SORT;
  const head = (key: SortKey, label: string, cls?: string) => {
    const on = eff.key === key, Arrow = eff.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <span role="columnheader" aria-sort={on ? (eff.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={cls}>
        <button type="button" onClick={() => onSort(key)} className={cn('group -mx-1 inline-flex items-center gap-1 rounded px-1 outline-none hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30', on && 'text-site-ink')}>
          {label}
          <Arrow className={cn('h-3.5 w-3.5', on ? 'opacity-100' : 'opacity-0 group-hover:opacity-50 group-focus-visible:opacity-50')} aria-hidden="true" />
        </button>
      </span>
    );
  };
  return (
    <div role="row" className={cn('hidden items-center gap-x-3 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60 lg:grid', COLS, showOwner && COLS_OWNER)}>
      <span role="columnheader"><SelectAllCheckbox leads={leads.map((l) => ({ id: l.id, meta: { name: leadName(l), dnd: !!l.dndEnabled } }))} /></span>
      {head('name', 'Lead')}
      <span role="columnheader" className="hidden xl:block">Contact</span>
      <span role="columnheader">Campaign</span>
      <span role="columnheader" className="hidden xl:block">Source</span>
      {head('status', 'Status')}
      {head('attempts', 'Attempts', 'hidden min-[1440px]:block [&>button]:ml-auto [&>button]:flex')}
      <span role="columnheader" className="hidden min-[1440px]:block">Last contacted</span>
      <span role="columnheader">Flags</span>
      {head('created', 'Created')}
      {showOwner && <span role="columnheader" className="hidden min-[1700px]:block">Owner</span>}
      <span role="columnheader" className="sr-only">Actions</span>
    </div>
  );
}

export function LeadRow({ lead: l, studioId, showOwner, onOpen }: { lead: Lead; studioId: string; showOwner: boolean; onOpen: (href: string) => void }) {
  const router = useRouter();
  const { selected, remove } = useLeadSelection();
  const name = leadName(l);
  const href = `/admin/studios/${studioId}/leads/${l.id}`;
  const flags = bizFlags(l);
  const { shown, more } = splitTags(l.tags);
  const campaign = l.campaignName?.trim() || '';
  const email = l.email?.trim() || '', phone = l.phone?.trim() || '';
  const created = fmtDate(l.createdAt);
  const owner = l.assignedTo?.trim() || '';
  const meta = { name, dnd: !!l.dndEnabled };

  const nameLink = (cls: string) => (
    <Link href={href} onClick={stop} className={cn('block rounded font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30', cls)}>
      <Tooltip label={name}><span className="block truncate">{name}</span></Tooltip>
    </Link>
  );
  const tagChips = shown.length > 0 && (
    <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
      {shown.map((t) => <span key={t} className="inline-block h-5 max-w-[92px] truncate rounded-full border border-[var(--border-default)] px-2 text-[12px] leading-[18px] text-site-ink/70">{t}</span>)}
      {more.length > 0 && <Tooltip label={more.join(', ')}><span className="shrink-0 text-[12px] text-site-ink/60">+{more.length}</span></Tooltip>}
    </div>
  );
  const rowMenu = (
    <div className="flex justify-end" onClick={stop}>
      <Menu
        label={`Actions for ${name}`}
        items={[
          { key: 'open', label: 'Open', icon: <ArrowUpRight />, href },
          { key: 'delete', label: 'Delete lead', icon: <Trash2 />, tone: 'danger', onSelect: () => { void deleteLeadWithConfirm(studioId, l.id, name).then((gone) => { if (gone) { remove([l.id]); router.refresh(); } }); } },
        ]}
      />
    </div>
  );
  const checkbox = <div onClick={stop}><LeadRowCheckbox leadId={l.id} label={`Select ${name}`} meta={meta} alwaysVisible /></div>;

  return (
    // The whole row opens the lead (mouse); the name link does the same for keyboards and "open in a new tab". The checkbox and
    // the menu stop the click, so using them never opens the lead.
    <div role="row" onClick={() => onOpen(href)} className={cn('cursor-pointer border-b border-[var(--border-default)] text-[15px] transition-colors last:border-b-0 hover:bg-site-ink/[.03]', selected.has(l.id) && 'bg-site-ink/[.04]')}>
      {/* Below 1024px: a stacked item */}
      <div role="cell" className="flex items-start gap-3 px-4 py-3 lg:hidden">
        <div className="pt-1">{checkbox}</div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-3">{nameLink('min-w-0 flex-1 text-[16px] leading-6')}<StatusPill status={l.status} large /></div>
          <p className="truncate text-[14px] text-site-ink/60">{campaign || '—'} · <span suppressHydrationWarning>{created}</span></p>
          {tagChips}
          {flags.length > 0 && <div className="flex flex-wrap items-center gap-2.5"><Flags flags={flags} large /></div>}
        </div>
        {rowMenu}
      </div>

      {/* 1024px and up: the table row */}
      <div className={cn('hidden min-h-[60px] items-center gap-x-3 px-4 py-2 lg:grid', COLS, showOwner && COLS_OWNER)}>
        <div role="cell">{checkbox}</div>
        <div role="cell" className="flex min-w-0 items-center gap-3">
          <InitialsTile name={name} className="h-7 w-7 rounded-[8px] text-[12px]" />
          <div className="min-w-0">{nameLink('text-[16px] leading-6')}{tagChips}</div>
        </div>
        <div role="cell" className="hidden min-w-0 xl:block">
          {!email && !phone ? dash : (
            <Tooltip label={[email, phone].filter(Boolean).join(' · ')}>
              <span className="block min-w-0">
                <span className={cn('block truncate leading-5', email ? 'text-site-ink2' : 'text-site-ink/45')}>{email || '—'}</span>
                {phone && <span className="block truncate text-[14px] leading-5 text-site-ink/60">{phone}</span>}
              </span>
            </Tooltip>
          )}
        </div>
        <div role="cell" className="min-w-0">{campaign ? <Tooltip label={campaign}><span className="line-clamp-2 break-words leading-5 text-site-ink2">{campaign}</span></Tooltip> : dash}</div>
        <div role="cell" className="hidden min-w-0 xl:block"><Source raw={l.source ?? ''} /></div>
        <div role="cell"><StatusPill status={l.status} large /></div>
        <div role="cell" className="hidden text-right tabular-nums text-site-ink2 min-[1440px]:block">{l.contactAttempts ?? 0}</div>
        <div role="cell" className="hidden whitespace-nowrap text-[14px] text-site-ink/70 min-[1440px]:block">
          {l.lastContactedAt
            ? (l.contactMade ? <Tooltip label="Contact made"><span suppressHydrationWarning>{fmtDate(l.lastContactedAt)}</span></Tooltip> : <span suppressHydrationWarning>{fmtDate(l.lastContactedAt)}</span>)
            : 'Never'}
        </div>
        <div role="cell" className="flex flex-wrap items-center gap-x-2 gap-y-1">{flags.length ? <Flags flags={flags} large /> : dash}</div>
        <div role="cell" className="whitespace-nowrap text-[14px] text-site-ink/70" suppressHydrationWarning>{created}</div>
        {showOwner && <div role="cell" className="hidden min-w-0 min-[1700px]:block">{owner ? <Clip text={owner} className="text-site-ink2" /> : dash}</div>}
        <div role="cell">{rowMenu}</div>
      </div>
    </div>
  );
}

export function SkeletonRow() {
  return (
    <div className="flex h-[60px] animate-pulse items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-b-0">
      <div className="h-4 w-4 rounded bg-site-ink/[.07]" />
      <div className="h-7 w-7 rounded-lg bg-site-ink/[.07]" />
      <div className="h-4 w-40 rounded bg-site-ink/[.07]" />
      <div className="hidden h-4 w-44 rounded bg-site-ink/[.05] xl:block" />
      <div className="ml-auto h-6 w-20 rounded-full bg-site-ink/[.06]" />
    </div>
  );
}
