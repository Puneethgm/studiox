// Pure logic for the business dashboard (no React, no fetching). Self-check: logic.check.ts.

import type { BrandName } from '@/components/site/BrandLogo';
import type { Range } from '@/lib/dateRange';
import type { Campaign, CampaignAnalytics, DailyAnalyticsPoint, PlatformAnalytics } from '@/lib/types';
import { humanizeSource } from '@/app/admin/leads/data';

const NUMBER = new Intl.NumberFormat('en-GB');
export const fmt = (n: number) => NUMBER.format(n);
export const num = (v?: number | null) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** API rates are fractions (0–1); tolerate a percentage just in case. */
export const pct = (v?: number) => Math.round(num(v) <= 1 ? num(v) * 100 : num(v));

/** One data source: loaded, refused (no permission, or a 403) or failed. Each card handles its own. */
export type Loaded<T> = { state: 'ok'; data: T } | { state: 'denied' } | { state: 'error' };

/**
 * Do the "Unanswered chats" and "Follow-ups due" counts follow the date range? The Go API isn't in this repo, so it is
 * unconfirmed (BACKEND-NEEDS.md). We send the range and say so under the number: if the API ignores the dates, the number
 * is still right and only the caption is too narrow. ponytail: if they turn out to be snapshots, set this to false, which
 * asks for today only and drops the caption.
 */
export const HERO_COUNTS_FOLLOW_RANGE = true;

/** "today", "in the last 30 days", or the custom range's own label. */
export function periodWords(r: Pick<Range, 'key' | 'label'>): string {
  if (r.key === 'today') return 'today';
  return r.key === 'custom' ? r.label : `in the ${r.label.toLowerCase()}`;
}

/** The Leads page's own period filter for this range, so a link lands on the same leads a number counted. */
export const leadsPeriod = (r: Pick<Range, 'from' | 'to'>) => ({ duration: 'custom', startDate: r.from, endDate: r.to });

export function leadsHref(studioId: string, query: Record<string, string> = {}): string {
  const q = new URLSearchParams(query).toString();
  return `/admin/studios/${studioId}/leads${q ? `?${q}` : ''}`;
}

/** True when every count we were able to load is 0. A failed one, or none at all, is never "all clear". */
export function allClear(counts: Loaded<number>[]): boolean {
  const known = counts.filter((c): c is { state: 'ok'; data: number } => c.state === 'ok');
  return known.length > 0 && !counts.some((c) => c.state === 'error') && known.every((c) => c.data === 0);
}

/** The journey card's headline, in two parts: the sentence, and the words at its end that are set in pink italic. */
export function headline(leads: number, members: number): { text: string; accent: string } {
  return { text: `${fmt(leads)} ${leads === 1 ? 'lead' : 'leads'} came in. ${fmt(members)} became`, accent: members === 1 ? 'a member.' : 'members.' };
}

const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function dailyPoints(raw: unknown) {
  const points = list<DailyAnalyticsPoint>(raw)
    .filter((p) => !Number.isNaN(Date.parse(p.date)))
    .map((p) => ({ date: p.date.slice(0, 10), leads: num(p.connectedLeads), conversions: num(p.convertedLeads), messages: num(p.outboundMessagesSent) }));
  return { points, empty: points.every((p) => !p.leads && !p.conversions && !p.messages) };
}

export function sourceRows(raw: unknown) {
  const rows = list<PlatformAnalytics>(raw).filter((p) => num(p.totalLeads) > 0).sort((a, b) => b.totalLeads - a.totalLeads);
  const most = rows[0]?.totalLeads ?? 1;
  return rows.map((p) => ({ source: p.platform ?? '', leads: p.totalLeads, rate: pct(p.conversionRate), share: p.totalLeads / most }));
}

export const TOP_CAMPAIGNS = 5;
export interface CampaignRow { id: string; name: string; leads: number; conversions?: number; rate?: number }
/** The period's best campaigns; when the period has none, the campaigns' all-time lead counts (and the card says so). */
export function campaignRows(period: unknown, campaigns: Campaign[]): { allTime: boolean; rows: CampaignRow[] } {
  const inPeriod = list<CampaignAnalytics>(period).filter((c) => num(c.totalLeads) > 0).sort((a, b) => b.totalLeads - a.totalLeads);
  if (inPeriod.length) {
    return { allTime: false, rows: inPeriod.slice(0, TOP_CAMPAIGNS).map((c) => ({ id: c.id, name: c.name, leads: c.totalLeads, conversions: num(c.convertedLeads), rate: pct(c.conversionRate) })) };
  }
  const rows = [...campaigns].sort((a, b) => num(b.leadCount) - num(a.leadCount)).slice(0, TOP_CAMPAIGNS).map((c) => ({ id: c.id, name: c.name, leads: num(c.leadCount) }));
  return { allTime: true, rows };
}

const LOGOS: Record<string, BrandName> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', whatsapp: 'WhatsApp', messenger: 'Messenger', telegram: 'Telegram', x: 'X', 'google-ads': 'Google Ads',
};
/** A lead source's readable name, and its official logo when we have one. */
export function sourceInfo(raw: string): { label: string; logo?: BrandName } {
  const key = (raw ?? '').trim().toLowerCase();
  return { label: humanizeSource(key) || 'Unknown source', logo: LOGOS[key] };
}

/** A lead's name for the list. A lead with no name (or the placeholder one) is an "Unknown visitor" with a "?" tile. */
export function recentName(name: string | undefined): { name: string; known: boolean } {
  const n = name?.trim() ?? '';
  return !n || n.toLowerCase() === 'unknown visitor' ? { name: 'Unknown visitor', known: false } : { name: n, known: true };
}

export const personName = (raw: string) => raw.charAt(0).toUpperCase() + raw.slice(1).replace(/_/g, ' ');
