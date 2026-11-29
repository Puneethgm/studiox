'use client';

// Every campaign on the platform. On top: four summary tiles and "Leads by business" (CampaignsOverview.tsx). Below, one
// table card: status tabs, business, sort and search; as a list (25 per page) or grouped by business.
// While there are ≤ 500 campaigns the page holds them all and filters in the browser (state lives in the URL:
// ?status=&business=&q=&sort=&health=&created=&view=&page=); above that it is plain server paging with the filters and
// the overview off (see page.tsx).

import { ChevronRight, Megaphone, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Combobox } from '@/components/ui/Combobox';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Pagination } from '@/components/ui/Pagination';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/datetime';
import type { Campaign } from '@/lib/types';
import { BusinessBar, SummaryTiles, ViewSwitch, plural } from './CampaignsOverview';
import {
  PAGE_SIZE, applyFilters, barPct, businessOptions, groupByBusiness, healthNote, lastPage, overviewRows, overviewTotals,
  parseOverviewFilters, parsePage, parseView, rankBusinesses, statusCounts, summarize, type Clock, type View,
} from './data';
import {
  ActionButtons, HEADER_CLASS, LeadsCell, NameCell, ROW_CLASS, SearchField, SortSelect, StatusPill, StatusTabs, setParams, useCopyLink, useSearchText,
} from './parts';

const ALL = { id: '', label: 'All businesses', tile: false };

// Same columns in the header and every row. 1280px+: all seven. 1024–1279px: no Offers / Created.
// Below 1024px each row is a small stacked item (name + status, then business, leads, actions).
// `grouped` is the By business view, where the business is the heading and its column goes.
const COLS = {
  full: 'lg:max-xl:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_104px_140px_84px] xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1.7fr)_112px_156px_72px_128px_88px]',
  grouped: 'lg:max-xl:grid-cols-[minmax(0,2fr)_104px_140px_84px] xl:grid-cols-[minmax(0,2.4fr)_128px_156px_72px_128px_88px]',
};

function TableHeader({ grouped }: { grouped?: boolean }) {
  return (
    <div role="row" className={cn(HEADER_CLASS, COLS[grouped ? 'grouped' : 'full'])}>
      <span role="columnheader">Campaign</span>
      {!grouped && <span role="columnheader">Business</span>}
      <span role="columnheader">Status</span>
      <span role="columnheader">Leads</span>
      <span role="columnheader" className="hidden text-right xl:block">Offers</span>
      <span role="columnheader" className="hidden xl:block">Created</span>
      <span role="columnheader" className="sr-only">Actions</span>
    </div>
  );
}

interface Props { campaigns: Campaign[]; total: number; mode: 'all' | 'paged'; loadError: string | null; clock: Clock; logos: Record<string, string> }

