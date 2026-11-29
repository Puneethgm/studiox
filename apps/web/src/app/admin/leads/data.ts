// Pure logic shared by the platform-wide and per-business Leads pages (no React): filters in the URL, source labels,
// flags, dates and the CSV. Ported from web-developer-handoff/src/app/admin/leads/data.ts — PAGE_SIZE/paging helpers are
// inlined here (generic, not campaign-specific) instead of importing from an unported `../campaigns/data`.

import { LEAD_STATUSES, LEAD_STATUS_LABELS, type Lead, type LeadStatus } from '@/lib/types';

export const PAGE_SIZE = 25;
export const lastPage = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));
/** `?page=` as a positive integer, or null for anything invalid (goes to page 1). Undefined/'' means page 1. */
export function parsePage(raw?: string): number | null {
  if (!raw) return 1;
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}
/** The current search params with `page` set (or removed for page 1), as a `?...` string (or ''). */
export function withPage(sp: Record<string, string | undefined>, page: number): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (v && k !== 'page') q.set(k, v);
  if (page > 1) q.set('page', String(page));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export type Duration = '' | '1d' | '7d' | '15d' | '30d' | 'custom';
export const DURATIONS: { key: Exclude<Duration, 'custom' | ''>; label: string }[] = [
  { key: '1d', label: 'Today' }, { key: '7d', label: '7 days' }, { key: '15d', label: '15 days' }, { key: '30d', label: '30 days' },
];
export const EXPORT_MAX = 5000;

export interface Filters {
  status: LeadStatus | '';       // the status tab
  statuses: LeadStatus[];        // the dashboard's ?statuses=a,b (shown as a chip)
  maxAttempts?: number;          // the dashboard's "fewer than n attempts" (a chip)
  studioId: string;
  campaignId: string;
  source: string;
  duration: Duration;
  startDate: string;             // YYYY-MM-DD, custom period only
  endDate: string;
  needs: boolean;                // "Needs a person"
  search: string;
}

type Params = Record<string, string | undefined>;
const isYmd = (s?: string) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  return !Number.isNaN(d.getTime()) && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === s; // rejects 2026-02-31
};

/** Reads and validates the URL. Anything unknown or malformed is dropped (a custom period needs both dates, start ≤ end). */
export function parseFilters(p: Params): Filters {
  const known = (v?: string): v is LeadStatus => !!v && (LEAD_STATUSES as string[]).includes(v);
  const range = isYmd(p.startDate) && isYmd(p.endDate) && p.startDate! <= p.endDate!;
  const dur = (['1d', '7d', '15d', '30d'] as string[]).includes(p.duration ?? '') ? (p.duration as Duration) : range && (p.duration === 'custom' || !p.duration) ? 'custom' : '';
  return {
    status: known(p.status) ? p.status : '',
    statuses: (p.statuses ?? '').split(',').filter(known).filter((s, i, a) => a.indexOf(s) === i),
    maxAttempts: /^\d{1,4}$/.test(p.maxAttempts ?? '') ? Number(p.maxAttempts) : undefined,
    studioId: p.studioId ?? '',
    campaignId: p.campaignId ?? '',
    source: p.source ?? '',
    duration: dur,
    startDate: dur === 'custom' ? p.startDate! : '',
    endDate: dur === 'custom' ? p.endDate! : '',
    needs: p.needsManualFollowup === 'true',
    search: (p.search ?? '').trim(),
  };
}

/** The leads API's query for these filters. `withStatus: false` is for the stats call, so every tab can count its own status. */
export function apiQuery(f: Filters, withStatus = true): URLSearchParams {
  const q = new URLSearchParams();
  if (withStatus && f.status) q.set('status', f.status);
  if (withStatus && f.statuses.length) q.set('statuses', f.statuses.join(','));
  if (f.maxAttempts !== undefined) q.set('maxAttempts', String(f.maxAttempts));
  if (f.studioId) q.set('studioId', f.studioId);
  if (f.campaignId) q.set('campaignId', f.campaignId);
  if (f.source) q.set('source', f.source);
  if (f.duration) q.set('duration', f.duration);
  if (f.duration === 'custom') { q.set('startDate', f.startDate); q.set('endDate', f.endDate); }
  if (f.needs) q.set('needsManualFollowup', 'true');
  if (f.search) q.set('search', f.search);
  return q;
}

export const isFiltering = (f: Filters) => apiQuery(f).size > 0;

