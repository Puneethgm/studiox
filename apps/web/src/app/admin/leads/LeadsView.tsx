'use client';

// Every lead on the platform. On top, an overview that is also a filter (LeadsOverview.tsx): the status river, "Needs
// attention" and "Where leads come from". Below, one table card: business / campaign / source / period filters,
// "Needs a person" and search, 25 per page. All state lives in the URL, and each filter change reloads the data from the
// API (page.tsx). A row opens a quick look (LeadSheet.tsx, ?lead=); the name still links to the lead in its business.

import { Download, Inbox, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Combobox } from '@/components/ui/Combobox';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { TextField } from '@/components/ui/Field';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { Tooltip } from '@/components/ui/Tooltip';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { isMockMode } from '@/lib/mock/mockFetch';
import { LEAD_STATUS_LABELS, type Lead } from '@/lib/types';
import { LeadSheet } from './LeadSheet';
import { LeadsOverview, type OverviewData } from './LeadsOverview';
import { PeriodPicker } from './PeriodPicker';
import {
  EXPORT_MAX, PAGE_SIZE, flagsOf, fmtDate, globalQuery, humanizeSource, isGlobalFiltering, leadBusiness, leadName, leadsToCsv, parseGlobalFilters,
} from './data';
import { Clip, Flags, JourneyDots, Source, StatusPill } from './parts';
import { PRODUCT } from '@/config/InfAIraSocial';

interface Props {
  leads: Lead[]; total: number; page: number; loadError: string | null;
  overview: OverviewData;
  campaigns: { id: string; name: string; studioId: string }[];
  businesses: { id: string; name: string; logoUrl?: string }[];
  businessCount: number;
}

// The admin table scale, the same as a business's Leads page: 60px rows, 15px cells, 16px names. 1440px+: all eight columns;
// the status column holds the journey dots and the pill.
// 1280–1439px: no Attempts; 1024–1279px: no Contact / Source either. Below 1024px each lead is a stacked item.
const COLS = 'lg:max-xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1.3fr)_140px_72px_108px] xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_minmax(0,1.05fr)_140px_80px_104px] min-[1440px]:grid-cols-[minmax(0,1.7fr)_minmax(0,1.6fr)_minmax(0,1.25fr)_minmax(0,1.1fr)_140px_72px_80px_104px]';
const topPill = 'inline-flex h-9 items-center gap-2 rounded-full border border-[var(--border-default)] bg-white px-3 text-[14px] font-medium text-site-ink transition-colors hover:bg-site-paper disabled:pointer-events-none disabled:opacity-45 sm:px-3.5';

