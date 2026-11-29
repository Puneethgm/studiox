'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { todayYmd } from '@/lib/datetime';
import type { Range } from '@/lib/dateRange';
import { businessRows, logRows, providerRows, totals, type BusinessRow, type ProviderRow, type Totals } from './selectors';
import type { AIAlert, AIAlertThresholds, LLMStat, LLMStats } from './types';

export type Resource<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

/** A 401 is handled by `api()` (it navigates to login); a pending 2FA enrolment goes to its setup page. */
function leavesPage(e: unknown): boolean {
  if (!(e instanceof ApiError)) return false;
  if (e.status === 401) return true;
  if (e.status === 403 && e.code === 'totp_enrollment_required') {
    window.location.href = '/admin/2fa-setup';
    return true;
  }
  return false;
}

/** Loads on mount and whenever `key` changes (ignoring stale answers); `retry` runs it again. */
function useResource<T>(load: () => Promise<T>, key: string): [Resource<T>, () => void] {
  const [state, setState] = useState<Resource<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    loadRef.current().then(
      (data) => { if (live) setState({ status: 'ready', data }); },
      (e: unknown) => {
        if (!live || leavesPage(e)) return;
        setState({ status: 'error', error: e instanceof Error ? e : new Error(String(e)) });
      },
    );
    return () => { live = false; };
  }, [key, attempt]);
  return [state, useCallback(() => setAttempt((n) => n + 1), [])];
}

const asList = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const statsUrl = (from: string, to: string) => `/api/v1/admin/llm-stats?from=${from}&to=${to}`;

export interface Derived { totals: Totals; providers: ProviderRow[]; weekly: boolean; businesses: BusinessRow[]; logs: LLMStat[] }
export interface TodaySpend { calls: number; spendUsd: number; approx: boolean; unpricedCalls: number }

/**
 * Everything the LLM monitor shows. The range's stats are fetched once and every figure is derived from them (memoised);
 * today's spend, the alerts and the thresholds load separately, so any one of them can fail on its own.
 */
export function useLlmMonitor(range: Pick<Range, 'from' | 'to'>) {
  const rangeKey = `${range.from}_${range.to}`;
  const [statsRes, retryStats] = useResource<LLMStats>(async () => {
    const r = await api<Partial<LLMStats>>(statsUrl(range.from, range.to));
    return { stats: asList<LLMStat>(r?.stats), studioStats: asList(r?.studioStats) };
  }, rangeKey);

  // Not tied to the range: the gauge is always "today" in the viewer's own time zone.
  const [todayRes, retryToday] = useResource<TodaySpend>(async () => {
    const day = todayYmd();
    const r = await api<Partial<LLMStats>>(statsUrl(day, day));
    const t = totals(asList<LLMStat>(r?.stats).filter((x) => x.date === day));
    return { calls: t.calls, spendUsd: t.cost.usd, approx: t.cost.estimatedUsd > 0, unpricedCalls: t.cost.unpricedCalls };
  }, 'today');

  const [alertsRes, retryAlerts] = useResource<AIAlert[]>(async () => asList<AIAlert>((await api<{ alerts?: AIAlert[] }>('/api/v1/admin/ai-providers/alerts'))?.alerts), 'alerts');
  const [thresholdsRes, retryThresholds] = useResource<AIAlertThresholds>(async () => (await api<AIAlertThresholds>('/api/v1/admin/ai-providers/alert-thresholds')) ?? {}, 'thresholds');

  const { from, to } = range;
  const stats = useMemo<Resource<Derived>>(() => {
    if (statsRes.status !== 'ready') return statsRes;
    const { stats: rows, studioStats } = statsRes.data;
    const providers = providerRows(rows, { from, to });
    return { status: 'ready', data: { totals: totals(rows), providers, weekly: providers[0]?.weekly ?? false, businesses: businessRows(studioStats), logs: logRows(rows) } };
  }, [statsRes, from, to]);

  const retryGauge = useCallback(() => { retryToday(); retryThresholds(); }, [retryToday, retryThresholds]);
  return { stats, today: todayRes, alerts: alertsRes, thresholds: thresholdsRes, retry: { stats: retryStats, gauge: retryGauge, alerts: retryAlerts } };
}