// ───────── Sources ─────────
const SOURCE_LABEL: Record<string, string> = { 'google-ads': 'Google Ads', 'walk-in': 'Walk-in', tiktok: 'TikTok', whatsapp: 'WhatsApp', x: 'X' };
/** "google-ads" → "Google Ads", "walk-in" → "Walk-in", "instagram" → "Instagram", anything else → Capitalised Words. */
export function humanizeSource(raw: string): string {
  const key = raw.trim().toLowerCase();
  if (!key) return '';
  return SOURCE_LABEL[key] ?? key.split(/[\s_-]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
}
/** The official 16px logos we have (never recoloured); every other source gets a lucide icon in the view. */
export const SOURCE_LOGO: Record<string, string> = {
  instagram: '/assets/logos/instagram.svg', facebook: '/assets/logos/facebook.svg', tiktok: '/assets/logos/tiktok.svg', whatsapp: '/assets/logos/whatsapp.svg',
};
export const sourceLogo = (raw: string) => SOURCE_LOGO[raw.trim().toLowerCase()];

// ───────── Status pills (22px, soft) ─────────
export const STATUS_PILL: Record<LeadStatus, string> = {
  new: 'bg-site-sky text-site-ink2',
  contacted: 'bg-site-ink/[.07] text-site-ink2',
  trial_booked: 'bg-site-butter text-site-ink2',
  member: 'bg-site-mint text-site-ink2',
  paused: 'bg-white text-site-ink2 ring-1 ring-inset ring-site-ink/25',
  dropped: 'bg-site-ink/[.07] text-site-ink/70',
};
export const STATUS_TABS: { key: LeadStatus | ''; label: string }[] = [
  { key: '', label: 'All' }, ...(['new', 'contacted', 'trial_booked', 'member', 'paused', 'dropped'] as LeadStatus[]).map((k) => ({ key: k, label: LEAD_STATUS_LABELS[k] })),
];

// ───────── Row facts ─────────
export const leadName = (l: Lead) => l.name?.trim() || l.phone?.trim() || 'Unknown visitor';
export const leadBusiness = (l: Lead) => l.studioName?.trim() || 'Unknown business';

export interface Flag { key: 'hot' | 'person' | 'reminder' | 'dnd' | 'trial'; label: string; overdue?: boolean } // 'trial' is only used by the business Leads page
/** Up to four flags. The reminder bell shows only when it is due within 24 hours (or overdue, which turns it rose). */
export function flagsOf(l: Lead, now = Date.now()): Flag[] {
  const out: Flag[] = [];
  if (l.hotLead) out.push({ key: 'hot', label: 'Hot lead' });
  if (l.needsManualFollowup) out.push({ key: 'person', label: 'Needs a person' });
  const at = l.reminderAt ? Date.parse(l.reminderAt) : NaN;
  if (!Number.isNaN(at) && at <= now + 86_400_000) out.push({ key: 'reminder', label: `Reminder ${fmtDate(l.reminderAt!, true)}`, overdue: at <= now });
  if (l.dndEnabled) out.push({ key: 'dnd', label: 'Do not disturb' });
  return out;
}

const LOCALE = 'en-GB';
/** "24 Nov, 14:32"; the year is added when it isn't the current one. Invalid or missing → "—". */
export function fmtDate(iso: string | undefined, withTime = true, now = new Date()): string {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(LOCALE, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}), ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
}

// ───────── CSV ─────────
const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const yesNo = (b: boolean | undefined) => (b ? 'Yes' : 'No');
const iso = (s?: string) => (s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : '');
export function leadsToCsv(leads: Lead[]): string {
  const rows = [['Name', 'Business', 'Email', 'Phone', 'Campaign', 'Source', 'Status', 'Attempts', 'Hot', 'Needs a person', 'Reminder', 'Do not disturb', 'Created', 'Last activity']];
  for (const l of leads) {
    rows.push([l.name?.trim() || l.phone?.trim() || '', leadBusiness(l), l.email ?? '', l.phone ?? '', l.campaignName ?? '', humanizeSource(l.source ?? ''), LEAD_STATUS_LABELS[l.status] ?? l.status, String(l.contactAttempts ?? 0), yesNo(l.hotLead), yesNo(l.needsManualFollowup), iso(l.reminderAt), yesNo(l.dndEnabled), iso(l.createdAt), iso(l.updatedAt)]);
  }
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}

// ───────── Overview (screen 12 v2): the status river, "Needs attention" and "Where leads come from" ─────────

/** The platform page's filters plus the two that only the overview sets. (The business page has its own: parseBizFilters.) */
export interface GlobalFilters extends Filters { hot: boolean; due: boolean }
export const parseGlobalFilters = (p: Params): GlobalFilters => ({ ...parseFilters(p), hot: p.hotLead === 'true', due: p.reminderDue === 'true' });

export function globalQuery(f: GlobalFilters, withStatus = true): URLSearchParams {
  const q = apiQuery(f, withStatus);
  if (f.hot) q.set('hotLead', 'true');
  if (f.due) q.set('reminderDue', 'true');
  return q;
}
export const isGlobalFiltering = (f: GlobalFilters) => globalQuery(f).size > 0;

/** The four stages in order; Paused and Dropped sit outside it. */
export const JOURNEY: LeadStatus[] = ['new', 'contacted', 'trial_booked', 'member'];
/** How many of a row's four journey dots are filled. 0 (no dots) for Paused and Dropped: the stage they reached isn't known. */
export const journeyStep = (s: LeadStatus) => JOURNEY.indexOf(s) + 1;

