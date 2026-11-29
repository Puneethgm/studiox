'use client';

import * as Popover from '@radix-ui/react-popover';
import { Check, Info } from 'lucide-react';
import { cn } from '@/lib/cn';
import { HEALTH_COLOR, Panel } from '../llm-monitoring/ui';
import { avgJudge, gradeStatus, JUDGE_MAX, scoreSpread, STATUS_LABEL, type Counts, type Status } from './grades';
import type { Grade } from './types';

// One flat colour per result, the same three the LLM monitor's health strips use.
const SEG: Record<Status, string> = { passed: HEALTH_COLOR.great, failed: HEALTH_COLOR.bad, error: HEALTH_COLOR.ok };
const GAP = 4; // px between strip segments (gap-1)
const BIG_RUN = 60; // above this many cases the strip becomes a 3-part proportional bar
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Sentence({ c }: { c: Counts }) {
  const em = (t: string) => <em className="italic text-site-pulse">{t}</em>;
  if (c.total === 0) return <>No cases in this run.</>;
  if (c.needsLook === 0) return <>All {plural(c.total, 'case')} {em('passed.')}</>;
  return <>{c.passed} of {plural(c.total, 'case')} passed. {c.needsLook} {c.needsLook === 1 ? 'needs' : 'need'} a {em('look.')}</>;
}

/** One rounded segment per case, in the list's order. Click one to jump to (and open) that case. */
function ResultStrip({ grades, counts, onPick }: { grades: Grade[]; counts: Counts; onPick: (caseId: string) => void }) {
  const n = grades.length;
  if (n === 0) return null;

  if (n > BIG_RUN) {
    const parts = ([['error', counts.errors], ['failed', counts.failed], ['passed', counts.passed]] as const).filter(([, k]) => k > 0);
    return (
      <div className="flex gap-1" role="img" aria-label={`${counts.passed} passed, ${counts.failed} failed, ${counts.errors} errors`}>
        {parts.map(([s, k]) => (
          <div key={s} data-tip={`${STATUS_LABEL[s]}\n${plural(k, 'case')}`} className="h-3 min-w-[6px] rounded-full" style={{ flex: `${k} 1 0`, backgroundColor: SEG[s] }} />
        ))}
      </div>
    );
  }

  // The first case that needs a look gets its id written under its segment.
  const first = grades.findIndex((g) => gradeStatus(g) !== 'passed');
  const segW = `((100% - ${(n - 1) * GAP}px) / ${n})`;
  const segLeft = (i: number) => `calc(${segW} * ${i} + ${i * GAP}px)`;
  return (
    <div>
      <div className="flex gap-1">
        {grades.map((g) => {
          const s = gradeStatus(g);
          return (
            <button
              key={g.caseId}
              type="button"
              onClick={() => onPick(g.caseId)}
              aria-label={`${g.caseId}: ${STATUS_LABEL[s]}. Show this case`}
              data-tip={`${g.caseId}\n${STATUS_LABEL[s]}`}
              className="h-3 min-w-[6px] flex-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/40 focus-visible:ring-offset-1"
              style={{ backgroundColor: SEG[s] }}
            />
          );
        })}
      </div>
      {first >= 0 && (
        <div className="relative mt-1 h-[22px] text-[12px] leading-4 text-site-ink/55" aria-hidden="true">
          <span className="absolute top-0 h-1.5 w-px bg-site-ink/40" style={{ left: `calc(${segLeft(first)} + ${segW} / 2)` }} />
          <span className="absolute top-2 whitespace-nowrap" style={first / n > 0.7 ? { right: 0 } : { left: segLeft(first) }}>{grades[first]!.caseId}</span>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, caption, dot, className, children }: { label: string; value: string | number; caption: string; dot?: string; className?: string; children?: React.ReactNode }) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-[14px] leading-5 text-site-ink/60">{label}</div>
      <div className="mt-1 text-[26px] min-[1440px]:text-[30px] font-semibold leading-8 tracking-[-0.01em] tabular-nums text-site-ink2">{value}</div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-4 text-site-ink/60 lg:whitespace-nowrap">
        {dot && <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dot }} />}
        {caption}
      </div>
      {children}
    </div>
  );
}

