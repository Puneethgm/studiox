import { cache } from 'react';
import { serverFetch } from '@/lib/auth';
import type { AnalyticsSummary, Campaign, DailyAnalyticsPoint, Lead, LeadStatus, Studio } from '@/lib/types';

export * from './range';
export interface LeadStats { total: number; byStatus: Partial<Record<LeadStatus, number>> }

// Server data for /admin/analytics.
const base = (studioId?: string) => (studioId ? `/api/v1/studios/${studioId}` : '/api/v1/admin');
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

// One request per endpoint per render, shared by the blocks that need it (React `cache`).
export const getStudios = cache(async () => list<Studio>((await serverFetch<{ studios: Studio[] }>('/api/v1/admin/studios')).studios));
export const getSummary = cache((studioId: string | undefined, from: string, to: string) =>
  serverFetch<Partial<AnalyticsSummary>>(`${base(studioId)}/analytics?startDate=${from}&endDate=${to}`));
export const getDaily = cache(async (studioId: string | undefined, from: string, to: string) =>
  list<DailyAnalyticsPoint>((await serverFetch<{ points: DailyAnalyticsPoint[] }>(`${base(studioId)}/analytics/daily?startDate=${from}&endDate=${to}`)).points));
export const getStats = cache((studioId: string | undefined) => serverFetch<Partial<LeadStats>>(`${base(studioId)}/leads/stats`));
export const getReminders = cache(async (studioId: string | undefined) =>
  (await serverFetch<{ total?: number }>(`${base(studioId)}/leads?reminderDue=true&limit=1`)).total ?? 0);
export const getCampaigns = cache(async (studioId: string | undefined) =>
  list<Campaign>((await serverFetch<{ campaigns: Campaign[] }>(`${base(studioId)}/campaigns`)).campaigns));
export const getRecentLeads = cache(async (studioId: string) =>
  list<Lead>((await serverFetch<{ leads: Lead[] }>(`${base(studioId)}/leads?limit=5`)).leads));

/** Where a stage / filter links: the global leads list, or the business's own. */
export function leadsHref(studioId: string | undefined, query: string) {
  return studioId ? `/admin/studios/${studioId}/leads${query ? `?${query}` : ''}` : `/admin/leads${query ? `?${query}` : ''}`;
}
