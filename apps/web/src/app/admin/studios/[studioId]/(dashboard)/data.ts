// What the business dashboard loads (server only). Every source is fetched at most once per render, on its own, and comes
// back as ok / refused / failed, so each card can say what happened to it. A source the user's role can't open isn't fetched.

import { unstable_rethrow } from 'next/navigation';
import { serverFetch } from '@/lib/auth';
import type { Range } from '@/lib/dateRange';
import { todayYmd } from '@/lib/datetime';
import type { AnalyticsSummary, Campaign, DailyAnalyticsPoint, Lead, LeadStatus } from '@/lib/types';
import { HERO_COUNTS_FOLLOW_RANGE, type Loaded } from './logic';

export interface LeadStats { total: number; byStatus: Partial<Record<LeadStatus, number>> }
type Summary = Partial<AnalyticsSummary>;

const once = <T,>(run: () => Promise<T>) => { let p: Promise<T> | undefined; return () => (p ??= run()); };

async function load<T>(allowed: boolean, run: () => Promise<T>): Promise<Loaded<T>> {
  if (!allowed) return { state: 'denied' };
  try {
    return { state: 'ok', data: await run() };
  } catch (e) {
    unstable_rethrow(e); // a 401 redirect to /login must not be swallowed
    return { state: e instanceof Error && /\b403\b/.test(e.message) ? 'denied' : 'error' };
  }
}

/** A count the API must actually send: a missing field is a failure, never a made-up 0. */
function count(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('The count is missing from the response');
  return v;
}

/**
 * `now` is the visitor's wall clock. `leads` / `inbox`: whether their role includes that section.
 * `broken` (demo mode only, ?demo=error) fails the analytics calls, to show the per-card error state.
 */
export function dashboardSources(studioId: string, range: Range, now: Date, { leads, inbox }: { leads: boolean; inbox: boolean }, broken = false) {
  const base = `/api/v1/studios/${studioId}`;
  const analytics = <T,>(path: string, from: string, to: string): Promise<T> =>
    broken ? Promise.reject(new Error('API analytics: 500')) : serverFetch<T>(`${base}/analytics${path}?startDate=${from}&endDate=${to}`);

  const summary = once(() => analytics<Summary>('', range.from, range.to));
  const today = todayYmd(now);
  const heroSummary = HERO_COUNTS_FOLLOW_RANGE ? summary : once(() => analytics<Summary>('', today, today));

  return {
    unanswered: () => load(inbox, async () => count((await heroSummary()).unrespondedMessages)),
    followups: () => load(leads, async () => count((await heroSummary()).followupsRequired)),
    reminders: () => load(leads, async () => count((await serverFetch<{ total?: number }>(`${base}/leads?reminderDue=true&limit=1`)).total)),
    journeySummary: () => load(leads, async () => { const s = await summary(); count(s.totalLeads); return s; }),
    sourcesSummary: once(() => load(leads, summary)),
    stats: () => load(leads, () => serverFetch<Partial<LeadStats>>(`${base}/leads/stats`)),
    daily: () => load(leads, async () => (await analytics<{ points?: DailyAnalyticsPoint[] }>('/daily', range.from, range.to)).points),
    recent: () => load(leads, async () => (await serverFetch<{ leads?: Lead[] }>(`${base}/leads?limit=5`)).leads ?? []),
    campaigns: () => load(true, async () => (await serverFetch<{ campaigns?: Campaign[] }>(`${base}/campaigns`)).campaigns ?? []),
  };
}
export type Sources = ReturnType<typeof dashboardSources>;
