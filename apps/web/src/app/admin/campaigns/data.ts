// Pure logic for the Campaigns page (no React), shared by the server page (page-range redirect) and the client view.
// Self-check: data.check.ts.

import { inZone } from '@/lib/datetime';
import type { Campaign } from '@/lib/types';

export const PAGE_SIZE = 25;
/** Up to this many campaigns are fetched once and filtered in the browser; above it the page falls back to server paging without filters. */
export const MAX_CLIENT = 500;

export type StatusFilter = 'all' | 'active' | 'inactive';
export type SortKey = 'newest' | 'leads' | 'name';
export interface Filters { status: StatusFilter; business: string; q: string; sort: SortKey }

export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'newest', label: 'Newest' },
  { key: 'leads', label: 'Most leads' },
  { key: 'name', label: 'Name A–Z' },
];

type Params = Record<string, string | undefined>;

export function parseFilters(p: Params): Filters {
  return {
    status: p.status === 'active' || p.status === 'inactive' ? p.status : 'all',
    business: p.business ?? '',
    q: p.q ?? '',
    sort: p.sort === 'leads' || p.sort === 'name' ? p.sort : 'newest',
  };
}

/** A page is a whole number of at least 1. null = the value is invalid (absent counts as page 1). */
export function parsePage(raw: string | undefined): number | null {
  if (raw === undefined) return 1;
  return /^[1-9]\d{0,6}$/.test(raw) ? Number(raw) : null;
}

export const lastPage = (total: number, size = PAGE_SIZE) => Math.max(1, Math.ceil(total / size));

/** Business + search only: what the status tabs count. */
export function narrow(list: Campaign[], f: Pick<Filters, 'business' | 'q'>): Campaign[] {
  const needle = f.q.trim().toLowerCase();
  return list.filter((c) =>
    (!f.business || c.studioId === f.business) &&
    (!needle || c.name.toLowerCase().includes(needle) || c.slug.toLowerCase().includes(needle)));
}

const time = (c: Campaign) => { const t = Date.parse(c.createdAt); return Number.isNaN(t) ? -Infinity : t; };

export function sortCampaigns(list: Campaign[], sort: SortKey): Campaign[] {
  const newest = (a: Campaign, b: Campaign) => time(b) - time(a) || a.name.localeCompare(b.name);
  return [...list].sort(
    sort === 'name' ? (a, b) => a.name.localeCompare(b.name) || newest(a, b)
    : sort === 'leads' ? (a, b) => (b.leadCount ?? 0) - (a.leadCount ?? 0) || newest(a, b)
    : newest,
  );
}

export function applyFilters(list: Campaign[], f: Filters): Campaign[] {
  const rows = narrow(list, f).filter((c) => f.status === 'all' || (f.status === 'active') === c.active);
  return sortCampaigns(rows, f.sort);
}

export function statusCounts(list: Campaign[], f: Pick<Filters, 'business' | 'q'>) {
  const rows = narrow(list, f);
  const active = rows.filter((c) => c.active).length;
  return { all: rows.length, active, inactive: rows.length - active };
}

/** "{total} campaigns across {n} businesses · {active} active" pieces, from the full list. */
export function summarize(list: Campaign[]) {
  return { total: list.length, businesses: new Set(list.map((c) => c.studioId)).size, active: list.filter((c) => c.active).length };
}

export function businessOptions(list: Campaign[]): { id: string; label: string }[] {
  const names = new Map<string, string>();
  list.forEach((c) => { if (!names.has(c.studioId)) names.set(c.studioId, c.studioName?.trim() || 'Unknown business'); });
  return [...names].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
}

/** Leads bar width (0–100) against the highest count in the current filtered set. */
export const barPct = (leads: number, max: number) => (max > 0 ? Math.round((Math.min(leads, max) / max) * 100) : 0);

/** The URL's query string with `page` replaced (page 1 = no `page`), keeping the other params in order. */
export function withPage(params: Params, page: number): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (k !== 'page' && v !== undefined) q.set(k, v);
  if (page > 1) q.set('page', String(page));
  const s = q.toString();
  return s ? `?${s}` : '';
}

// ───────── Overview (screen 11 v2): summary tiles, "Leads by business" and the By business view ─────────

