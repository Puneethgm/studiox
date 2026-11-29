'use client';

// A business's Attendance (spec 26): how many visits each customer has made in their current plan period, read from Glofox.
// Two stat blocks (customers tracked, regular customers + the threshold) and one table card: a "show" select, search, Export CSV,
// sortable columns, 50 per page. The API takes only limit/offset, so up to 500 customers are loaded once and searched, filtered and
// sorted here; above that the page falls back to server paging (page.tsx) with search and filters off and sorting on the page only.
// State in the URL: ?q= &show=regular|not &sort= &page=. The page re-reads every 60 s (router.refresh keeps what is on screen).

import { ArrowDown, ArrowUp, ClipboardCheck, Download, RefreshCw, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { Clip } from '@/app/admin/leads/parts';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { TextField } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/datetime';
import type { GlofoxAttendanceRow } from '@/lib/types';
import {
  EXPORT_MAX, MAX_CLIENT, PAGE_SIZE, SHOW_OPTIONS, applyView, collect, customerName, isFiltering, isRegular, lastPage, membersToCsv, nextSort, parsePage,
  parseView, periodText, sortRows, syncedAgo, visitsText, type AttendanceResp, type Show, type Sort, type SortKey,
} from './data';
import { ThresholdSetting } from './ThresholdSetting';

export type AttendanceState =
  | { kind: 'not-connected' }
  | { kind: 'error'; message: string }
  | {
      kind: 'ready';
      members: GlofoxAttendanceRow[];
      total: number;
      threshold: number;
      regularCount: number;
      lastSyncedAt: string | null;
      /** 'all': every customer is here (≤ 500). 'paged': only this page's 50. */
      mode: 'all' | 'paged';
      /** Glofox id → lead id, for the customers that have a lead. */
      leads: Record<string, string>;
      /** True when the Glofox connection was read (super admin); a business user can't read it. */
      connectionKnown: boolean;
    };

interface Props { studioId: string; isAdmin: boolean; state: AttendanceState }

const SUBTITLE = 'Visits for each customer in their current plan period, synced from Glofox every 15 minutes.';
// 52px rows, 15px text (names 16px). xl (1280px+): all five columns. lg (1024–1279px): no Email. Below 1024px each customer is a small stacked item.
const COLS = 'lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_188px_150px] xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,1fr)_204px_160px]';
const dash = <span aria-label="None" className="text-site-ink/45">—</span>;
const pill = 'border border-[var(--border-default)] bg-white hover:bg-site-paper [&>svg]:h-[18px] [&>svg]:w-[18px]';

/** Put a filter in the address without asking the server for the page again. State must be null: Next only syncs useSearchParams for those calls. */
function setParams(patch: Record<string, string | null>, keepPage = false) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(patch)) { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); }
  if (!keepPage) url.searchParams.delete('page');
  window.history.replaceState(null, '', url);
}

