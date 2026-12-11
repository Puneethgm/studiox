import { cache } from 'react';
import { serverFetch } from '@/lib/auth';
import type { KPIDashboard, KPIPeriod, Me, Studio } from '@/lib/types';

export const getKPIDashboard = cache((studioId: string, period: KPIPeriod) =>
  serverFetch<KPIDashboard>(`/api/v1/studios/${studioId}/kpi-dashboard?period=${period}`));

// An explicit startDate/endDate wins over period server-side — used for
// the "Custom" date range option alongside the Day/Week/Month/Quarter/Year tabs.
export const getKPIDashboardCustomRange = cache((studioId: string, startDate: string, endDate: string) =>
  serverFetch<KPIDashboard>(`/api/v1/studios/${studioId}/kpi-dashboard?startDate=${startDate}&endDate=${endDate}`));

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A valid, non-backwards custom range from raw ?startDate=&endDate=, or null if either is missing/malformed/backwards. */
export function parseCustomRange(startDate: string | undefined, endDate: string | undefined): { startDate: string; endDate: string } | null {
  if (!startDate || !endDate || !YMD_RE.test(startDate) || !YMD_RE.test(endDate)) return null;
  return startDate <= endDate ? { startDate, endDate } : null;
}

// Same studio-fetch pattern the dashboard home page uses — super admins
// read any studio via the admin endpoint; a studio user reads their own.
export const getKPIStudio = cache((me: Me, studioId: string) =>
  serverFetch<Studio>(me.role === 'super_admin' ? `/api/v1/admin/studios/${studioId}` : `/api/v1/me/studios/${studioId}`));

export function parsePeriod(raw: string | undefined): KPIPeriod {
  const valid: KPIPeriod[] = ['day', 'week', 'month', 'quarter', 'year'];
  return (valid as string[]).includes(raw ?? '') ? (raw as KPIPeriod) : 'week';
}

export function formatPercent(rate: number) {
  return `${Math.round(rate * 100)}%`;
}

/** "Dec 4 – Dec 10, 2026" (or one date, when start/end fall on the same day). */
export function formatPeriodRange(startIso: string, endIso: string) {
  const start = new Date(startIso);
  const inclusiveEnd = new Date(new Date(endIso).getTime() - 1);
  // Bounds are computed in UTC (design.md's "Calendar periods ... all in
  // UTC" decision) — format in UTC too, not the server's local timezone,
  // or a time near UTC midnight renders as the wrong calendar day
  // wherever the server happens to run (e.g. SGT is UTC+8).
  const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  return dayKey(start) === dayKey(inclusiveEnd) ? fmt(start) : `${fmt(start)} – ${fmt(inclusiveEnd)}`;
}
