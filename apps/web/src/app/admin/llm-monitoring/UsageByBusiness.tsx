'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import * as Collapsible from '@radix-ui/react-collapsible';
import { ArrowDown, ArrowUp, ChevronRight, Search } from 'lucide-react';
import { brandInitials } from '@/lib/color';
import { cn } from '@/lib/cn';
import { formatDate, parseDay } from '@/lib/datetime';
import { formatInt, formatMoney, formatMs, formatRate, formatShare } from '@/lib/format';
import { PagerBar } from './PagerBar';
import { isApprox, providerName, rowCost, sortBusinesses, type BusinessRow, type SortKey } from './selectors';
import type { LLMStat } from './types';
import { Panel, PanelTitle } from './ui';

export type View = 'business' | 'logs';
const PAGE_SIZE = 10;

// Chevron · business · calls · success · latency · [tokens, 1280px+] · cost · share of cost. Below 1280px the card is
// narrower, so Tokens drops out and the other columns tighten; under ~740px the table scrolls sideways inside its card.
const B_COLS = 'grid items-center gap-x-3 grid-cols-[36px_minmax(140px,1.6fr)_60px_72px_80px_80px_112px] xl:grid-cols-[36px_minmax(170px,1.6fr)_72px_84px_92px_160px_96px_150px]';
// Date · provider · model · calls · success · latency · [tokens, 1280px+] · cost.
const L_COLS = 'grid items-center gap-x-3 grid-cols-[96px_80px_minmax(130px,1.4fr)_56px_72px_80px_80px] xl:grid-cols-[104px_90px_minmax(150px,1.4fr)_72px_84px_92px_160px_96px]';
const SCROLL = 'min-w-[670px] xl:min-w-0';
const th = 'flex h-9 items-center text-[13px] font-medium text-site-ink/65 xl:text-[14px]';