export function AttendanceView({ studioId, isAdmin, state }: Props) {
  const router = useRouter();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const manual = useRef(false);
  const busy = useRef(false);
  busy.current = pending;
  const editing = useRef(false);
  const ready = state.kind === 'ready' ? state : null;

  // Refresh: reload the data (no "sync now" endpoint is known). The 60 s refresh below does the same, quietly.
  function refresh() {
    manual.current = !!ready;
    start(() => router.refresh());
  }
  useEffect(() => {
    if (!pending && manual.current) { manual.current = false; toast('Refreshed'); }
  }, [pending]);
  // Every 60 s the page is read again and merged in: search, sort, page, scroll and an open popover stay as they are. It waits while the
  // threshold popover or a dialog is open, the tab is hidden, or a refresh is already running.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden || busy.current || editing.current) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      router.refresh();
    }, 60_000);
    return () => clearInterval(id);
  }, [router]);

  const view = useMemo(() => parseView(Object.fromEntries(sp)), [sp]);
  const [text, setText] = useState(view.q);
  const [exporting, setExporting] = useState(false);
  const filtering = isFiltering(view);
  const paged = ready?.mode === 'paged';

  // Debounced search → URL.
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== view.q) setParams({ q: text.trim() || null }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text should re-arm the timer
  }, [text]);

  const threshold = ready?.threshold ?? 0;
  const members = ready?.members;
  const leads = ready?.leads;
  const rows = useMemo(() => (members ? (paged ? sortRows(members, view.sort) : applyView(members, view, threshold)) : []), [members, paged, view, threshold]);
  const total = paged ? ready?.total ?? 0 : rows.length;
  const page = Math.min(parsePage(sp.get('page') ?? undefined) ?? 1, lastPage(total));
  const shown = paged ? rows : rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function clearFilters() { setText(''); setParams({ q: null, show: null }); }

  async function exportCsv() {
    if (!ready) return;
    setExporting(true);
    try {
      let out = rows;
      let note = '';
      if (paged) {
        // Only this page is in the browser: fetch the rest a page at a time.
        const get = (limit: number, offset: number) => api<AttendanceResp>(`/api/v1/studios/${studioId}/glofox/attendance?limit=${limit}&offset=${offset}`);
        const first = await get(MAX_CLIENT, 0);
        out = sortRows(await collect(get, first.members ?? [], first.total ?? 0, EXPORT_MAX), view.sort);
        if ((first.total ?? 0) > EXPORT_MAX) note = ` (the first ${EXPORT_MAX.toLocaleString('en-US')} of ${(first.total ?? 0).toLocaleString('en-US')})`;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿', membersToCsv(out, ready.threshold)], { type: 'text/csv;charset=utf-8' }));
      a.download = `attendance-${studioId}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast(`Exported ${out.length.toLocaleString('en-US')} ${out.length === 1 ? 'customer' : 'customers'}${note}`);
    } catch {
      toast('Couldn’t export the customers. Try again.', 'error');
    } finally { setExporting(false); }
  }

  return (
    <div className="space-y-4 pb-4">
      {ready && (
        <HeaderActions>
          <span className="hidden whitespace-nowrap text-[12px] text-site-ink/60 sm:inline"><Synced iso={ready.lastSyncedAt} /></span>
          <IconButton size="md" label="Refresh" onClick={refresh} disabled={pending} className={pill}><RefreshCw className={pending ? 'animate-spin' : undefined} /></IconButton>
        </HeaderActions>
      )}

      <div className="space-y-1 px-2 pt-5">
        <p className="text-[14px] leading-5 text-site-ink/70">{SUBTITLE}</p>
        {ready && <p className="text-[12px] leading-4 text-site-ink/60 sm:hidden"><Synced iso={ready.lastSyncedAt} /></p>}
      </div>

      {state.kind === 'not-connected' ? (
        <Card>
          <EmptyState
            icon={<SiteIcon icon={ClipboardCheck} className="h-9 w-9 dark:text-zinc-100" />}
            title="Glofox isn’t connected"
            description="Attendance comes from Glofox. Connect Glofox for this business to see it here."
            action={isAdmin
              ? <Link href="/admin/crm-integrations" className={buttonClass('primary', 'md')}>Go to CRM integrations</Link>
              : <p className="text-[14px] text-site-ink/70">Ask your platform admin to connect Glofox.</p>}
          />
        </Card>
      ) : state.kind === 'error' ? (
        <Card noPadding><ErrorState compact title="Couldn’t load attendance" error={new Error(state.message)} onRetry={refresh} /></Card>
      ) : state.total === 0 ? (
        <Card>
          {state.lastSyncedAt === null ? (
            <EmptyState
              icon={<SiteIcon icon={ClipboardCheck} className="h-9 w-9 dark:text-zinc-100" />}
              title="No attendance yet."
              description="The first sync usually takes about 15 minutes."
              action={state.connectionKnown ? undefined : <p className="max-w-sm text-[14px] text-site-ink/70">Still empty after an hour? Ask your platform admin to check the Glofox connection.</p>}
            />
          ) : (
            <EmptyState icon={<SiteIcon icon={ClipboardCheck} className="h-9 w-9 dark:text-zinc-100" />} title="No customers yet." description="The last sync from Glofox found no customers." />
          )}
        </Card>
      ) : (
        <>
          <Card>
            <dl className="grid grid-cols-1 divide-y divide-site-ink/[0.09] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div className="min-w-0 pb-4 sm:pb-0 sm:pr-5">
                <dt className="text-[14px] text-site-ink/60">Customers tracked</dt>
                <dd className="mt-1.5 font-sans text-[24px] font-semibold leading-none tracking-[-0.02em] text-site-ink2 tabular-nums">{state.total.toLocaleString('en-US')}</dd>
              </div>
              <div className="min-w-0 pt-4 sm:pl-5 sm:pt-0">
                <dt className="text-[14px] text-site-ink/60">Regular customers</dt>
                <dd className="mt-1.5 font-sans text-[24px] font-semibold leading-none tracking-[-0.02em] text-site-ink2 tabular-nums">{state.regularCount.toLocaleString('en-US')}</dd>
                <dd><ThresholdSetting studioId={studioId} threshold={state.threshold} onOpenChange={(o) => { editing.current = o; }} /></dd>
              </div>
            </dl>
            <p className="mt-4 text-[13px] leading-[18px] text-site-ink/60">Use this to spot customers who come often, for example to offer a loyalty reward.</p>
          </Card>

          <Card noPadding>
            <div className="flex flex-wrap items-center gap-2.5 p-4">
              {!paged && (
                <Select aria-label="Show" fieldSize="lg" className="w-auto min-w-[172px] text-[15px] font-medium max-sm:w-full" value={view.show} onChange={(e) => setParams({ show: e.target.value === 'all' ? null : (e.target.value as Show) })}>
                  {SHOW_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              )}
              <div className="flex w-full flex-wrap items-center gap-2.5 sm:ml-auto sm:w-auto">
                {!paged && (
                  <TextField
                    type="search" aria-label="Search customers" placeholder="Search name, phone or email" fieldSize="lg"
                    shellClassName="w-full text-[15px] sm:w-[280px]" prefix={<Search className="ml-3.5 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />}
                    value={text} onChange={(e) => setText(e.target.value)}
                  />
                )}
                <Button variant="secondary" size="lg" className="max-sm:w-full" loading={exporting} disabled={rows.length === 0} leftIcon={<Download className="h-4 w-4" />} onClick={() => void exportCsv()}>Export CSV</Button>
              </div>
            </div>
            {paged && <p className="px-4 pb-3 text-[13px] text-site-ink/60">Search and filters work for up to {MAX_CLIENT} customers. Sorting only reorders this page.</p>}

            <div role="table" aria-label="Customers" aria-rowcount={total + 1} className="border-t border-[var(--border-default)]">
              <div role="row" className={cn('hidden items-center gap-x-4 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60 lg:grid', COLS)}>
                <SortHead k="customer" label="Customer" sort={view.sort} onSort={(k) => setParams({ sort: nextSort(view.sort, k) }, paged)} />
                <span role="columnheader" className="hidden xl:block">Email</span>
                <span role="columnheader">Plan</span>
                <SortHead k="period" label="Plan period" sort={view.sort} onSort={(k) => setParams({ sort: nextSort(view.sort, k) }, paged)} />
                <SortHead k="visits" label="Visits" sort={view.sort} onSort={(k) => setParams({ sort: nextSort(view.sort, k) }, paged)} />
              </div>
              <div role="rowgroup">
                {shown.length === 0 ? (
                  <EmptyState title="No customers match these filters." description="Try a different search, or clear the filters." action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                ) : shown.map((r) => <Row key={r.glofoxUserId} r={r} studioId={studioId} leadId={leads?.[r.glofoxUserId]} regular={isRegular(r, threshold)} />)}
              </div>
            </div>
            {filtering && !paged && shown.length > 0 && <p className="sr-only" role="status">{total} {total === 1 ? 'customer matches' : 'customers match'}</p>}
            {shown.length > 0 && <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={total} pageSize={PAGE_SIZE} page={page} /></div>}
          </Card>
        </>
      )}
    </div>
  );
}

/** "Last synced 42 min ago" (the exact time on hover) or "Not synced yet". It ticks on its own so the table is not redrawn. */
function Synced({ iso }: { iso: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (!iso) return <>Not synced yet</>;
  return <>Last synced <Tooltip label={formatDateTime(iso)}><span suppressHydrationWarning>{syncedAgo(iso, now)}</span></Tooltip></>;
}

function SortHead({ k, label, sort, onSort }: { k: SortKey; label: string; sort: Sort; onSort: (k: SortKey) => void }) {
  const on = sort.key === k, Arrow = sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <span role="columnheader" aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(k)} className={cn('group -mx-1 inline-flex items-center gap-1 rounded px-1 outline-none hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30', on && 'text-site-ink')}>
        {label}
        <Arrow className={cn('h-3.5 w-3.5', on ? 'opacity-100' : 'opacity-0 group-hover:opacity-50 group-focus-visible:opacity-50')} aria-hidden="true" />
      </button>
    </span>
  );
}

function Row({ r, studioId, leadId, regular }: { r: GlofoxAttendanceRow; studioId: string; leadId?: string; regular: boolean }) {
  const name = customerName(r);
  const phone = r.phone?.trim() || '', email = r.email?.trim() || '', plan = r.planName?.trim() || '';
  const period = periodText(r);
  // A customer with a lead links to it, and only that row is clickable: the name's link is stretched over the row (Enter works).
  const nameNode = (cls: string) => leadId ? (
    <Link href={`/admin/studios/${studioId}/leads/${leadId}`} className={cn('block rounded font-medium text-site-ink2 outline-none after:absolute after:inset-0 hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30', cls)}>
      <Tooltip label={name}><span className="block truncate">{name}</span></Tooltip>
    </Link>
  ) : <Clip text={name} className={cn('font-medium text-site-ink2', cls)} />;
  const visits = (
    <div className="flex items-center gap-2">
      <span className="font-medium tabular-nums text-site-ink2">{visitsText(r)}</span>
      {regular && <Badge tone="mint" size="md" className="text-[13px]">Regular</Badge>}
    </div>
  );
  return (
    <div role="row" className={cn('relative border-b border-[var(--border-default)] text-[15px] last:border-b-0', leadId && 'transition-colors hover:bg-site-ink/[.03]')}>
      {/* Below 1024px: a stacked item */}
      <div role="cell" className="flex flex-col gap-1 px-4 py-3 lg:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">{nameNode('text-[16px] leading-6')}</div>
          <div className="shrink-0">{visits}</div>
        </div>
        <p className="truncate text-[14px] text-site-ink/60"><span>{plan || '—'}</span> · <span suppressHydrationWarning>{period}</span></p>
      </div>

      {/* 1024px and up: the table row */}
      <div className={cn('hidden min-h-[52px] items-center gap-x-4 px-4 py-1.5 lg:grid', COLS)}>
        <div role="cell" className="flex min-w-0 items-center gap-3">
          <InitialsTile name={r.name?.trim() ?? ''} className="h-7 w-7 rounded-[8px] text-[12px]" />
          <div className="min-w-0">
            {nameNode('text-[16px] leading-5')}
            {phone && <Clip text={phone} className="text-[14px] leading-[18px] text-site-ink/60" />}
          </div>
        </div>
        <div role="cell" className="hidden min-w-0 xl:block">{email ? <Clip text={email} className="text-site-ink2" /> : dash}</div>
        <div role="cell" className="min-w-0">{plan ? <Clip text={plan} className="text-site-ink2" /> : dash}</div>
        <div role="cell" className="leading-5 text-site-ink/70" suppressHydrationWarning>{period}</div>
        <div role="cell">{visits}</div>
      </div>
    </div>
  );
}
