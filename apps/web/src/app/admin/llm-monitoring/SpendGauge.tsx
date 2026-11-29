'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { formatInt, formatMoney } from '@/lib/format';
import { cn } from '@/lib/cn';
import { GAUGE_MAX, gauge } from './selectors';
import type { Resource, TodaySpend } from './useLlmMonitor';
import type { AIAlertThresholds } from './types';
import { BlockError, HEALTH_COLOR, Panel, Skeleton } from './ui';

// The dial is drawn in a 220×116 box: a semicircle centred at (110, 106), radius 96, 12px stroke. The amount sits inside the
// arc, centred on it, and "of $10.00 daily budget" sits on the arc's base line.
const W = 220, H = 116, CX = 110, CY = 106, R = 96, STROKE = 12;
const point = (f: number, r = R) => { const a = Math.PI * (1 - f); return [CX + r * Math.cos(a), CY - r * Math.sin(a)] as const; };
/** An arc along the semicircle from fraction `a` to `b` (0 = left end, 1 = right end). */
const arc = (a: number, b: number) => { const [x1, y1] = point(a), [x2, y2] = point(b); return `M${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)}`; };
const GAP = 0.012;
const ZONES = [
  { from: 0, to: 0.7 / GAUGE_MAX, color: HEALTH_COLOR.great },
  { from: 0.7 / GAUGE_MAX, to: 1 / GAUGE_MAX, color: HEALTH_COLOR.ok },
  { from: 1 / GAUGE_MAX, to: 1, color: HEALTH_COLOR.bad },
];
const NEEDLE = { from: R - 8, to: R - 28 }; // a short stroke just inside the arc, pointing at its centre; it never reaches the amount

/** Today's spend against the daily budget: three soft zones (up to 70%, 70–100%, over) and a short ink needle. */
export function SpendGauge({ today, thresholds, onRetry, className }: { today: Resource<TodaySpend>; thresholds: Resource<AIAlertThresholds>; onRetry: () => void; className?: string }) {
  if (today.status === 'loading' || thresholds.status === 'loading') return <Skeleton className={cn('min-h-[190px]', className)} />;
  if (today.status === 'error' || thresholds.status === 'error') {
    return <BlockError what="today’s spend" error={(today.status === 'error' ? today.error : (thresholds as { error: Error }).error)} onRetry={onRetry} className={className} />;
  }
  const { spendUsd, calls, approx, unpricedCalls } = today.data;
  const budget = thresholds.data.dailySpendBudgetUsd ?? 0;
  const hasBudget = budget > 0;
  const g = gauge(spendUsd, budget);
  const money = formatMoney(spendUsd, { approx });
  const used = Math.round(g.ratio * 100);
  const label = hasBudget
    ? `Today’s spend ${money} of ${formatMoney(budget)} daily budget, ${used}% used${g.zone === 'over' ? ', over budget' : ''}`
    : `Today’s spend ${money}. No daily budget is set.`;
  const note = [hasBudget && g.zone !== 'ok' ? (g.zone === 'over' ? 'Over budget today.' : `${used}% of today’s budget used.`) : null, `${formatInt(calls)} calls today.`, unpricedCalls > 0 ? `${formatInt(unpricedCalls)} unpriced.` : null].filter(Boolean).join(' ');
  const link = (
    <Link href="/admin/settings" className="inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-semibold text-site-ink2 underline decoration-site-ink/30 underline-offset-[6px] transition-colors hover:decoration-site-ink min-[1440px]:text-[15px]">
      {hasBudget ? 'Change budget' : 'Set in Settings'} <ArrowRight className="h-4 w-4" />
    </Link>
  );

  return (
    <Panel className={cn('flex flex-col px-5 py-4', className)}>
      <h2 className="font-display text-[22px] font-normal leading-7 tracking-[-0.01em] text-site-ink2 xl:text-[24px]">Today’s spend</h2>
      {/* Phones: the dial centred with the link under it. From 768px: the dial on the left, a hairline, and the link beside it, centred on the dial. */}
      <div className="my-auto flex flex-col items-center gap-2 md:flex-row md:gap-4 lg:max-xl:gap-3">
        <Dial hasBudget={hasBudget} needle={g.needle} label={label} money={money} budget={budget} />
        <div className="flex flex-col items-center gap-1 text-center md:min-w-0 md:flex-1 md:items-start md:justify-center md:self-stretch md:border-l md:border-[var(--border-default)] md:pl-4 md:text-left lg:max-xl:pl-3">
          {link}
          <p className="text-[12px] leading-4 text-site-ink/60">{note}</p>
        </div>
      </div>
    </Panel>
  );
}

