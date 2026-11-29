'use client';

// One business's leads, in one table card: status tabs with counts, campaign / source / tag / period filters, "Needs a person"
// and search on top; 25 per page below. It is the platform Leads page (src/app/admin/leads/LeadsView.tsx) scoped to one
// business, with the business's own actions: add, import, export, delete, and turning AI on for some or all of the leads
// (plus emailing the selection — an apps/web-only addition, see EmailSelectedDialog.tsx).

import { Inbox, Mail, Search, Sparkles, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Combobox } from '@/components/ui/Combobox';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { TextField } from '@/components/ui/Field';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { Tabs } from '@/components/ui/Tabs';
import { toast } from '@/components/ui/toast';
import { PeriodPicker } from '@/app/admin/leads/PeriodPicker';
import { isMockMode } from '@/lib/mock/mockFetch';
import { LEAD_STATUS_LABELS, type Campaign, type Lead, type LeadStatus } from '@/lib/types';
import { exportLeadsCsvAction } from './actions';
import { AddLeadButton } from './AddLeadButton';
import { ClearSelectionOnFilterChange } from './ClearSelectionOnFilterChange';
import {
  PAGE_SIZE, SORT_ON_SERVER, STATUS_TABS, filterQuery, humanizeSource, isBizFiltering, nextSort, parseBizFilters, sortLeads, type SortKey,
} from './data';
import { EmailSelectedDialog } from './EmailSelectedDialog';
import { LeadsMoreMenu } from './LeadsMoreMenu';
import { useLeadSelection } from './LeadSelectionContext';
import { LeadRow, LeadsHeader, SkeletonRow } from './LeadRow';
import { TurnOnAiForSelectedDialog } from './TurnOnAiForSelectedDialog';

interface Props {
  studioId: string;
  leads: Lead[]; total: number; page: number; loadError: string | null;
  /** Count per status for the tabs (and `all`), or null when the stats call failed. */
  counts: Record<string, number> | null;
  sources: string[]; tags: string[];
  campaigns: Campaign[];
  /** False for staff without the Campaigns permission: the campaign filter is left out rather than shown empty. */
  showCampaigns: boolean;
}

const REFRESH_MS = 5000;