export function CampaignsView({ campaigns, total, mode, loadError, clock, logos }: Props) {
  const router = useRouter();
  const sp = useSearchParams();
  const paged = mode === 'paged';
  const f = useMemo(() => parseOverviewFilters(Object.fromEntries(sp)), [sp]);
  const view: View = paged ? 'list' : parseView(sp.get('view') ?? undefined);
  const [text, setText] = useSearchText(f.q); // debounced → ?q=
  const { copyLink, copyDialog } = useCopyLink();

  // The tiles' filters first, so the status tabs count what the table can show.
  const base = useMemo(() => (paged ? campaigns : overviewRows(campaigns, f, clock)), [paged, campaigns, f, clock]);
  const filtered = useMemo(() => (paged ? campaigns : applyFilters(base, f)), [paged, campaigns, base, f]);
  const counts = useMemo(() => statusCounts(base, f), [base, f]);
  const sum = useMemo(() => summarize(campaigns), [campaigns]);
  const totals = useMemo(() => overviewTotals(campaigns, clock), [campaigns, clock]);
  const ranked = useMemo(() => rankBusinesses(campaigns), [campaigns]);
  const businesses = useMemo(() => [ALL, ...businessOptions(campaigns)], [campaigns]);
  const maxLeads = Math.max(0, ...filtered.map((c) => c.leadCount ?? 0));
  const groups = useMemo(() => groupByBusiness(filtered, ranked), [filtered, ranked]);

  const overview = !paged && !loadError && total > 0;
  const bar = overview && totals.leads > 0;
  const shownTotal = paged ? total : filtered.length;
  const page = Math.min(parsePage(sp.get('page') ?? undefined) ?? 1, lastPage(shownTotal));
  const rows = paged ? filtered : filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const filtering = f.status !== 'all' || f.business !== '' || f.q !== '' || (!paged && (f.health !== '' || f.created !== ''));
  const setView = (v: View) => setParams({ view: v === 'list' ? null : v });

  function clearFilters() { setText(''); setParams({ status: null, business: null, q: null, health: null, created: null }); }

  const chips = paged ? [] : [
    ...(f.health ? [{ key: 'health', label: 'No leads yet' }] : []),
    ...(f.created ? [{ key: 'created', label: 'New this month' }] : []),
  ];

  const summary = paged
    ? plural(total, 'campaign')
    : `${plural(sum.total, 'campaign')} across ${plural(sum.businesses, 'business', 'businesses')}`;
  const noMatch = (
    <EmptyState
      title="No campaigns match."
      description="Try a different search, or clear the filters."
      action={filtering ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : undefined}
    />
  );
  const row = (c: Campaign, grouped?: boolean) => <Row key={c.id} c={c} grouped={grouped} now={clock.now} maxLeads={maxLeads} onCopy={copyLink} onOpen={(url) => router.push(url)} />;

  return (
    <div className="space-y-4 pb-4">
      {!loadError && <p className="px-2 pt-6 text-[15px] leading-6 text-site-ink/70">{summary}</p>}

      {overview && <SummaryTiles totals={totals} filters={f} />}
      {bar && <BusinessBar ranked={ranked} selected={f.business} logos={logos} view={view} onView={setView} />}

      <Card noPadding>
        {loadError ? (
          <ErrorState compact title="Couldn’t load the campaigns" error={new Error(loadError)} onRetry={() => router.refresh()} />
        ) : total === 0 ? (
          <EmptyState
            icon={<SiteIcon icon={Megaphone} className="h-9 w-9 dark:text-zinc-100" />}
            title="No campaigns yet."
            description="Businesses create campaigns from their own workspace."
          />
        ) : (
          <>
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-2.5 p-4">
              <StatusTabs value={f.status} counts={counts} disabled={paged} />
              <div className="flex flex-1 flex-wrap items-center gap-2.5 sm:justify-end">
                {/* The switch lives on the bar's card; with no leads there is no bar, so it moves here. */}
                {overview && !bar && <ViewSwitch view={view} onView={setView} />}
                <Combobox
                  size="toolbar" className="h-11 text-[15px] max-sm:w-full" label="Business" items={businesses} value={f.business} disabled={paged}
                  searchPlaceholder="Search businesses" onChange={(id) => setParams({ business: id || null })}
                />
                <SortSelect value={f.sort} disabled={paged} />
                <SearchField text={text} onChange={setText} disabled={paged} />
              </div>
            </div>
            {paged && <p className="px-4 pb-3 text-[14px] text-site-ink/60">Filters, search and sort need the campaigns API to support them, which matters from 500 campaigns. The totals and “Leads by business” need a stats endpoint.</p>}
            {chips.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
                {chips.map((c) => (
                  <span key={c.key} className="inline-flex h-8 items-center gap-1 rounded-full bg-site-ink/[.06] pl-3.5 pr-1.5 text-[13px] text-site-ink2">
                    {c.label}
                    <button type="button" aria-label={`Remove filter: ${c.label}`} onClick={() => setParams({ [c.key]: null })} className="grid h-5 w-5 place-items-center rounded-full text-site-ink/60 hover:bg-site-ink/10 hover:text-site-ink"><X className="h-3 w-3" /></button>
                  </span>
                ))}
                <button type="button" onClick={clearFilters} className="text-[13px] text-site-ink/70 underline underline-offset-4 hover:text-site-ink">Clear filters</button>
              </div>
            )}

            {view === 'business' ? (
              <div className="border-t border-[var(--border-default)]">
                {groups.length === 0 ? noMatch : <ByBusiness groups={groups} logos={logos} row={(c) => row(c, true)} />}
              </div>
            ) : (
              <>
                <div role="table" aria-label="Campaigns" aria-rowcount={shownTotal + 1} className="border-t border-[var(--border-default)]">
                  <TableHeader />
                  <div role="rowgroup">{rows.length === 0 ? noMatch : rows.map((c) => row(c))}</div>
                </div>
                {rows.length > 0 && <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={shownTotal} pageSize={PAGE_SIZE} page={page} /></div>}
              </>
            )}
          </>
        )}
      </Card>

      {copyDialog}
    </div>
  );
}

/** One line of text that truncates, with the full text in a tooltip. */
function Clip({ text, className }: { text: string; className?: string }) {
  return <Tooltip label={text}><span className={cn('block truncate', className)}>{text}</span></Tooltip>;
}

