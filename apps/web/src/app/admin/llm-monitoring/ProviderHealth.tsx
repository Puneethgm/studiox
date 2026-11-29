'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Line, LineChart, YAxis } from 'recharts';
import { formatDayMonth, todayYmd } from '@/lib/datetime';
import { formatInt, formatMoney, formatMs, formatRate } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { Range } from '@/lib/dateRange';
import { bucketLabel, health, isApprox, providerName, type Bucket, type ProviderRow } from './selectors';
import { HEALTH_COLOR, Panel, PanelTitle } from './ui';

// Provider / model · strip · success · latency (+ sparkline) · calls · cost. Which columns fit depends on the card's own
// width, so it is measured: "full" (740px+) has them all, "mid" drops calls and cost, "compact" also drops the sparkline.
// Calls and cost are also hidden at 1024–1279px, as specified. On phones each row is two lines (name + success, then the strip).
type Tier = 'full' | 'mid' | 'compact';
const COLS: Record<Tier, string> = {
  full: 'grid items-center gap-x-3 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[142px_minmax(0,1fr)_50px_124px_48px_62px] lg:max-xl:grid-cols-[142px_minmax(0,1fr)_50px_124px]',
  mid: 'grid items-center gap-x-3 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[142px_minmax(0,1fr)_50px_124px]',
  compact: 'grid items-center gap-x-3 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[140px_minmax(0,1fr)_46px_68px]',
};
const tierFor = (w: number): Tier => (w >= 700 ? 'full' : w >= 540 ? 'mid' : 'compact');