export function LeadsView({ studioId, leads, total, page, loadError, counts, sources, tags, campaigns, showCampaigns }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const f = useMemo(() => parseBizFilters(Object.fromEntries(sp)), [sp]);
  const [text, setText] = useState(f.search);
  const [exporting, setExporting] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const { selected, clear } = useLeadSelection();
  const filtering = isBizFiltering(f);

  /** Put a filter in the address (which reloads the data). A filter change goes back to page 1; a sort stays on the page. */
  function push(patch: Record<string, string | null>, keepPage = false) {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) q.set(k, v); else q.delete(k); }
    if (!keepPage) q.delete('page');
    start(() => router.push(q.size ? `${pathname}?${q}` : pathname));
  }
  /** Every filter off (the sort is not a filter, so it stays). */
  function clearFilters() {
    setText('');
    const keep = f.sort ? `?sort=${sp.get('sort')}` : '';
    start(() => router.push(`${pathname}${keep}`));
  }

  // Debounced search → URL.
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== f.search) push({ search: text.trim() || null }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- push closes over sp, which changes with every filter; only the typed text should re-arm the timer
  }, [text]);

  // The 5-second refresh re-reads the page on the server and merges it into what is on screen, so scroll, selection and open
  // controls stay as they are. It waits while a dialog or sheet or menu is open, or the tab is hidden, or a filter change is loading.
  const loading = useRef(false);
  loading.current = pending;
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden || loading.current) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]')) return;
      router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

  const campaignItems = useMemo(() => {
    const items = [{ id: '', label: 'All campaigns', tile: false }, ...[...campaigns].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, label: c.name, tile: false }))];
    return f.campaignId && !items.some((i) => i.id === f.campaignId) ? [...items, { id: f.campaignId, label: 'Selected campaign', tile: false }] : items;
  }, [campaigns, f.campaignId]);
  const sourceOptions = useMemo(() => [...new Set([...sources, ...(f.source ? [f.source] : [])])], [sources, f.source]);
  const tagOptions = useMemo(() => [...new Set([...tags, ...(f.tag ? [f.tag] : [])])], [tags, f.tag]);

  const rows = useMemo(() => (SORT_ON_SERVER ? leads : sortLeads(leads, f.sort)), [leads, f.sort]);
  const showOwner = rows.some((l) => l.assignedTo?.trim());
  const summary = `${total.toLocaleString('en-US')} ${total === 1 ? (filtering ? 'lead matches' : 'lead') : filtering ? 'leads match' : 'leads'}`;
  const empty = !loadError && total === 0 && !filtering;

  const tabItems = STATUS_TABS.map((t) => ({ key: t.key, label: t.label, count: counts ? (t.key === '' ? counts.all : counts[t.key] ?? 0) : undefined }));
  const chips: { key: string; label: string; remove: Record<string, string | null> }[] = [];
  if (f.statuses.length) chips.push({ key: 'statuses', label: `Status: ${f.statuses.map((s) => LEAD_STATUS_LABELS[s]).join(', ')}`, remove: { statuses: null } });
  if (f.maxAttempts !== undefined) chips.push({ key: 'maxAttempts', label: `Fewer than ${f.maxAttempts} ${f.maxAttempts === 1 ? 'attempt' : 'attempts'}`, remove: { maxAttempts: null } });
  if (f.reminderDue) chips.push({ key: 'reminderDue', label: 'Reminder due', remove: { reminderDue: null } });

  // Export: the real API serves its own file at …/leads/export (every filter, no paging). In demo mode that link bypasses the
  // mock, so the file is built here from the same filtered list instead.
  async function exportCsv() {
    const qs = filterQuery(f).toString();
    if (!isMockMode()) { window.location.assign(`/api/v1/studios/${studioId}/leads/export${qs ? `?${qs}` : ''}`); return; }
    setExporting(true);
    const t = toast('Preparing the export…', 'ok', true);
    try {
      const r = await exportLeadsCsvAction(studioId, qs);
      t.dismiss();
      if (!r.ok) { toast(r.error, 'error'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast(`Exported ${r.count.toLocaleString('en-US')} ${r.count === 1 ? 'lead' : 'leads'}`);
    } catch {
      t.dismiss();
      toast('Couldn’t export the leads. Try again.', 'error');
    } finally { setExporting(false); }
  }

  const onSort = (key: SortKey) => push({ sort: nextSort(f.sort, key) }, true);

  return (
    <div className="space-y-4 pb-4">
      <ClearSelectionOnFilterChange />
      <HeaderActions>
        <AddLeadButton studioId={studioId} campaigns={campaigns} variant="primary" size="md" compact />
        <LeadsMoreMenu studioId={studioId} campaigns={campaigns} canExport={!loadError && total > 0 && !exporting} onExport={() => void exportCsv()} />
      </HeaderActions>

      {!loadError && <p className="px-2 pt-6 text-[15px] leading-6 text-site-ink/70">{summary}</p>}

      <Card noPadding>
        {loadError ? (
          <ErrorState compact title="Couldn’t load the leads" error={new Error(loadError)} onRetry={() => router.refresh()} />
        ) : empty ? (
          <EmptyState
            icon={<SiteIcon icon={Inbox} className="h-9 w-9 dark:text-zinc-100" />}
            title="No leads yet."
            description="Share a campaign link to start collecting them."
            action={<AddLeadButton studioId={studioId} campaigns={campaigns} variant="primary" size="md" />}
          />
        ) : (
          <>
            <div className="space-y-3 p-4">
              <Tabs<LeadStatus | ''> size="lg" label="Lead status" value={f.status} onChange={(k) => push({ status: k || null })} items={tabItems} />
              <div className="flex flex-wrap items-center gap-2.5">
                {showCampaigns && (
                  <Combobox size="toolbar" className="h-11 min-w-[156px] text-[15px] max-sm:w-full" label="Campaign" items={campaignItems} value={f.campaignId}
                    searchPlaceholder="Search campaigns" onChange={(id) => push({ campaignId: id || null })} />
                )}
                <Select aria-label="Source" fieldSize="lg" className="w-auto min-w-[136px] text-[15px] font-medium max-sm:w-full" value={f.source} onChange={(e) => push({ source: e.target.value || null })}>
                  <option value="">All sources</option>
                  {sourceOptions.map((s) => <option key={s} value={s}>{humanizeSource(s) || s}</option>)}
                </Select>
                {tagOptions.length > 0 && (
                  <Select aria-label="Tag" fieldSize="lg" className="w-auto min-w-[120px] text-[15px] font-medium max-sm:w-full" value={f.tag} onChange={(e) => push({ tag: e.target.value || null })}>
                    <option value="">All tags</option>
                    {tagOptions.map((t) => <option key={t} value={t}>{t}</option>)}
                  </Select>
                )}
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
            {!SORT_ON_SERVER && f.sort && total > PAGE_SIZE && <p className="px-4 pb-3 text-[13px] text-site-ink/60">Sorted on this page only</p>}

            <div role="table" aria-label="Leads" aria-busy={pending} aria-rowcount={total + 1} className="border-t border-[var(--border-default)]">
              <LeadsHeader leads={rows} showOwner={showOwner} sort={f.sort} onSort={onSort} />
              <div role="rowgroup">
                {pending ? (
                  Array.from({ length: 8 }, (_, i) => <SkeletonRow key={i} />)
                ) : rows.length === 0 ? (
                  <EmptyState title="No leads match these filters." description="Try a different search, or clear the filters." action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
                ) : rows.map((l) => <LeadRow key={l.id} lead={l} studioId={studioId} showOwner={showOwner} onOpen={(href) => router.push(href)} />)}
              </div>
            </div>

            {!pending && rows.length > 0 && <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={total} pageSize={PAGE_SIZE} page={page} /></div>}

            {selected.size > 0 && (
              <div role="region" aria-label="Selected leads" className="sticky bottom-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-b-2xl border-t border-[var(--border-default)] bg-white px-4 py-3 shadow-[0_-6px_16px_rgba(0,0,0,.05)]">
                <span className="text-[15px] font-medium tabular-nums text-site-ink2">{selected.size} selected</span>
                <div className="ml-auto flex items-center gap-2 max-sm:w-full max-sm:[&>button]:flex-1">
                  <Button variant="ghost" onClick={clear}>Clear</Button>
                  <Button variant="ghost" leftIcon={<Mail className="h-4 w-4" />} onClick={() => setEmailOpen(true)}>Email</Button>
                  <Button leftIcon={<Sparkles className="h-4 w-4" />} onClick={() => setAiOpen(true)}>Turn on AI</Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <TurnOnAiForSelectedDialog open={aiOpen} onClose={() => setAiOpen(false)} studioId={studioId} />
      <EmailSelectedDialog open={emailOpen} onClose={() => setEmailOpen(false)} studioId={studioId} />
    </div>
  );
}
