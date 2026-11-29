'use client';

import * as Collapsible from '@radix-ui/react-collapsible';
import { AlertTriangle, Check, CheckCircle2, ChevronRight, Copy, Search, X, XCircle, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { TornGridEdge } from '@/components/ui/TornGridEdge';
import { toast } from '@/components/ui/toast';
import { Panel } from '../llm-monitoring/ui';
import { formatScore, gradeStatus, hasDetail, JUDGE_MAX, sentenceCase, STATUS_LABEL, type Counts, type SortKey, type Status, type View } from './grades';
import type { Grade } from './types';

const PAGE = 50; // rows shown before "Show all"

// Columns: <1024 = case | result (+checks under it), score on its own line · 1024-1279 = + checks, note under the case ·
// 1280+ = + the judge's note beside a margin line. The note and checks each render twice (hidden when not needed).
const COLS = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 lg:grid-cols-[minmax(0,1.5fr)_112px_168px_132px] xl:grid-cols-[minmax(0,1.5fr)_112px_168px_132px_minmax(0,1.5fr)]';
const MARGIN_LEFT = 'calc((100% - 476px) / 2 + 468px)'; // the gap just before the xl note column

const PILL: Record<Status, { bg: string; Icon: LucideIcon; icon: string }> = {
  error: { bg: 'bg-site-butter', Icon: AlertTriangle, icon: 'text-amber-700' },
  failed: { bg: 'bg-site-blush', Icon: XCircle, icon: 'text-red-600' },
  passed: { bg: 'bg-site-mint', Icon: CheckCircle2, icon: 'text-emerald-700' },
};

function ResultPill({ status }: { status: Status }) {
  const { bg, Icon, icon } = PILL[status];
  return (
    <span className={cn('inline-flex h-6 items-center gap-1 rounded-full pl-1.5 pr-2.5 text-[13px] font-medium text-site-ink2', bg)}>
      <Icon className={cn('h-3.5 w-3.5', icon)} aria-hidden="true" />{STATUS_LABEL[status]}
    </span>
  );
}

function ScorePips({ g }: { g: Grade }) {
  if (!g.judgeRan) return <span className="text-[14px] text-site-ink/55">Judge didn’t run</span>;
  const filled = Math.min(JUDGE_MAX, Math.max(0, Math.round(g.judge.score)));
  return (
    <span className="inline-flex items-center gap-2.5" aria-label={`Judge score ${formatScore(g.judge.score)} out of ${JUDGE_MAX}`}>
      <span className="inline-flex gap-1" aria-hidden="true">
        {Array.from({ length: JUDGE_MAX }, (_, i) => <span key={i} className={cn('h-2 w-2 rounded-full', i < filled ? 'bg-site-ink2' : 'ring-1 ring-inset ring-site-ink/30')} />)}
      </span>
      <span className="text-[14px] tabular-nums text-site-ink2" aria-hidden="true">{formatScore(g.judge.score)} / {JUDGE_MAX}</span>
    </span>
  );
}

function ChecksChip({ g, status, dash = true }: { g: Grade; status: Status; dash?: boolean }) {
  const n = g.codeCheck.notes?.length ?? 0;
  if (status !== 'passed' && n > 0) {
    return <span className="inline-flex h-6 items-center gap-1 rounded-full bg-site-blush px-2.5 text-[13px] font-medium text-site-ink2"><X className="h-3 w-3 text-red-600" strokeWidth={2.5} aria-hidden="true" />{n} {n === 1 ? 'check' : 'checks'}</span>;
  }
  if (status === 'passed') {
    return <span className="inline-flex h-6 items-center gap-1 rounded-full bg-site-mint px-2.5 text-[13px] font-medium text-site-ink2"><Check className="h-3 w-3 text-emerald-700" strokeWidth={2.5} aria-hidden="true" />Checks passed</span>;
  }
  return dash ? <span className="text-[14px] text-site-ink/45" aria-label="No check results">—</span> : null;
}

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Couldn’t copy', 'error'); }
}