export function ProviderHealth({ providers, weekly, range, className }: { providers: ProviderRow[]; weekly: boolean; range: Range; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [tier, setTier] = useState<Tier>('compact');
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setTier(tierFor(e.contentRect.width)));
    ro.observe(el);
    setTier(tierFor(el.clientWidth));
    return () => ro.disconnect();
  }, [providers.length]);
  const cols = COLS[tier], full = tier === 'full', spark = tier !== 'compact';
  const unit = weekly ? 'weekly' : 'daily';
  const n = providers[0]?.items.length ?? 0;
  const endLabel = range.to === todayYmd() ? 'Today' : formatDayMonth(range.to);
  return (
    <Panel className={cn('px-5 py-4', className)}>
      <PanelTitle sub={`Each bar is one ${weekly ? 'week' : 'day'} · colour = success rate`}>Provider health</PanelTitle>

      {providers.length === 0 ? (
        <p className="grid min-h-[140px] place-items-center text-[14px] text-site-ink/60">No AI usage in this period.</p>
      ) : (
        <div ref={host} role="table" aria-label="Provider health" className="mt-2">
          <div role="row" className={cn(cols, 'hidden h-8 text-[13px] font-medium text-site-ink/65 md:grid xl:text-[14px]')}>
            <span role="columnheader">Provider / model</span>
            <span role="columnheader">{n}-{weekly ? 'week' : 'day'} success ({unit})</span>
            <span role="columnheader" className="text-right">Success</span>
            <span role="columnheader">Latency</span>
            {full && <span role="columnheader" className="hidden text-right md:block lg:max-xl:hidden">Calls</span>}
            {full && <span role="columnheader" className="hidden text-right md:block lg:max-xl:hidden">Cost</span>}
          </div>
          {providers.map((p) => <Row key={p.provider} p={p} cols={cols} full={full} spark={spark} />)}
          <div className={cn(cols, 'hidden text-[12px] text-site-ink/60 md:grid xl:text-[13px]')} aria-hidden="true">
            <span />
            <span className="flex justify-between">
              <span>{formatDayMonth(providers[0]!.items[0]!.from)}</span>
              <span>{endLabel}</span>
            </span>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Row({ p, cols, full, spark }: { p: ProviderRow; cols: string; full: boolean; spark: boolean }) {
  const main = p.models[0]?.model ?? '';
  const more = p.models.length - 1;
  const sparkline = p.items.map((b) => ({ v: b.avgLatencyMs }));
  const num = 'text-[14px] font-medium tabular-nums text-site-ink2 xl:text-[15px]';
  return (
    <div role="row" id={`provider-${p.provider}`} className={cn(cols, 'min-h-[56px] scroll-mt-28 gap-y-2 rounded-[10px] border-t border-[var(--border-default)] py-2 target:bg-site-paper')}>
      <div role="cell" className="min-w-0">
        <div className="truncate text-[16px] font-semibold leading-5 text-site-ink2 xl:text-[17px]">{providerName(p.provider)}</div>
        <div className="truncate font-mono text-[12px] leading-4 text-site-ink/60" title={p.models.map((m) => m.model).join(', ')}>{main}{more > 0 && ` +${more}`}</div>
      </div>
      <div role="cell" className="max-md:order-last max-md:col-span-2 md:col-auto"><StatusStrip items={p.items} label={`${providerName(p.provider)} success rate by ${p.weekly ? 'week' : 'day'}`} /></div>
      <div role="cell" className="text-right text-[16px] font-bold tabular-nums text-site-ink2 xl:text-[17px]">{formatRate(p.success, p.calls)}</div>
      <div role="cell" className="hidden items-center gap-2 md:flex">
        <span className={cn(num, 'shrink-0', spark ? 'w-[60px]' : 'w-full text-right')}>{formatMs(p.avgLatencyMs)}</span>
        {spark && (
          <LineChart width={54} height={26} data={sparkline} margin={{ top: 3, right: 2, bottom: 3, left: 2 }}>
            <YAxis hide domain={['dataMin', 'dataMax']} />
            <Line type="monotone" dataKey="v" stroke="rgba(3,3,2,.62)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls strokeLinecap="round" />
          </LineChart>
        )}
      </div>
      {full && <div role="cell" className={cn(num, 'hidden text-right md:block lg:max-xl:hidden')}>{formatInt(p.calls)}</div>}
      {full && <div role="cell" className={cn(num, 'hidden text-right md:block lg:max-xl:hidden')}>{formatMoney(p.cost.usd, { approx: isApprox(p.cost) })}</div>}
    </div>
  );
}

/**
 * One bar per day (or week). Colour = success rate (green 99%+, yellow 90–99%, rose below, grey for no calls).
 * Hover or focus a bar for the numbers; ←/→ move along the strip, Home/End jump to the ends.
 */
function StatusStrip({ items, label }: { items: Bucket[]; label: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState(items.length - 1); // the one bar in the tab order: today
  const [tip, setTip] = useState<{ i: number; left: number } | null>(null);

  const show = (i: number) => {
    const el = refs.current[i], host = box.current;
    if (!el || !host) return;
    const a = el.getBoundingClientRect(), b = host.getBoundingClientRect();
    setTip({ i, left: a.left - b.left + a.width / 2 });
  };
  const focusBar = (i: number) => { const k = Math.max(0, Math.min(items.length - 1, i)); setTab(k); refs.current[k]?.focus(); };
  function onKeyDown(e: React.KeyboardEvent, i: number) {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    focusBar(next);
  }
  const text = (b: Bucket) => b.calls
    ? `${bucketLabel(b)} · ${formatRate(b.success, b.calls)} success · ${formatMs(b.avgLatencyMs)} · ${formatInt(b.calls)} calls`
    : `${bucketLabel(b)} · no calls`;

  return (
    <div ref={box} className="relative">
      <div role="group" aria-label={label} className="flex h-7 items-center gap-[2px]" onPointerLeave={() => setTip(null)}>
        {items.map((b, i) => (
          <button key={b.key} ref={(el) => { refs.current[i] = el; }} type="button" aria-label={text(b)}
            tabIndex={i === tab ? 0 : -1}
            onFocus={() => { setTab(i); show(i); }} onBlur={() => setTip(null)} onPointerEnter={() => show(i)} onKeyDown={(e) => onKeyDown(e, i)}
            className="h-7 min-w-[2px] max-w-[9px] flex-1 rounded-[3px] outline-none ring-1 ring-black/[0.04] transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-site-ink max-sm:max-w-[4px]"
            style={{ background: HEALTH_COLOR[health(b.success, b.calls)] }} />
        ))}
      </div>
      {tip && items[tip.i] && (
        <div role="tooltip" style={{ left: tip.left }} className="pointer-events-none absolute bottom-full z-30 mb-2 w-max max-w-[300px] -translate-x-1/2 rounded-[10px] bg-site-ink px-3 py-1.5 text-[12px] leading-[17px] text-white shadow-card-hover">
          {text(items[tip.i]!)}
        </div>
      )}
    </div>
  );
}
