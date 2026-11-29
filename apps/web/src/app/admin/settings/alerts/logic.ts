// Alerts & budget: the threshold fields, the plain-language note, today's spend and the history's wording
// (check: `npx tsx src/app/admin/settings/alerts/logic.check.ts`).
import { totals } from '../../llm-monitoring/selectors';
import type { LLMStat } from '../../llm-monitoring/types';

export interface Thresholds { failureRatePct?: number; failureRateWindowMinutes?: number; dailySpendBudgetUsd?: number }
/** What the three fields hold, as typed. */
export type Values = { pct: string; mins: string; budget: string };

const text = (n: unknown, decimals?: number) => (typeof n === 'number' && Number.isFinite(n) ? (decimals === undefined ? String(n) : n.toFixed(decimals)) : '');
export const toValues = (t: Thresholds | null): Values => ({ pct: text(t?.failureRatePct), mins: text(t?.failureRateWindowMinutes), budget: text(t?.dailySpendBudgetUsd, 2) });

const number = (s: string) => (/^\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : NaN); // NaN: not a plain number of 0 or more

/** One message per field, or null. A value the API never sent fails too, so the field says what to enter. */
export function fieldErrors(v: Values): Record<keyof Values, string | null> {
  const pct = number(v.pct), mins = number(v.mins);
  return {
    pct: pct >= 0 && pct <= 100 ? null : 'Enter a number from 0 to 100',
    mins: Number.isInteger(mins) && mins >= 1 ? null : 'Use at least 1 minute',
    budget: /^\d+(\.\d{1,2})?$/.test(v.budget.trim()) ? null : 'Enter an amount like 10 or 10.50',
  };
}

/** What a save sends. Only call it when `fieldErrors` found nothing. */
export const toThresholds = (v: Values) => ({ failureRatePct: Number(v.pct), failureRateWindowMinutes: Number(v.mins), dailySpendBudgetUsd: Number(v.budget) });

/** "10" and "10.00" are the same value: only a different amount counts as a change. */
export function isDirty(saved: Values, v: Values): boolean {
  const same = (a: string, b: string) => a === b || number(a) === number(b);
  return !(same(saved.pct, v.pct) && same(saved.mins, v.mins) && same(saved.budget, v.budget));
}

export const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** The sentence under the tiles, rebuilt as the fields are typed; a part that isn't a value yet shows "…". */
export function noteSentence(v: Values): string {
  const e = fieldErrors(v);
  const mins = e.mins ? '… minutes' : `${Number(v.mins)} ${Number(v.mins) === 1 ? 'minute' : 'minutes'}`;
  return `Alerts fire when more than ${e.pct ? '…' : Number(v.pct)}% of AI calls fail within ${mins}, or a day’s spend passes ${e.budget ? '$…' : money(Number(v.budget))}.`;
}

export interface Spend { usd: number; approx: boolean }
/**
 * Today's spend, worked out as the LLM monitor does (GET /api/v1/admin/llm-stats for the day). `null` when it isn't known:
 * the reply isn't stats, or there were calls today and the API priced none of them.
 */
export function spendOf(reply: unknown, day: string): Spend | null {
  const stats = (reply as { stats?: unknown } | null)?.stats;
  if (!Array.isArray(stats)) return null;
  const t = totals((stats as LLMStat[]).filter((r) => r.date === day));
  if (t.calls > 0 && t.cost.unpricedCalls >= t.calls) return null;
  return { usd: t.cost.usd, approx: t.cost.estimatedUsd > 0 };
}

/** How full the spend bar is (0–1), and whether the day is over the budget. */
export function budgetMeter(spend: number, budget: number): { ratio: number; over: boolean } {
  return { ratio: budget > 0 ? Math.min(spend / budget, 1) : spend > 0 ? 1 : 0, over: spend > budget };
}

/** How long an alert stayed open: "40 min", "3 h", "1 h 20 min", "3 days". Empty when the times make no sense. */
export function durationText(from: string, to: string): string {
  const mins = Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
  if (!Number.isFinite(mins) || mins < 0) return '';
  if (mins < 1) return 'under a minute';
  if (mins < 60) return `${mins} min`;
  if (mins < 48 * 60) return mins % 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins / 60} h`;
  return `${Math.round(mins / 1440)} days`;
}

export type AlertStatus = 'open' | 'resolved' | 'all';
/** The filter the URL asks for; otherwise Open when something is open, else All. */
export const statusFrom = (asked: string | null | undefined, openCount: number): AlertStatus =>
  asked === 'open' || asked === 'resolved' || asked === 'all' ? asked : openCount > 0 ? 'open' : 'all';

export const EMPTY_TEXT: Record<AlertStatus, string> = {
  open: 'No open alerts.',
  resolved: 'No resolved alerts.',
  all: 'No alerts. Everything is within your thresholds.',
};