/** Tiny dot histogram: one column per score, 4px dots stacked upwards. A big run scales (one dot = k cases); the tooltip stays exact. */
function ScoreSpread({ grades, className }: { grades: Grade[]; className?: string }) {
  const spread = scoreSpread(grades);
  const max = Math.max(...spread);
  const per = max > 6 ? Math.ceil(max / 6) : 1;
  return (
    <div className={cn('flex items-end gap-1', className)} role="img" aria-label={`Judge scores: ${spread.map((k, i) => `${plural(k, 'case')} scored ${i + 1}`).join(', ')}`}>
      {spread.map((k, i) => (
        <div key={i} data-tip={`${plural(k, 'case')} scored ${i + 1}`} className="flex flex-col items-center gap-1 px-1 pt-1">
          <div className="flex flex-col-reverse gap-[3px]">
            {Array.from({ length: Math.ceil(k / per) }, (_, d) => <span key={d} className="h-1 w-1 rounded-full bg-site-ink2" />)}
          </div>
          <span className="text-[12px] leading-3 text-site-ink/55">{i + 1}</span>
        </div>
      ))}
    </div>
  );
}

/** The short "how a case is marked" explainer: used in its own card from 1280px and in a popover below that. */
export function MarkingGuide() {
  const steps = [
    { n: 1, title: 'Code checks', body: 'Rules like length, tone and the right action' },
    { n: 2, title: 'AI judge', body: `Scores each reply from 1 to ${JUDGE_MAX}, with a note` },
  ];
  return (
    <div>
      <ul className="divide-y divide-site-ink/10">
        {steps.map((s) => (
          <li key={s.n} className="flex items-start gap-3 py-3 first:pt-0">
            <span aria-hidden="true" className="mt-px grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-site-sand text-[13px] font-medium leading-none text-site-ink2">{s.n}</span>
            <div className="min-w-0">
              <div className="text-[15px] font-semibold leading-[22px] text-site-ink2">{s.title}</div>
              <p className="text-[14px] leading-5 text-site-ink/60">{s.body}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-2.5 border-t border-site-ink/10 pt-3 text-[14px] leading-5 text-site-ink2">
        <span aria-hidden="true" className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-site-mint text-emerald-700"><Check className="h-3.5 w-3.5" strokeWidth={2.5} /></span>
        A case passes when every code check passes.
      </p>
    </div>
  );
}

export function HowItsMarkedCard({ className }: { className?: string }) {
  return (
    <Panel aria-label="How it’s marked" className={cn('p-5 sm:p-6', className)}>
      <h2 className="font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2">How it’s marked</h2>
      <div className="mt-4"><MarkingGuide /></div>
    </Panel>
  );
}

function HowPopover({ className }: { className?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-site-ink/70 transition-colors hover:bg-site-ink2/[.06] hover:text-site-ink2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25', className)}>
          How it’s marked <Info className="h-4 w-4" aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="site-shadow-block z-[70] w-[320px] max-w-[calc(100vw-24px)] rounded-2xl bg-white p-5 ring-1 ring-black/[.04]">
          <MarkingGuide />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function ReportCard({ grades, counts, onPick }: { grades: Grade[]; counts: Counts; onPick: (caseId: string) => void }) {
  const { avg, judged } = avgJudge(grades);
  return (
    <Panel aria-label="Report summary" className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-display text-[28px] font-normal leading-[1.15] tracking-[-0.02em] text-site-ink2 sm:text-[30px] min-[1440px]:text-[36px]"><Sentence c={counts} /></h2>
        <HowPopover className="-mr-1.5 -mt-0.5 hidden sm:inline-flex xl:hidden" />
      </div>
      <p className="mt-1 text-[13px] leading-4 text-site-ink/60">How the AI’s replies scored on the test set</p>
      <HowPopover className="-ml-3 mt-1 sm:hidden" />

      <div className="mt-5"><ResultStrip grades={grades} counts={counts} onPick={onPick} /></div>

      <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-[1fr_1fr_1fr_1.35fr] lg:gap-x-0 lg:[&>*]:border-l lg:[&>*]:border-site-ink/10 lg:[&>*]:pl-5 lg:[&>*]:pr-3 lg:[&>:first-child]:border-l-0 lg:[&>:first-child]:pl-0 lg:[&>:last-child]:pr-0">
        <Stat label="Passed" value={counts.passed} caption="Code checks and judge" dot={SEG.passed} />
        <Stat label="Failed" value={counts.failed} caption="Did not meet a check" dot={SEG.failed} />
        <Stat label="Errors" value={counts.errors} caption="Couldn’t finish" dot={SEG.error} />
        <div className="flex flex-wrap items-stretch justify-between gap-x-3 gap-y-2">
          <Stat label="Avg judge score" value={avg === null ? '—' : `${avg.toFixed(1)} / ${JUDGE_MAX}`} caption={avg === null ? 'Judge didn’t run' : `${judged} judged`} />
          {avg !== null && <ScoreSpread grades={grades} className="self-end" />}
        </div>
      </div>
    </Panel>
  );
}