export function LeadsView({ leads, total, page, loadError, overview, campaigns, businesses, businessCount }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const f = useMemo(() => parseGlobalFilters(Object.fromEntries(sp)), [sp]);
  const [text, setText] = useState(f.search);
  const [exporting, setExporting] = useState(false);
  const filtering = isGlobalFiltering(f);
  const sourceSelect = useRef<HTMLSelectElement>(null);
  const quick = useQuickLook(leads, sp);

  /** Put a filter in the address (which reloads the data). Every change goes back to page 1. */
  function push(patch: Record<string, string | null>) {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) q.set(k, v); else q.delete(k); }
    q.delete('page'); q.delete('lead'); q.delete('leadStudio');
    start(() => router.push(q.size ? `${pathname}?${q}` : pathname));
  }
  function clearFilters() { setText(''); start(() => router.push(pathname)); }

  // Debounced search → URL.
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== f.search) push({ search: text.trim() || null }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- push closes over sp, which changes with every filter; only the typed text should re-arm the timer
  }, [text]);

  const businessItems = useMemo(() => [{ id: '', label: 'All businesses', tile: false }, ...[...businesses].sort((a, b) => a.name.localeCompare(b.name)).map((b) => ({ id: b.id, label: b.name }))], [businesses]);
  const campaignItems = useMemo(() => {
    const mine = campaigns.filter((c) => !f.studioId || c.studioId === f.studioId).sort((a, b) => a.name.localeCompare(b.name));
    const items = [{ id: '', label: 'All campaigns', tile: false }, ...mine.map((c) => ({ id: c.id, label: c.name, tile: false }))];
    return f.campaignId && !items.some((i) => i.id === f.campaignId) ? [...items, { id: f.campaignId, label: 'Selected campaign', tile: false }] : items;
  }, [campaigns, f.studioId, f.campaignId]);
  const sourceOptions = useMemo(() => [...new Set([...overview.sourceNames, ...(f.source ? [f.source] : [])])], [overview.sourceNames, f.source]);
  /** "+n more" opens the table's own source filter. */
  function openSourceFilter() {
    const el = sourceSelect.current;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.focus();
    try { el.showPicker(); } catch { /* an older browser: it has the focus, so Enter or Space opens it */ }
  }

  const summary = filtering
    ? `${total.toLocaleString('en-US')} ${total === 1 ? 'lead matches' : 'leads match'}`
    : `${total.toLocaleString('en-US')} ${total === 1 ? 'lead' : 'leads'} across ${businessCount} ${businessCount === 1 ? 'business' : 'businesses'}`;

  async function exportCsv() {
    if (total > EXPORT_MAX) { toast('Narrow the filters to export more than 5,000 leads', 'error'); return; }
    setExporting(true);
    const t = toast('Preparing the export…', 'ok', true);
    try {
      const all: Lead[] = [];
      while (all.length < total) {
        const q = globalQuery(f); q.set('limit', '100'); q.set('offset', String(all.length));
        const r = await api<{ leads?: Lead[] }>(`/api/v1/admin/leads?${q}`);
        if (!r.leads?.length) break; // the API stopped giving us rows
        all.push(...r.leads);
        t.update(`Exporting leads… ${all.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`);
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([leadsToCsv(all)], { type: 'text/csv;charset=utf-8' }));
      a.download = `${PRODUCT.slug}-leads-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      t.dismiss();
      toast(`Exported ${all.length.toLocaleString('en-US')} ${all.length === 1 ? 'lead' : 'leads'}`);
    } catch {
      t.dismiss();
      toast('Couldn’t export the leads. Try again.', 'error');
    } finally { setExporting(false); }
  }

  const chips: { key: string; label: string; remove: Record<string, string | null> }[] = [];
  if (f.statuses.length) chips.push({ key: 'statuses', label: `Status: ${f.statuses.map((s) => LEAD_STATUS_LABELS[s]).join(', ')}`, remove: { statuses: null } });
  if (f.maxAttempts !== undefined) chips.push({ key: 'maxAttempts', label: `Fewer than ${f.maxAttempts} ${f.maxAttempts === 1 ? 'attempt' : 'attempts'}`, remove: { maxAttempts: null } });
  if (f.hot) chips.push({ key: 'hot', label: 'Hot leads', remove: { hotLead: null } });
  if (f.due) chips.push({ key: 'due', label: 'Reminders due', remove: { reminderDue: null } });
  // No leads anywhere: just the table's empty state.
  const showOverview = !loadError && (total > 0 || filtering);

  return (
    <div className="space-y-4 pb-4">
      <HeaderActions>
        <button type="button" onClick={() => void exportCsv()} disabled={!!loadError || total === 0 || exporting} className={topPill} aria-label="Export CSV">
          <Download className="h-4 w-4 shrink-0" /><span className="hidden sm:inline">{exporting ? 'Exporting…' : 'Export CSV'}</span>
        </button>
      </HeaderActions>

      {!loadError && <p className="px-2 pt-6 text-[15px] leading-6 text-site-ink/70">{summary}</p>}

      {showOverview && <LeadsOverview data={overview} filters={f} onFilter={push} onMoreSources={openSourceFilter} onRetry={() => start(() => router.refresh())} />}

      <Card noPadding>
        {loadError ? (
          <ErrorState compact title="Couldn’t load the leads" error={new Error(loadError)} onRetry={() => router.refresh()} />
        ) : (
          <>
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <Combobox size="toolbar" className="h-11 min-w-[156px] text-[15px] max-sm:w-full" label="Business" items={businessItems} value={f.studioId}
                  searchPlaceholder="Search businesses" onChange={(id) => push({ studioId: id || null, campaignId: id && campaigns.find((c) => c.id === f.campaignId)?.studioId !== id ? null : f.campaignId || null })} />
                <Combobox size="toolbar" className="h-11 min-w-[156px] text-[15px] max-sm:w-full" label="Campaign" items={campaignItems} value={f.campaignId}
                  searchPlaceholder="Search campaigns" onChange={(id) => push({ campaignId: id || null })} />
                <Select ref={sourceSelect} aria-label="Source" fieldSize="lg" className="w-auto min-w-[136px] text-[15px] font-medium max-sm:w-full" value={f.source} onChange={(e) => push({ source: e.target.value || null })}>
                  <option value="">All sources</option>
                  {sourceOptions.map((s) => <option key={s} value={s}>{humanizeSource(s) || s}</option>)}
                </Select>
                <PeriodPicker value={f} onChange={push} size="lg" className="text-[15px] max-sm:w-full" />
                <label className="flex items-center gap-2 text-[15px] text-site-ink2">
                  <Switch checked={f.needs} onChange={(v) => push({ needsManualFollowup: v ? 'true' : null })} label="Needs a person" />
                  Needs a person
                </label>
                <TextField
                  type="search" aria-label="Search leads" placeholder="Search name, email or phone" fieldSize="lg"
                  shellClassName="w-full text-[15px] sm:ml-auto sm:w-[280px]" prefix={<Search className="ml-3.5 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />}
                  value={text} onChange={(e) => setText(e.target.value)}
                />
              </div>
              {(chips.length > 0 || filtering) && (
                <div className="flex flex-wrap items-center gap-2">
                  {chips.map((c) => (
                    <span key={c.key} className="inline-flex h-8 items-center gap-1 rounded-full bg-site-ink/[.06] pl-3.5 pr-1.5 text-[13px] text-site-ink2">
                      {c.label}
                      <button type="button" aria-label={`Remove filter: ${c.label}`} onClick={() => push(c.remove)} className="grid h-5 w-5 place-items-center rounded-full text-site-ink/60 hover:bg-site-ink/10 hover:text-site-ink"><X className="h-3 w-3" /></button>
                    </span>
                  ))}
                  {filtering && <button type="button" onClick={clearFilters} className="text-[13px] text-site-ink/70 underline underline-offset-4 hover:text-site-ink">Clear filters</button>}
                </div>
              )}
            </div>

            <div role="table" aria-label="Leads" aria-busy={pending} aria-rowcount={total + 1} className="border-t border-[var(--border-default)]">
              <div role="row" className={cn('hidden gap-x-4 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60 lg:grid', COLS)}>
                <span role="columnheader">Lead</span>
                <span role="columnheader" className="hidden xl:block">Contact</span>
                <span role="columnheader">Campaign</span>
                <span role="columnheader" className="hidden xl:block">Source</span>
                <span role="columnheader">Status</span>
                <span role="columnheader" className="hidden text-right min-[1440px]:block">Attempts</span>
                <span role="columnheader">Flags</span>
                <span role="columnheader">Date</span>
              </div>
              <div role="rowgroup">
                {pending ? (
                  Array.from({ length: 8 }, (_, i) => <SkeletonRow key={i} />)
                ) : leads.length === 0 ? (
                  filtering ? (
                    <EmptyState title="No leads match these filters." description="Try a different search, or clear the filters." action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                  ) : (
                    <EmptyState icon={<SiteIcon icon={Inbox} className="h-9 w-9 dark:text-zinc-100" />} title="No leads yet." description="Leads from every business appear here as they come in." />
                  )
                ) : leads.map((l) => <Row key={l.id} lead={l} current={quick.openId === l.id} onOpen={() => quick.open(l)} />)}
              </div>
            </div>

            {!pending && leads.length > 0 && <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={total} pageSize={PAGE_SIZE} page={page} /></div>}
          </>
        )}
      </Card>

      {quick.openId && (
        <LeadSheet
          lead={quick.lead} state={quick.state} position={quick.position} onStep={quick.step} onClose={quick.close}
          logo={businesses.find((b) => b.id === quick.lead?.studioId)?.logoUrl}
        />
      )}
    </div>
  );
}

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/**
 * The quick look's state is the address: ?lead={id} (with ?leadStudio=, which the one-lead API call needs when the lead
 * isn't among the loaded rows). Opening adds a history entry, so Back closes it; stepping replaces that entry. These
 * changes don't reload the page.
 */
function useQuickLook(leads: Lead[], sp: ReturnType<typeof useSearchParams>) {
  // The sheet is drawn only in the browser: a link with ?lead= opens it right after the page appears.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const openId = mounted ? sp.get('lead') ?? '' : '';
  const studioParam = sp.get('leadStudio') ?? '';
  const index = leads.findIndex((l) => l.id === openId);
  const inList = index >= 0 ? leads[index]! : null;
  const [fetched, setFetched] = useState<{ id: string; lead: Lead | null } | null>(null);

  useEffect(() => {
    if (!openId || index >= 0 || !SAFE_ID.test(openId) || !SAFE_ID.test(studioParam)) return;
    let live = true;
    api<Lead>(`/api/v1/studios/${studioParam}/leads/${openId}${isMockMode() ? '?mockView=platform' : ''}`)
      .then((lead) => { if (live) setFetched({ id: openId, lead: lead?.id === openId ? lead : null }); })
      .catch(() => { if (live) setFetched({ id: openId, lead: null }); });
    return () => { live = false; };
  }, [openId, studioParam, index]);

  const pushed = useRef(false);
  const write = useCallback((lead: { id: string; studioId: string } | null, how: 'pushState' | 'replaceState') => {
    const url = new URL(window.location.href);
    if (lead) { url.searchParams.set('lead', lead.id); url.searchParams.set('leadStudio', lead.studioId); }
    else { url.searchParams.delete('lead'); url.searchParams.delete('leadStudio'); }
    window.history[how](null, '', url);
  }, []);

  // When it closes (button, Escape, backdrop or Back), the focus goes to the row of the lead that was showing.
  const last = useRef('');
  useEffect(() => {
    if (openId) { last.current = openId; return; }
    pushed.current = false;
    const id = last.current;
    last.current = '';
    if (!id) return;
    const t = setTimeout(() => document.querySelector<HTMLElement>(`[data-lead-row="${CSS.escape(id)}"]`)?.focus(), 0);
    return () => clearTimeout(t);
  }, [openId]);

  const step = useCallback((by: 1 | -1) => { const next = leads[index + by]; if (index >= 0 && next) write(next, 'replaceState'); }, [leads, index, write]);
  const close = useCallback(() => {
    if (pushed.current) { pushed.current = false; window.history.back(); } else write(null, 'replaceState');
  }, [write]);
  const open = (l: Lead) => { pushed.current = true; write(l, 'pushState'); };

  const found = inList ?? (fetched?.id === openId ? fetched.lead : null);
  const state: 'ready' | 'loading' | 'missing' = found ? 'ready'
    : fetched?.id === openId || !SAFE_ID.test(openId) || !SAFE_ID.test(studioParam) ? 'missing' : 'loading';
  return { openId, lead: found, state, position: inList ? { index, total: leads.length } : null, open, close, step };
}

function Row({ lead: l, current, onOpen }: { lead: Lead; current: boolean; onOpen: () => void }) {
  const href = `/admin/studios/${l.studioId}/leads/${l.id}`;
  const name = leadName(l), business = leadBusiness(l);
  const flags = flagsOf(l);
  const created = fmtDate(l.createdAt), activity = fmtDate(l.updatedAt);
  const campaign = l.campaignName?.trim() || '';
  const contact = [l.email?.trim(), l.phone?.trim()].filter(Boolean) as string[];
  const dash = <span aria-label="None" className="text-site-ink/45">—</span>;
  const nameLink = (cls: string) => (
    <Link href={href} onClick={(e) => e.stopPropagation()} className={cn('rounded font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30', cls)}>
      <Tooltip label={name}><span className="block truncate">{name}</span></Tooltip>
    </Link>
  );
  return (
    // The row opens the quick look (click, or Enter / Space when it has the focus). The name is a real link to the lead,
    // so middle-click and "open in new tab" go there.
    <div
      role="row" tabIndex={0} data-lead-row={l.id} onClick={onOpen}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}
      className={cn('cursor-pointer border-b border-[var(--border-default)] text-[15px] outline-none transition-colors last:border-b-0 hover:bg-site-ink/[.03] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink/40', current && 'bg-site-ink/[.04]')}
    >
      {/* Below 1024px: a stacked item */}
      <div role="cell" className="flex flex-col gap-1.5 px-4 py-3 lg:hidden">
        <div className="flex items-center gap-3">{nameLink('min-w-0 flex-1 text-[16px] leading-6')}<JourneyDots status={l.status} /><StatusPill status={l.status} large /></div>
        <p className="truncate text-[14px] text-site-ink/60">{business} · {campaign || '—'} · {created}</p>
        {flags.length > 0 && <div className="flex flex-wrap items-center gap-2.5"><Flags flags={flags} large /></div>}
      </div>

      {/* 1024px and up: the table row */}
      <div className={cn('hidden min-h-[60px] items-center gap-x-4 px-4 py-2 lg:grid', COLS)}>
        <div role="cell" className="flex min-w-0 items-center gap-3">
          <InitialsTile name={name} className="h-7 w-7 rounded-[8px] text-[12px]" />
          <div className="min-w-0">
            {nameLink('block text-[16px] leading-6')}
            <Clip text={business} className="text-[14px] leading-5 text-site-ink/60" />
          </div>
        </div>
        <div role="cell" className="hidden min-w-0 xl:block">
          {contact.length === 0 ? dash : (
            <Tooltip label={contact.join(' · ')}>
              <span className="block min-w-0"><span className="block truncate leading-5 text-site-ink2">{contact[0]}</span>{contact[1] && <span className="block truncate text-[14px] leading-5 text-site-ink/60">{contact[1]}</span>}</span>
            </Tooltip>
          )}
        </div>
        <div role="cell" className="min-w-0">{campaign ? <Tooltip label={campaign}><span className="line-clamp-2 break-words leading-5 text-site-ink2">{campaign}</span></Tooltip> : dash}</div>
        <div role="cell" className="hidden min-w-0 xl:block"><Source raw={l.source ?? ''} /></div>
        <div role="cell" className="flex items-center gap-2"><JourneyDots status={l.status} /><StatusPill status={l.status} large /></div>
        <div role="cell" className="hidden text-right tabular-nums text-site-ink2 min-[1440px]:block">{l.contactAttempts ?? 0}</div>
        <div role="cell" className="flex flex-wrap items-center gap-x-2 gap-y-1">{flags.length ? <Flags flags={flags} large /> : dash}</div>
        <div role="cell" className="whitespace-nowrap text-[14px] text-site-ink/70"><Tooltip label={`Last activity ${activity}`}><span>{created}</span></Tooltip></div>
      </div>
    </div>
  );
}

function SkeletonRow() {
  return (
    <div className="flex h-[60px] animate-pulse items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-b-0">
      <div className="h-7 w-7 rounded-lg bg-site-ink/[.07]" />
      <div className="h-3.5 w-40 rounded bg-site-ink/[.07]" />
      <div className="hidden h-3.5 w-44 rounded bg-site-ink/[.05] xl:block" />
      <div className="ml-auto h-[22px] w-20 rounded-full bg-site-ink/[.06]" />
    </div>
  );
}
