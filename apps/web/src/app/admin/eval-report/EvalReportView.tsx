'use client';

import * as Collapsible from '@radix-ui/react-collapsible';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { ArrowUpRight, ChevronRight, Copy, RefreshCw } from 'lucide-react';
import { Button, buttonClass } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { HeaderActions } from '@/components/HeaderActions';
import { cn } from '@/lib/cn';
import { ChartTips } from '../studios/ChartTips';
import { Panel } from '../llm-monitoring/ui';
import { countGrades, defaultView, filterGrades, gradeStatus, hasDetail, sortGrades, type SortKey, type View } from './grades';
import { copyText, MarkingSheet } from './MarkingSheet';
import { HowItsMarkedCard, ReportCard } from './ReportCard';
import type { EvalReport } from './types';

const COMMAND = 'cd apps/api && go run ./cmd/eval-replies -split all';

/** Keep a filter in the address without asking the server for the page again. */
function setParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(key); else url.searchParams.set(key, value);
  window.history.replaceState(window.history.state, '', url);
}

function NoReport() {
  return (
    <Panel className="mx-auto flex max-w-[520px] flex-col items-center px-6 py-10 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/assets/sidebar-plant.webp" alt="" className="h-24 w-auto" />
      <h2 className="mt-4 font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2">No eval run yet</h2>
      <p className="mt-1 text-[14px] leading-5 text-site-ink/60">Results appear here after the team runs the reply tests.</p>
      <Collapsible.Root className="mt-5 w-full">
        <Collapsible.Trigger asChild>
          <button type="button" className="group mx-auto inline-flex items-center gap-1 rounded-full px-3 py-1 text-[14px] font-medium text-site-ink/70 hover:bg-site-ink2/[.06] hover:text-site-ink2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25">
            <ChevronRight className="h-4 w-4 transition-transform duration-150 group-data-[state=open]:rotate-90" aria-hidden="true" />For engineers
          </button>
        </Collapsible.Trigger>
        <Collapsible.Content>
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-site-ink/[.04] py-2 pl-3.5 pr-2 text-left">
            <code className="min-w-0 flex-1 font-mono text-[13px] leading-5 text-site-ink2 [overflow-wrap:anywhere]">{COMMAND}</code>
            <Button size="sm" variant="secondary" onClick={() => copyText(COMMAND)} leftIcon={<Copy className="h-3.5 w-3.5" />}>Copy</Button>
          </div>
        </Collapsible.Content>
      </Collapsible.Root>
    </Panel>
  );
}

export function EvalReportView({ report, loadError, initialView, initialSort }: { report: EvalReport | null; loadError: string | null; initialView?: View; initialSort: SortKey }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const refresh = () => { if (!refreshing) startRefresh(() => router.refresh()); };

  const grades = useMemo(() => report?.grades ?? [], [report]);
  const counts = useMemo(() => countGrades(grades), [grades]);
  const fallbackView = defaultView(grades);

  const [view, setView] = useState<View>(initialView ?? fallbackView);
  const [sort, setSort] = useState<SortKey>(initialSort);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState(''); // the debounced search
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [showAll, setShowAll] = useState(false);
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  // The first failed case that has something to show starts open, so "why" is visible straight away.
  const [open, setOpen] = useState<Set<string>>(() => {
    const first = sortGrades(grades, initialSort).find((g) => gradeStatus(g) === 'failed' && hasDetail(g));
    return new Set(first ? [first.caseId] : []);
  });

  const ordered = useMemo(() => sortGrades(grades, sort), [grades, sort]);
  const rows = useMemo(() => filterGrades(ordered, view, query), [ordered, view, query]);

  // The strip, tabs and stat blocks all come from the per-case status. If the API's own totals ever disagree, say so once.
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || !report) return;
    if (counts.passed !== report.passCount || counts.failed !== report.failCount || counts.errors !== report.errorCount) {
      console.warn('[eval-report] API totals differ from the per-case status; showing the per-case counts', { api: [report.passCount, report.failCount, report.errorCount], cases: [counts.passed, counts.failed, counts.errors] });
    }
  }, [report, counts]);

  useEffect(() => () => clearTimeout(timer.current), []);

  function onQuery(v: string) {
    setQueryInput(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setQuery(v), 200);
  }
  function clearQuery() { clearTimeout(timer.current); setQueryInput(''); setQuery(''); }
  function changeView(v: View) { setView(v); setShowAll(false); setParam('view', v === fallbackView ? null : v); }
  function changeSort(s: SortKey) { setSort(s); setParam('sort', s === 'needs' ? null : s); }

  // A strip segment: make sure the case is on screen (All tab, no search, past the first 50), open it, scroll to it.
  function pick(caseId: string) {
    if (!rows.some((g) => g.caseId === caseId)) { changeView('all'); clearQuery(); }
    setShowAll(true);
    setOpen((prev) => new Set(prev).add(caseId));
    setJumpTo(caseId);
  }
  useEffect(() => {
    if (!jumpTo) return;
    const el = document.getElementById(`case-${jumpTo}`);
    if (!el) return; // not rendered yet: runs again when the rows change
    el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setJumpTo(null);
  }, [jumpTo, rows, showAll]);

  return (
    <ChartTips className="space-y-5 pb-2">
      <HeaderActions>
        <Button variant="secondary" onClick={refresh} aria-label="Refresh" aria-busy={refreshing} className="gap-0 px-3 sm:gap-2 sm:px-3.5" leftIcon={<RefreshCw className={cn('h-4 w-4 shrink-0', refreshing && 'animate-spin')} />}>
          <span className="hidden sm:inline">Refresh</span>
        </Button>
        <Link href="/admin/llm-monitoring" aria-label="LLM monitor" className={buttonClass('secondary', 'md', 'gap-0 px-3 sm:gap-2 sm:px-3.5')}>
          <span className="hidden sm:inline">LLM monitor</span><ArrowUpRight className="h-4 w-4 shrink-0" />
        </Link>
      </HeaderActions>

      {loadError ? (
        <ErrorState error={new Error(loadError)} onRetry={refresh} title="Couldn’t load the eval report" />
      ) : !report ? (
        <NoReport />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
            <ReportCard grades={ordered} counts={counts} onPick={pick} />
            <HowItsMarkedCard className="hidden xl:block" />
          </div>
          {counts.total > 0 && (
            <MarkingSheet
              rows={rows} counts={counts}
              view={view} onView={changeView} sort={sort} onSort={changeSort}
              query={queryInput} onQuery={onQuery}
              open={open} onOpenChange={(id, o) => setOpen((prev) => { const next = new Set(prev); if (o) next.add(id); else next.delete(id); return next; })}
              showAll={showAll} onShowAll={() => setShowAll(true)}
              onClear={() => { changeView('all'); clearQuery(); }}
            />
          )}
        </>
      )}
    </ChartTips>
  );
}
