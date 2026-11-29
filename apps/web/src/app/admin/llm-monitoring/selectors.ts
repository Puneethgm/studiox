// Pure selectors for the LLM monitor: everything the blocks show is derived here from the raw rows, once per range.
// Latency is always request-weighted: sum(latency x calls) / sum(calls), never an average of averages.

import { formatDayMonth, parseDay } from '@/lib/datetime';
import { formatInt } from '@/lib/format';
import { ymd, type Range } from '@/lib/dateRange';
import type { AIAlert, AIAlertThresholds, LLMStat, LLMStudioStat } from './types';

/* ───────── cost ───────── */

export interface Cost {
  /** Sum of the amounts we know. */
  usd: number;
  /** Part of `usd` the API marked as estimated. */
  estimatedUsd: number;
  /** Calls whose cost the API didn't price (missing, or 0 under its "not priced" convention). Not in `usd`. */
  unpricedCalls: number;
}
const ZERO_COST: Cost = { usd: 0, estimatedUsd: 0, unpricedCalls: 0 };

type CostRow = Pick<LLMStat, 'count' | 'tokensIn' | 'tokensOut' | 'costUsd' | 'costEstimated'>;

/** One row's cost: unpriced when `costUsd` is missing, or 0 although the row has calls and tokens. */
export function rowCost(r: CostRow): { usd: number; estimated: boolean; unpriced: boolean } {
  const missing = typeof r.costUsd !== 'number' || !Number.isFinite(r.costUsd);
  const unpriced = missing || (r.costUsd === 0 && r.count > 0 && r.tokensIn + r.tokensOut > 0);
  return { usd: unpriced ? 0 : (r.costUsd as number), estimated: !unpriced && r.costEstimated === true, unpriced };
}

export function addCost(c: Cost, r: CostRow): Cost {
  const x = rowCost(r);
  return { usd: c.usd + x.usd, estimatedUsd: c.estimatedUsd + (x.estimated ? x.usd : 0), unpricedCalls: c.unpricedCalls + (x.unpriced ? r.count : 0) };
}
/** True when any part of the amount is estimated: the page prefixes it with "~". */
export const isApprox = (c: Cost) => c.estimatedUsd > 0;

/* ───────── totals ───────── */

export interface Totals { calls: number; success: number; failed: number; avgLatencyMs: number; tokensIn: number; tokensOut: number; cost: Cost }

export function totals(rows: Pick<LLMStat, 'count' | 'successCount' | 'avgLatencyMs' | 'tokensIn' | 'tokensOut' | 'costUsd' | 'costEstimated'>[]): Totals {
  let calls = 0, success = 0, weighted = 0, tokensIn = 0, tokensOut = 0, cost = ZERO_COST;
  for (const r of rows) {
    calls += r.count; success += r.successCount; weighted += r.avgLatencyMs * r.count;
    tokensIn += r.tokensIn; tokensOut += r.tokensOut; cost = addCost(cost, r);
  }
  return { calls, success, failed: calls - success, avgLatencyMs: calls ? weighted / calls : 0, tokensIn, tokensOut, cost };
}

/* ───────── per-day strips ───────── */

export interface Bucket { key: string; from: string; to: string; calls: number; success: number; avgLatencyMs: number | null }
export const BUCKET_WEEKS_OVER_DAYS = 45;

/** Every calendar day of the range, oldest first. */
export function dayKeys(range: Pick<Range, 'from' | 'to'>): string[] {
  const out: string[] = [];
  const end = parseDay(range.to);
  for (let d = parseDay(range.from); d <= end && out.length < 800; d.setDate(d.getDate() + 1)) out.push(ymd(d));
  return out;
}

/** One bucket per day, or per week when the range is longer than 45 days. */
export function buckets(rows: LLMStat[], range: Pick<Range, 'from' | 'to'>): { items: Bucket[]; weekly: boolean } {
  const keys = dayKeys(range);
  const weekly = keys.length > BUCKET_WEEKS_OVER_DAYS;
  const size = weekly ? 7 : 1;
  const byDay = new Map<string, { calls: number; success: number; weighted: number }>();
  for (const r of rows) {
    const a = byDay.get(r.date) ?? { calls: 0, success: 0, weighted: 0 };
    a.calls += r.count; a.success += r.successCount; a.weighted += r.avgLatencyMs * r.count;
    byDay.set(r.date, a);
  }
  const items: Bucket[] = [];
  for (let i = 0; i < keys.length; i += size) {
    const days = keys.slice(i, i + size);
    let calls = 0, success = 0, weighted = 0;
    for (const k of days) { const a = byDay.get(k); if (a) { calls += a.calls; success += a.success; weighted += a.weighted; } }
    items.push({ key: days[0]!, from: days[0]!, to: days[days.length - 1]!, calls, success, avgLatencyMs: calls ? weighted / calls : null });
  }
  return { items, weekly };
}

/** "20 Nov" for a day, "16–22 Nov" for a week bucket. */
export function bucketLabel(b: Bucket): string {
  return b.from === b.to ? formatDayMonth(b.from) : `${formatDayMonth(b.from)} – ${formatDayMonth(b.to)}`;
}

export type Health = 'great' | 'ok' | 'bad' | 'empty';
/** Strip colour from a success rate: >= 99% great, 90–99% ok, below 90% bad, no calls empty. */
export function health(success: number, calls: number): Health {
  if (!calls) return 'empty';
  const r = success / calls;
  return r >= 0.99 ? 'great' : r >= 0.9 ? 'ok' : 'bad';
}