/** The page's filters plus the two its summary tiles set. (A business's own page uses plain Filters.) */
export interface OverviewFilters extends Filters { health: '' | 'no-leads'; created: '' | 'month' }
export const parseOverviewFilters = (p: Params): OverviewFilters => ({ ...parseFilters(p), health: p.health === 'no-leads' ? 'no-leads' : '', created: p.created === 'month' ? 'month' : '' });

export type View = 'list' | 'business';
export const parseView = (raw: string | undefined): View => (raw === 'business' ? 'business' : 'list');

/** "Now", and the viewer's time zone, fixed by the server so both renders agree on what "this month" is. */
export interface Clock { now: number; timeZone?: string }

const leadsOf = (c: Campaign) => c.leadCount ?? 0;
export const hasNoLeads = (c: Campaign) => c.active && leadsOf(c) === 0;

/** "2026-11" for a date, on the calendar of the viewer's time zone; '' for a bad date. */
export function monthKey(at: string | number, timeZone?: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const local = inZone(timeZone, d);
  return `${local.getFullYear()}-${local.getMonth() + 1}`;
}
export const isNewThisMonth = (c: Campaign, clock: Clock) => monthKey(c.createdAt, clock.timeZone) === monthKey(clock.now, clock.timeZone);

const WEEK = 7 * 86_400_000;
/** The quiet note under a row's status: an active campaign over a week old with no leads, or an inactive one that has some. */
export function healthNote(c: Campaign, now: number): 'no-leads' | 'still-has' | null {
  if (hasNoLeads(c)) return Date.parse(c.createdAt) < now - WEEK ? 'no-leads' : null;
  return !c.active && leadsOf(c) > 0 ? 'still-has' : null;
}

/** The rows the tiles' filters leave; the status tabs, business, search and sort then apply as before. */
export const overviewRows = (list: Campaign[], f: OverviewFilters, clock: Clock) =>
  list.filter((c) => (!f.health || hasNoLeads(c)) && (!f.created || isNewThisMonth(c, clock)));

export interface Business { id: string; name: string; leads: number; campaigns: number; active: number }
/** Every business that has campaigns, most leads first (ties and the ones with none go by name). */
export function rankBusinesses(list: Campaign[]): Business[] {
  const by = new Map<string, Business>();
  for (const c of list) {
    const b = by.get(c.studioId) ?? { id: c.studioId, name: c.studioName?.trim() || 'Unknown business', leads: 0, campaigns: 0, active: 0 };
    b.leads += leadsOf(c); b.campaigns += 1; b.active += c.active ? 1 : 0;
    by.set(c.studioId, b);
  }
  return [...by.values()].sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name));
}

export const BAR_SLOTS = 5;
/** The bar: the five businesses with the most leads, then everyone else with any, grouped as "others". */
export function barParts(ranked: Business[]) {
  const withLeads = ranked.filter((b) => b.leads > 0);
  const others = withLeads.slice(BAR_SLOTS);
  return { top: withLeads.slice(0, BAR_SLOTS), others, otherLeads: others.reduce((n, b) => n + b.leads, 0) };
}

export function overviewTotals(list: Campaign[], clock: Clock) {
  const active = list.filter((c) => c.active).length;
  return {
    total: list.length,
    active,
    activePct: list.length ? Math.round((active / list.length) * 100) : 0,
    leads: list.reduce((n, c) => n + leadsOf(c), 0),
    businessesWithLeads: rankBusinesses(list).filter((b) => b.leads > 0).length,
    noLeads: list.filter(hasNoLeads).length,
    newThisMonth: list.filter((c) => isNewThisMonth(c, clock)).length,
    month: inZone(clock.timeZone, new Date(clock.now)).toLocaleDateString('en-GB', { month: 'long' }),
  };
}

/** The By business view: the rows on show, grouped, in the order of the bar (all campaigns decide it, not the filtered ones). */
export function groupByBusiness(rows: Campaign[], ranked: Business[]) {
  return ranked.flatMap((b) => {
    const campaigns = rows.filter((c) => c.studioId === b.id);
    if (!campaigns.length) return [];
    return [{ id: b.id, name: b.name, campaigns, active: campaigns.filter((c) => c.active).length, leads: campaigns.reduce((n, c) => n + leadsOf(c), 0) }];
  });
}