function Dial({ hasBudget, needle, label, money, budget }: { hasBudget: boolean; needle: number; label: string; money: string; budget: number }) {
  // The needle starts at the left end and swings to its place (a CSS transition, off under reduced motion).
  const [shown, setShown] = useState(0);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(needle)); return () => cancelAnimationFrame(id); }, [needle]);
  const [ex1, ey1] = point(0), [ex2, ey2] = point(1);
  return (
    // Width steps with the card: 168px in the narrow right column, 208px from 1440px up; everything inside scales with it.
    <div role="img" aria-label={label} className="relative shrink-0 [--k:.764] lg:max-xl:[--k:.727] min-[1440px]:[--k:.945]" style={{ width: `calc(${W}px * var(--k))`, height: `calc(${H + 14}px * var(--k))` }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute left-0 top-0 h-auto w-full overflow-visible" aria-hidden="true">
        {hasBudget ? (
          <>
            {ZONES.map((z, i) => <path key={i} d={arc(z.from + (i ? GAP : 0), z.to - (i < 2 ? GAP : 0))} fill="none" strokeWidth={STROKE} stroke={z.color} />)}
            {/* Round ends, only on the two outer ends of the arc. */}
            <circle cx={ex1} cy={ey1} r={STROKE / 2} fill={ZONES[0]!.color} />
            <circle cx={ex2} cy={ey2} r={STROKE / 2} fill={ZONES[2]!.color} />
            <g style={{ transform: `rotate(${shown * 180}deg)`, transformOrigin: `${CX}px ${CY}px`, transition: 'transform .9s cubic-bezier(.2,.9,.1,1)' }} className="motion-reduce:!transition-none">
              <line x1={CX - NEEDLE.from} y1={CY} x2={CX - NEEDLE.to} y2={CY} stroke="#030302" strokeWidth={4.5} strokeLinecap="round" />
            </g>
          </>
        ) : (
          <>
            <path d={arc(0, 1)} fill="none" strokeWidth={STROKE} stroke="rgba(3,3,2,.1)" />
            <circle cx={ex1} cy={ey1} r={STROKE / 2} fill="rgba(3,3,2,.1)" />
            <circle cx={ex2} cy={ey2} r={STROKE / 2} fill="rgba(3,3,2,.1)" />
          </>
        )}
      </svg>
      {/* The amount is centred on the arc and sits above its base line; the caption sits on the base line. */}
      <div className="absolute inset-x-0 text-center" style={{ top: `calc(${CY - 36}px * var(--k))` }}>
        <span className="block font-bold leading-none tracking-[-0.02em] text-site-ink2 tabular-nums" style={{ fontSize: 'calc(31px * var(--k))' }}>{money}</span>
      </div>
      <div className="absolute inset-x-0 whitespace-nowrap text-center font-medium text-site-ink/65" style={{ top: `calc(${CY + 12}px * var(--k))`, fontSize: 'max(12px, calc(15px * var(--k)))', lineHeight: 1.2 }}>
        {hasBudget ? `of ${formatMoney(budget)} daily budget` : 'No budget set'}
      </div>
    </div>
  );
}