/* ───────── providers ───────── */

export interface ProviderRow extends Totals {
  provider: string;
  /** Most-used model first. */
  models: { model: string; calls: number }[];
  items: Bucket[];
  weekly: boolean;
}

export function providerRows(rows: LLMStat[], range: Pick<Range, 'from' | 'to'>): ProviderRow[] {
  const groups = new Map<string, LLMStat[]>();
  for (const r of rows) groups.set(r.provider, [...(groups.get(r.provider) ?? []), r]);
  return [...groups.entries()]
    .map(([provider, list]) => {
      const models = new Map<string, number>();
      for (const r of list) models.set(r.model, (models.get(r.model) ?? 0) + r.count);
      const { items, weekly } = buckets(list, range);
      return { provider, ...totals(list), models: [...models].map(([model, calls]) => ({ model, calls })).sort((a, b) => b.calls - a.calls), items, weekly };
    })
    .sort((a, b) => b.calls - a.calls);
}

/* ───────── businesses ───────── */

export interface BusinessRow extends Totals {
  /** `null` for usage with no business (the platform itself). */
  studioId: string | null;
  name: string;
  /** Share of all business cost, 0–1. */
  share: number;
  breakdown: (Totals & { provider: string; model: string })[];
}

export function businessRows(rows: LLMStudioStat[]): BusinessRow[] {
  const groups = new Map<string, LLMStudioStat[]>();
  for (const r of rows) groups.set(r.studioId ?? 'platform', [...(groups.get(r.studioId ?? 'platform') ?? []), r]);
  const list = [...groups.values()].map((g) => ({
    studioId: g[0]!.studioId ?? null,
    name: g[0]!.studioName || 'Platform',
    ...totals(g),
    breakdown: g.map((r) => ({ provider: r.provider, model: r.model, ...totals([r]) })).sort((a, b) => b.calls - a.calls),
  }));
  const total = list.reduce((n, b) => n + b.cost.usd, 0);
  return list.map((b) => ({ ...b, share: total > 0 ? b.cost.usd / total : 0 }));
}

export type SortKey = 'name' | 'calls' | 'success' | 'latency' | 'tokens' | 'cost';
const val: Record<Exclude<SortKey, 'name'>, (b: BusinessRow) => number> = {
  calls: (b) => b.calls,
  success: (b) => (b.calls ? b.success / b.calls : -1),
  latency: (b) => b.avgLatencyMs,
  tokens: (b) => b.tokensIn + b.tokensOut,
  cost: (b) => b.cost.usd,
};
export function sortBusinesses(rows: BusinessRow[], key: SortKey, dir: 'asc' | 'desc'): BusinessRow[] {
  const m = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => (key === 'name' ? a.name.localeCompare(b.name) * m : (val[key](a) - val[key](b)) * m || a.name.localeCompare(b.name)));
}

/** Rows for the daily log: newest day first, then busiest provider. */
export function logRows(rows: LLMStat[]): LLMStat[] {
  return [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.count - a.count);
}

/* ───────── alerts ───────── */

export const isOpen = (a: AIAlert) => !a.resolvedAt;
/** Open alerts first, each group newest first. */
export function sortAlerts(alerts: AIAlert[]): AIAlert[] {
  return [...alerts].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export const providerName = (p: string) => (p ? p.charAt(0).toUpperCase() + p.slice(1) : 'Unknown');

export function alertTitle(a: AIAlert): string {
  const d = a.detail ?? {};
  if (a.kind === 'provider_failure_rate') return `${providerName(d.provider ?? '')} failure rate ${d.failureRatePct != null ? `${Math.round(d.failureRatePct)}%` : 'high'}`;
  if (a.kind === 'daily_spend') return d.spendUsd != null && d.budgetUsd != null ? `Daily spend ${money(d.spendUsd)} over ${money(d.budgetUsd)} budget` : 'Daily spend over budget';
  return a.kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
const money = (n: number) => `$${Number.isInteger(n) ? formatInt(n) : n.toFixed(2)}`;

/** "Alert at 10% failures over 15 min · $10 a day", or "" when no threshold is known. */
export function thresholdsLine(t: AIAlertThresholds | null | undefined): string {
  if (!t) return '';
  const parts: string[] = [];
  if (t.failureRatePct) parts.push(`Alert at ${t.failureRatePct}% failures${t.failureRateWindowMinutes ? ` over ${t.failureRateWindowMinutes} min` : ''}`);
  if (t.dailySpendBudgetUsd) parts.push(`${money(t.dailySpendBudgetUsd)} a day`);
  return parts.join(' · ');
}

/* ───────── spend gauge ───────── */

export const GAUGE_MAX = 1.1; // the arc spans 0–110% of the budget; the needle stops at its end
export interface Gauge { ratio: number; /** 0–1 along the arc */ needle: number; zone: 'ok' | 'near' | 'over' }
/** Today's spend against the daily budget: zones at 70% and 100% of the budget, the needle capped at 110%. */
export function gauge(spendUsd: number, budgetUsd: number): Gauge {
  const ratio = budgetUsd > 0 ? spendUsd / budgetUsd : 0;
  return { ratio, needle: Math.min(ratio, GAUGE_MAX) / GAUGE_MAX, zone: ratio > 1 ? 'over' : ratio >= 0.7 ? 'near' : 'ok' };
}