/** Members as a share of all leads: whole numbers, with one decimal only under 10%. Null when there are no leads. */
export function memberRate(members: number, total: number): string | null {
  if (total <= 0) return null;
  const pct = (members / total) * 100;
  return `${pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct)}%`;
}

/** The statuses the river shows as selected: the clicked one, else the dashboard's ?statuses=. */
export const pickedStatuses = (f: Pick<Filters, 'status' | 'statuses'>): LeadStatus[] => (f.status ? [f.status] : f.statuses);

/** What pressing a river button does to the URL ('' is "All"). Pressing a selected one takes it off. */
export function riverPatch(f: Pick<Filters, 'status' | 'statuses'>, key: LeadStatus | ''): Record<string, string | null> {
  if (!key) return { status: null, statuses: null };
  if (f.status === key) return { status: null };
  if (!f.status && f.statuses.includes(key)) return { statuses: f.statuses.filter((s) => s !== key).join(',') || null };
  return { status: key, statuses: null };
}

export type StatusCounts = { all: number } & Partial<Record<LeadStatus, number>>;
/**
 * Whether the stats call counted the same leads as the list: the selected statuses' counts must add up to the list's
 * total. If they don't, the stats call ignored a filter, and the river says its counts are for all time.
 */
export function statsMatchList(counts: StatusCounts, f: Pick<Filters, 'status' | 'statuses'>, listTotal: number): boolean {
  const picked = f.status && f.statuses.length && !f.statuses.includes(f.status) ? [] : pickedStatuses(f);
  const expected = f.status || f.statuses.length ? picked.reduce((n, s) => n + (counts[s] ?? 0), 0) : counts.all;
  return expected === listTotal;
}

export type AttentionKey = 'hot' | 'person' | 'due';
export const ATTENTION: { key: AttentionKey; param: 'hotLead' | 'needsManualFollowup' | 'reminderDue'; label: string }[] = [
  { key: 'hot', param: 'hotLead', label: 'Hot leads' },
  { key: 'person', param: 'needsManualFollowup', label: 'Needs a person' },
  { key: 'due', param: 'reminderDue', label: 'Reminders due' },
];
/**
 * One row at a time: pressing a row sets its filter and takes the other two off, so the list always matches the number
 * that was clicked (each count is taken with only its own flag). Pressing the selected row takes it off.
 */
export const attentionPatch = (param: (typeof ATTENTION)[number]['param'], on: boolean): Record<string, string | null> =>
  ({ ...Object.fromEntries(ATTENTION.map((a) => [a.param, null])), ...(on ? {} : { [param]: 'true' }) });
/** The current filters with the three attention filters off: what each row's count is measured against. */
export const attentionBaseQuery = (f: GlobalFilters) => globalQuery({ ...f, hot: false, needs: false, due: false });
export function attentionQuery(f: GlobalFilters, param: (typeof ATTENTION)[number]['param']): URLSearchParams {
  const q = attentionBaseQuery(f);
  q.set(param, 'true');
  return q;
}
/**
 * Did the API really filter? One that ignores the parameter answers with every lead. So the row is dropped when the
 * sample lead doesn't have the flag, or when a page or more of leads "all" have it.
 * ponytail: a heuristic for an undocumented API; once the backend confirms the three filters, delete it.
 */
export function attentionSupported(key: AttentionKey, count: number, base: number, sample: Lead | undefined, now = Date.now()): boolean {
  if (sample) {
    const has = key === 'hot' ? !!sample.hotLead : key === 'person' ? !!sample.needsManualFollowup : !!sample.reminderAt && Date.parse(sample.reminderAt) <= now + 60_000;
    if (!has) return false;
  }
  return count <= base && !(base >= PAGE_SIZE_GUARD && count === base);
}
const PAGE_SIZE_GUARD = 25;

const dayText = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** The dates to ask the analytics call for, to match the period filter. "All time" is a range wider than the product. */
export function sourceRange(f: Pick<Filters, 'duration' | 'startDate' | 'endDate'>, now: Date): { from: string; to: string } {
  if (f.duration === 'custom') return { from: f.startDate, to: f.endDate };
  const days = { '1d': 1, '7d': 7, '15d': 15, '30d': 30, '': 0, custom: 0 }[f.duration];
  const from = days ? dayText(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1))) : '2000-01-01';
  return { from, to: dayText(now) };
}

export interface SourceCount { source: string; count: number }
/** The five biggest sources (ties by name), how many more there are, and the biggest count for the bars. */
export function topSources(rows: SourceCount[], n = 5) {
  const sorted = rows.filter((r) => r.source.trim() && r.count > 0).sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));
  return { top: sorted.slice(0, n), more: Math.max(0, sorted.length - n), max: sorted[0]?.count ?? 0 };
}