function CaseRow({ g, first, open, onOpenChange }: { g: Grade; first: boolean; open: boolean; onOpenChange: (open: boolean) => void }) {
  const status = gradeStatus(g);
  const notes = g.codeCheck.notes ?? [];
  const judgeNote = g.judgeRan ? sentenceCase(g.judge.notes.trim()) : '';
  const expandable = hasDetail(g);
  const idCls = 'font-mono text-[14px] leading-5 text-site-ink2 [overflow-wrap:anywhere]';

  return (
    <Collapsible.Root open={expandable && open} onOpenChange={onOpenChange} asChild>
      <div role="rowgroup" id={`case-${g.caseId}`} className={cn('scroll-mt-24', !first && 'border-t border-site-ink/[.08]')}>
        <div role="row" className={cn(COLS, 'items-start gap-y-2 py-2.5 lg:min-h-[48px]')}>
          <div role="cell" className="min-w-0">
            {expandable ? (
              <Collapsible.Trigger asChild>
                <button type="button" className="group -ml-1 flex min-h-7 w-fit items-center gap-1.5 rounded-md px-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25">
                  <ChevronRight className="h-4 w-4 shrink-0 text-site-ink/55 transition-transform duration-150 group-data-[state=open]:rotate-90" aria-hidden="true" />
                  <span className={idCls}>{g.caseId}</span>
                </button>
              </Collapsible.Trigger>
            ) : (
              <span className="-ml-1 flex min-h-7 w-fit items-center gap-1.5 px-1"><span className="w-4 shrink-0" aria-hidden="true" /><span className={idCls}>{g.caseId}</span></span>
            )}
            {g.err && (
              <div className="flex items-start gap-1 pl-[22px]">
                <p className="min-w-0 font-mono text-[13px] leading-[18px] text-site-ink/60 [overflow-wrap:anywhere]">{g.err}</p>
                <IconButton label="Copy error" onClick={() => copyText(g.err!)} className="-mt-0.5 h-6 w-6 shrink-0"><Copy className="h-3.5 w-3.5" /></IconButton>
              </div>
            )}
            {judgeNote && <p className="mt-1 line-clamp-2 pl-[22px] font-display text-[14px] italic leading-[18px] text-site-ink2 xl:hidden">{judgeNote}</p>}
          </div>

          <div role="cell" className="flex min-h-7 flex-col items-start gap-1.5 lg:flex-row lg:items-center">
            <ResultPill status={status} />
            <div className="lg:hidden"><ChecksChip g={g} status={status} dash={false} /></div>
          </div>
          <div role="cell" className="col-span-2 flex min-h-7 items-center pl-[22px] lg:col-span-1 lg:pl-0"><ScorePips g={g} /></div>
          <div role="cell" className="hidden min-h-7 items-center lg:flex"><ChecksChip g={g} status={status} /></div>
          <div role="cell" className="hidden min-w-0 pt-1 xl:block">
            {judgeNote && <p className="line-clamp-2 font-display text-[15px] italic leading-5 text-site-ink2">{judgeNote}</p>}
          </div>
        </div>

        <Collapsible.Content asChild>
          <div role="row">
            <div role="cell" className="mb-2.5 rounded-xl bg-site-ink/[.04] px-4 py-3">
              {notes.length > 0 && (
                <ul className="space-y-1.5">
                  {notes.map((n, i) => (
                    <li key={i} className="flex items-start gap-2 text-[14px] leading-5 text-site-ink2">
                      <X className="mt-[3px] h-3.5 w-3.5 shrink-0 text-red-600" strokeWidth={2.5} aria-hidden="true" />{sentenceCase(n)}
                    </li>
                  ))}
                </ul>
              )}
              {judgeNote && (
                <div className={cn(notes.length > 0 && 'mt-3 border-t border-site-ink/10 pt-3')}>
                  <div className="text-[13px] leading-4 text-site-ink/55">Judge’s note</div>
                  <p className="mt-0.5 font-display text-[15px] italic leading-5 text-site-ink2">{judgeNote}</p>
                </div>
              )}
            </div>
          </div>
        </Collapsible.Content>
      </div>
    </Collapsible.Root>
  );
}