export function UsageByBusiness({ businesses, logs, view, onView, resetKey, className }: {
  businesses: BusinessRow[]; logs: LLMStat[]; view: View; onView: (v: View) => void; resetKey: string; className?: string;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'cost', dir: 'desc' });
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => setPage(1), [resetKey, view, query]); // a new range, tab or search starts on page 1
  useEffect(() => setQuery(''), [view]);

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => sortBusinesses(businesses.filter((b) => !q || b.name.toLowerCase().includes(q)), sort.key, sort.dir), [businesses, q, sort]);
  const logRows = useMemo(() => logs.filter((r) => !q || `${r.provider} ${r.model}`.toLowerCase().includes(q)), [logs, q]);
  const total = view === 'business' ? rows.length : logRows.length;
  const safePage = Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const slice = (view === 'business' ? rows : logRows).slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const toggle = (id: string, on: boolean) => setOpen((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }));

  return (
    <Panel className={cn('px-5 py-4', className)}>
      <PanelTitle right={
        <div className="flex flex-wrap items-center gap-2">
          <Tabs view={view} onView={onView} />
          <label className="relative block">
            <span className="sr-only">{view === 'business' ? 'Search businesses' : 'Search provider or model'}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-site-ink/50" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={view === 'business' ? 'Search businesses' : 'Search provider or model'}
              className="h-9 w-full rounded-full border border-[var(--border-default)] bg-white pl-9 pr-3 text-[14px] text-site-ink outline-none placeholder:text-site-ink/45 focus:border-site-ink sm:w-[230px]" />
          </label>
        </div>
      }>AI usage by business</PanelTitle>

      <div id={`usage-${view}`} role="tabpanel" aria-label={view === 'business' ? 'By business' : 'Daily logs'} className="mt-2">
        {total === 0 ? (
          <p className="grid min-h-[140px] place-items-center text-center text-[14px] text-site-ink/60">
            {q ? `Nothing matches “${query.trim()}”.` : 'No AI usage in this period.'}
          </p>
        ) : (
          <>
            {/* `relative`: the screen-reader-only labels are absolutely positioned and must not stretch the page */}
            <div className="relative overflow-x-auto">
              {view === 'business' ? (
                <div role="table" aria-label="AI usage by business" className={SCROLL}>
                  <div role="row" className={B_COLS}>
                    <span role="columnheader" className={th}><span className="sr-only">Show models</span></span>
                    <Sortable k="name" sort={sort} onSort={sortBy} className="justify-start">Business</Sortable>
                    <Sortable k="calls" sort={sort} onSort={sortBy}>Calls</Sortable>
                    <Sortable k="success" sort={sort} onSort={sortBy}>Success</Sortable>
                    <Sortable k="latency" sort={sort} onSort={sortBy}>Avg latency</Sortable>
                    <Sortable k="tokens" sort={sort} onSort={sortBy} className="hidden xl:flex">Tokens in / out</Sortable>
                    <Sortable k="cost" sort={sort} onSort={sortBy}>Cost</Sortable>
                    <span role="columnheader" className={th}><span className="sr-only">Share of cost</span></span>
                  </div>
                  {(slice as BusinessRow[]).map((b) => {
                    const id = b.studioId ?? 'platform';
                    return <BusinessItem key={id} b={b} open={open.has(id)} onOpen={(o) => toggle(id, o)} />;
                  })}
                </div>
              ) : (
                <div role="table" aria-label="Daily logs" className={SCROLL}>
                  <div role="row" className={L_COLS}>
                    <span role="columnheader" className={th}>Date</span>
                    <span role="columnheader" className={th}>Provider</span>
                    <span role="columnheader" className={th}>Model</span>
                    <span role="columnheader" className={cn(th, 'justify-end')}>Calls</span>
                    <span role="columnheader" className={cn(th, 'justify-end')}>Success</span>
                    <span role="columnheader" className={cn(th, 'justify-end')}>Avg latency</span>
                    <span role="columnheader" className={cn(th, 'hidden justify-end xl:flex')}>Tokens in / out</span>
                    <span role="columnheader" className={cn(th, 'justify-end')}>Cost</span>
                  </div>
                  {(slice as LLMStat[]).map((r, i) => {
                    const c = rowCost(r);
                    return (
                      <div role="row" key={`${r.date}-${r.provider}-${r.model}-${i}`} className={cn(L_COLS, 'min-h-[44px] border-t border-[var(--border-default)] text-[14px] text-site-ink2 transition-colors hover:bg-site-paper/70')}>
                        <span role="cell" className="text-[13px] text-site-ink/70">{formatDate(parseDay(r.date))}</span>
                        <span role="cell">{providerName(r.provider)}</span>
                        <span role="cell" className="truncate font-mono text-[12px] text-site-ink/60" title={r.model}>{r.model}</span>
                        <span role="cell" className="text-right tabular-nums">{formatInt(r.count)}</span>
                        <span role="cell" className="text-right"><Success success={r.successCount} calls={r.count} /></span>
                        <span role="cell" className="text-right tabular-nums">{formatMs(r.avgLatencyMs)}</span>
                        <span role="cell" className="hidden text-right tabular-nums xl:block">{formatInt(r.tokensIn)} / {formatInt(r.tokensOut)}</span>
                        <span role="cell" className="text-right tabular-nums">{c.unpriced ? '—' : formatMoney(c.usd, { approx: c.estimated })}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <PagerBar page={safePage} pageSize={PAGE_SIZE} total={total} onPage={setPage} noun={view === 'business' ? (total === 1 ? 'business' : 'businesses') : 'rows'} />
          </>
        )}
      </div>
    </Panel>
  );
}

function Tabs({ view, onView }: { view: View; onView: (v: View) => void }) {
  const tabs: [View, string][] = [['business', 'By business'], ['logs', 'Daily logs']];
  return (
    <div role="tablist" aria-label="Usage view" className="flex rounded-full bg-site-paper p-1 ring-1 ring-black/[0.04]"
      onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') onView(view === 'business' ? 'logs' : 'business'); }}>
      {tabs.map(([v, label]) => (
        <button key={v} role="tab" type="button" aria-selected={view === v} aria-controls={`usage-${v}`} tabIndex={view === v ? 0 : -1} onClick={() => onView(v)}
          className={cn('h-7 rounded-full px-3.5 text-[14px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30', view === v ? 'bg-white font-medium text-site-ink2 shadow-card' : 'text-site-ink/65 hover:text-site-ink2')}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Sortable({ k, sort, onSort, children, className }: { k: SortKey; sort: { key: SortKey; dir: 'asc' | 'desc' }; onSort: (k: SortKey) => void; children: React.ReactNode; className?: string }) {
  const on = sort.key === k;
  return (
    <span role="columnheader" aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={cn(th, k !== 'name' && 'justify-end', className)}>
      <button type="button" onClick={() => onSort(k)} className={cn('relative rounded-md outline-none hover:text-site-ink2 focus-visible:ring-2 focus-visible:ring-site-ink/30', on && 'text-site-ink2')}>
        {children}
        {/* Outside the text, so a header's right edge lines up with its numbers whether or not it is the sorted one. */}
        {on && (sort.dir === 'asc' ? <ArrowUp className="absolute left-full top-1/2 ml-1 h-3 w-3 -translate-y-1/2" /> : <ArrowDown className="absolute left-full top-1/2 ml-1 h-3 w-3 -translate-y-1/2" />)}
      </button>
    </span>
  );
}

/** The success rate; a yellow pill when it is under 90%. */
function Success({ success, calls }: { success: number; calls: number }) {
  const low = calls > 0 && success / calls < 0.9;
  return <span className={cn('tabular-nums', low && 'rounded-full bg-site-yellow/70 px-2 py-0.5 font-medium text-site-ink2')}>{formatRate(success, calls)}</span>;
}

function BusinessItem({ b, open, onOpen }: { b: BusinessRow; open: boolean; onOpen: (o: boolean) => void }) {
  const cost = b.cost.usd === 0 && b.cost.unpricedCalls > 0 ? '—' : formatMoney(b.cost.usd, { approx: isApprox(b.cost) });
  return (
    <Collapsible.Root open={open} onOpenChange={onOpen} className="border-t border-[var(--border-default)]">
      <div role="row" className={cn(B_COLS, 'min-h-[48px] text-[14px] font-medium text-site-ink2 transition-colors hover:bg-site-paper/70 xl:text-[15px]')}>
        <span role="cell">
          <Collapsible.Trigger asChild>
            <button type="button" aria-label={`${open ? 'Hide' : 'Show'} models for ${b.name}`} className="grid h-8 w-8 place-items-center rounded-full text-site-ink/60 outline-none transition-colors hover:bg-site-ink/[0.06] hover:text-site-ink2 focus-visible:ring-2 focus-visible:ring-site-ink/30">
              <ChevronRight className={cn('h-4 w-4 transition-transform duration-200', open && 'rotate-90')} />
            </button>
          </Collapsible.Trigger>
        </span>
        <span role="cell" className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-9 shrink-0 place-items-center rounded-[9px] bg-site-sand text-[13px] font-semibold text-site-ink2" aria-hidden="true">{brandInitials(b.name)}</span>
          {b.studioId
            ? <Link href={`/admin/studios/${b.studioId}`} title={b.name} className="truncate font-semibold underline-offset-4 hover:underline xl:text-[16px]">{b.name}</Link>
            : <span title={b.name} className="truncate font-semibold xl:text-[16px]">{b.name}</span>}
        </span>
        <span role="cell" className="text-right tabular-nums">{formatInt(b.calls)}</span>
        <span role="cell" className="text-right"><Success success={b.success} calls={b.calls} /></span>
        <span role="cell" className="text-right tabular-nums">{formatMs(b.avgLatencyMs)}</span>
        <span role="cell" className="hidden text-right tabular-nums xl:block">{formatInt(b.tokensIn)} / {formatInt(b.tokensOut)}</span>
        <span role="cell" className="text-right font-semibold tabular-nums">{cost}</span>
        <span role="cell" className="flex items-center gap-2">
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-site-ink/[0.07]" role="img" aria-label={`${formatShare(b.share)} of cost`}>
            <span className="block h-full rounded-full bg-site-ink" style={{ width: `${Math.max(b.share > 0 ? 3 : 0, b.share * 100)}%` }} />
          </span>
          <span className="w-9 text-right text-[13px] tabular-nums text-site-ink/70">{formatShare(b.share)}</span>
        </span>
      </div>
      <Collapsible.Content>
        <div className="mb-2 rounded-[12px] bg-site-ink/[0.035] py-1">
          {b.breakdown.map((m) => {
            const unpriced = m.cost.unpricedCalls > 0 && m.cost.usd === 0;
            return (
              <div role="row" key={`${m.provider}-${m.model}`} className={cn(B_COLS, 'min-h-[32px] text-[12px] text-site-ink2')}>
                <span role="cell" />
                <span role="cell" className="flex min-w-0 items-center gap-2 pl-[38px]">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-site-ink/25" aria-hidden="true" />
                  <span className="shrink-0 font-medium">{m.provider}</span><span className="text-site-ink/40">·</span>
                  <span className="truncate font-mono text-site-ink/60" title={m.model}>{m.model}</span>
                </span>
                <span role="cell" className="text-right tabular-nums">{formatInt(m.calls)}</span>
                <span role="cell" className="text-right"><Success success={m.success} calls={m.calls} /></span>
                <span role="cell" className="text-right tabular-nums">{formatMs(m.avgLatencyMs)}</span>
                <span role="cell" className="hidden text-right tabular-nums xl:block">{formatInt(m.tokensIn)} / {formatInt(m.tokensOut)}</span>
                <span role="cell" className="text-right tabular-nums">{unpriced ? '—' : formatMoney(m.cost.usd, { approx: isApprox(m.cost) })}</span>
                <span role="cell" />
              </div>
            );
          })}
        </div>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