/** One row per business; opening one shows its campaigns underneath. Several can be open, but only one on a phone. */
function ByBusiness({ groups, logos, row }: { groups: ReturnType<typeof groupByBusiness>; logos: Record<string, string>; row: (c: Campaign) => React.ReactNode }) {
  const [open, setOpen] = useState<string[]>([]);
  const max = Math.max(0, ...groups.map((g) => g.leads));
  const toggle = (id: string) => setOpen((now) => {
    if (now.includes(id)) return now.filter((x) => x !== id);
    return window.matchMedia('(max-width: 639px)').matches ? [id] : [...now, id];
  });
  return (
    <ul aria-label="Campaigns by business">
      {groups.map((g) => {
        const on = open.includes(g.id);
        return (
          <li key={g.id} className="border-b border-[var(--border-default)] last:border-b-0">
            <button type="button" onClick={() => toggle(g.id)} aria-expanded={on} aria-controls={`business-${g.id}`} data-business={g.id} className="flex min-h-[60px] w-full items-center gap-2.5 px-4 py-2.5 text-left sm:gap-3 outline-none transition-colors hover:bg-site-ink/[.03] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink/30">
              <ChevronRight className={cn('h-4 w-4 shrink-0 text-site-ink/60 transition-transform motion-reduce:transition-none', on && 'rotate-90')} aria-hidden="true" />
              {logos[g.id]
                // eslint-disable-next-line @next/next/no-img-element -- the business's own logo, from its settings
                ? <img src={logos[g.id]} alt="" className="h-7 w-7 shrink-0 rounded-[8px] object-cover" />
                : <InitialsTile name={g.name} className="h-7 w-7 rounded-[8px] text-[12px]" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-medium leading-6 text-site-ink2">{g.name}</span>
                <span className="block truncate text-[13px] leading-5 text-site-ink/60">{plural(g.campaigns.length, 'campaign')} · {g.active} active</span>
              </span>
              <span className="w-7 shrink-0 text-right text-[16px] font-semibold tabular-nums text-site-ink2 sm:w-10">{g.leads}</span>
              <span aria-hidden="true" className="block h-2 w-12 shrink-0 overflow-hidden rounded-full bg-site-ink/[.07] sm:w-40 lg:w-60">
                <span className="block h-full rounded-full bg-site-fill-mint" style={{ width: `${barPct(g.leads, max)}%` }} />
              </span>
              <span className="sr-only">{plural(g.leads, 'lead')}</span>
            </button>
            {on && (
              <div id={`business-${g.id}`} role="table" aria-label={`Campaigns of ${g.name}`} className="border-t border-[var(--border-default)] bg-site-paper/60 lg:pl-7">
                <TableHeader grouped />
                <div role="rowgroup">{g.campaigns.map(row)}</div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Row({ c, grouped, now, maxLeads, onCopy, onOpen }: { c: Campaign; grouped?: boolean; now: number; maxLeads: number; onCopy: (url: string) => void; onOpen: (url: string) => void }) {
  const href = `/admin/studios/${c.studioId}/campaigns/${c.id}`;
  const leads = c.leadCount ?? 0;
  const offers = c.fitnessPlans?.length ?? 0;
  const business = c.studioName?.trim() || 'Unknown business';
  const created = formatDate(c.createdAt);
  const note = healthNote(c, now);
  return (
    // Cell order in the DOM = column order (Campaign, Business, Status, Leads…); below 1024px `order-*` re-stacks them.
    // The whole row opens the campaign (mouse); the link in the first cell does the same for keyboards and "open in new tab".
    <div role="row" onClick={() => onOpen(href)} className={cn(ROW_CLASS, 'grid-cols-[minmax(0,1fr)_auto_auto]', COLS[grouped ? 'grouped' : 'full'])}>
      <div role="cell" className="order-1 min-w-0 lg:order-none">
        <NameCell c={c} href={href} />
      </div>

      {!grouped && (
        <div role="cell" className="order-3 flex min-w-0 items-center gap-2 lg:order-none">
          <InitialsTile name={business} className="h-7 w-7 rounded-[8px] text-[12px]" />
          <Clip text={business} className="text-site-ink2" />
        </div>
      )}

      <div role="cell" className="order-2 col-span-2 flex flex-col items-end gap-1 justify-self-end lg:order-none lg:col-span-1 lg:items-start lg:justify-self-start">
        <StatusPill active={c.active} />
        {note === 'no-leads' && <span className="inline-flex h-5 items-center whitespace-nowrap rounded-full bg-site-butter px-2 text-[12px] font-medium text-site-ink2">No leads yet</span>}
        {note === 'still-has' && <span className="whitespace-nowrap text-[12px] leading-4 text-site-ink/60">Still has {plural(leads, 'lead')}</span>}
      </div>

      <div role="cell" className={cn('order-4 flex items-center gap-2.5 lg:order-none', grouped && 'col-span-2 lg:col-span-1')}>
        <LeadsCell tint leads={leads} maxLeads={maxLeads} />
      </div>

      <div role="cell" className="hidden text-right text-[16px] tabular-nums text-site-ink2 xl:block">{offers > 0 ? offers : <span aria-label="None" className="text-site-ink/45">—</span>}</div>
      <div role="cell" className="hidden whitespace-nowrap text-[15px] text-site-ink/70 xl:block">{created}</div>

      <div role="cell" className="order-5 flex justify-end lg:order-none" onClick={(e) => e.stopPropagation()}>
        <ActionButtons c={c} onCopy={onCopy} />
      </div>
    </div>
  );
}