export interface MarkingSheetProps {
  rows: Grade[]; // filtered + sorted
  counts: Counts;
  view: View; onView: (v: View) => void;
  sort: SortKey; onSort: (s: SortKey) => void;
  query: string; onQuery: (q: string) => void;
  open: Set<string>; onOpenChange: (caseId: string, open: boolean) => void;
  showAll: boolean; onShowAll: () => void;
  onClear: () => void;
}

export function MarkingSheet({ rows, counts, view, onView, sort, onSort, query, onQuery, open, onOpenChange, showAll, onShowAll, onClear }: MarkingSheetProps) {
  const shown = showAll ? rows : rows.slice(0, PAGE);
  return (
    <Panel aria-label="Marking sheet" className="relative">
      <TornGridEdge />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 pb-4 pt-5 sm:px-6">
        <h2 className="font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2">Marking sheet</h2>
        <Tabs label="Show cases" size="sm" value={view} onChange={onView} items={[
          { key: 'needs', label: 'Needs a look', count: counts.needsLook },
          { key: 'all', label: 'All', count: counts.total },
          { key: 'passed', label: 'Passed', count: counts.passed },
        ]} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="relative inline-flex items-center">
            <span aria-hidden="true" className="pointer-events-none absolute left-3.5 text-[14px] text-site-ink/60">Sort:</span>
            <Select aria-label="Sort cases" value={sort} onChange={(e) => onSort(e.target.value as SortKey)} className="w-auto rounded-full pl-[50px] text-[14px]">
              <option value="needs">Needs a look first</option>
              <option value="score">Score: low to high</option>
              <option value="name">Case name</option>
            </Select>
          </label>
          <label className="relative inline-flex items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-site-ink/55" aria-hidden="true" />
            <Input type="search" aria-label="Search cases" placeholder="Search cases" value={query} onChange={(e) => onQuery(e.target.value)} className="w-[180px] rounded-full pl-9 text-[14px] sm:w-[200px]" />
          </label>
        </div>
      </div>

      <div className="px-5 pb-3 sm:px-6">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center py-12 text-center">
            <p className="text-[15px] font-medium text-site-ink2">No cases match.</p>
            <button type="button" onClick={onClear} className="mt-2 rounded-full px-3 py-1 text-[14px] font-medium text-site-ink2 underline decoration-site-ink/30 underline-offset-4 hover:decoration-site-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25">Clear filters</button>
          </div>
        ) : (
          <div role="table" aria-label="Marking sheet" className="relative">
            <div role="rowgroup" className="hidden lg:block">
              <div role="row" className={cn(COLS, 'border-b border-site-ink/10 pb-3 text-[14px] font-medium leading-5 text-site-ink/60')}>
                <div role="columnheader">Case</div>
                <div role="columnheader">Result</div>
                <div role="columnheader">Judge score</div>
                <div role="columnheader">Checks</div>
                <div role="columnheader" className="hidden xl:block">Judge’s note</div>
              </div>
            </div>
            {/* The margin line: runs the height of the sheet, just before the judge's note column. */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-10 hidden w-px bg-site-pulse/30 xl:block" style={{ left: MARGIN_LEFT }} />
            {shown.map((g, i) => <CaseRow key={g.caseId} g={g} first={i === 0} open={open.has(g.caseId)} onOpenChange={(o) => onOpenChange(g.caseId, o)} />)}
            {shown.length < rows.length && (
              <div className="border-t border-site-ink/[.08] pt-3 text-center">
                <button type="button" onClick={onShowAll} className="rounded-full px-3.5 py-1.5 text-[14px] font-medium text-site-ink2 hover:bg-site-ink2/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25">Show all {rows.length}</button>
              </div>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
