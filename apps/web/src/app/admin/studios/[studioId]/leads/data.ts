// Pure logic for a business's Leads page (no React): the platform page's filters plus tag / reminder-due / sort, the five flags,
// the page-local sort and the CSV. Shared by the server page (API query, page-range redirect), the client view and the export
// action. The platform page's own logic is in src/app/admin/leads/data.ts (reused here).

import { LEAD_STATUS_LABELS, type Lead, type LeadStatus } from '@/lib/types';
import { apiQuery, fmtDate, humanizeSource, leadName, parseFilters, STATUS_TABS, type Filters, type Flag } from '@/app/admin/leads/data';

export { PAGE_SIZE, STATUS_TABS, lastPage, parsePage, withPage, fmtDate, humanizeSource, leadName } from '@/app/admin/leads/data';

// ───────── Sorting ─────────

export type SortKey = 'name' | 'status' | 'attempts' | 'created';
export interface Sort { key: SortKey; dir: 'asc' | 'desc' }

/** Does the leads API take a `sort` param? Not documented, so the table sorts the 25 rows of the current page in the
 * browser and says so ("Sorted on this page only"). Flip to true once the backend confirms `sort=name|-name|status|…`. */
export const SORT_ON_SERVER = false;

const DEFAULT_DIR: Record<SortKey, Sort['dir']> = { name: 'asc', status: 'asc', attempts: 'desc', created: 'desc' };
/** The server's own order: newest first. */
export const DEFAULT_SORT: Sort = { key: 'created', dir: 'desc' };

/** `?sort=name` (A→Z) or `?sort=-name` (Z→A). Anything else is no sort (the server's order). */
export function parseSort(raw?: string): Sort | null {
  const m = /^(-?)(name|status|attempts|created)$/.exec(raw ?? '');
  return m ? { key: m[2] as SortKey, dir: m[1] ? 'desc' : 'asc' } : null;
}
export const sortParam = (s: Sort) => (s.dir === 'desc' ? '-' : '') + s.key;

/** What a click on a column header writes to `?sort=`: the other direction on the same column, the column's usual direction on another. null = remove the param. */
export function nextSort(current: Sort | null, key: SortKey): string | null {
  const now = current ?? DEFAULT_SORT;
  const dir = now.key === key ? (now.dir === 'asc' ? 'desc' : 'asc') : DEFAULT_DIR[key];
  return key === DEFAULT_SORT.key && dir === DEFAULT_SORT.dir ? null : sortParam({ key, dir });
}

const STATUS_RANK = Object.fromEntries(STATUS_TABS.filter((t) => t.key).map((t, i) => [t.key, i])) as Record<LeadStatus, number>;
const time = (l: Lead) => { const t = Date.parse(l.createdAt); return Number.isNaN(t) ? -Infinity : t; };

/** The rows of one page in this order (the current page only: see SORT_ON_SERVER). Ties fall back to newest first. */
export function sortLeads(leads: Lead[], s: Sort | null): Lead[] {
  if (!s) return leads;
  const sign = s.dir === 'asc' ? 1 : -1;
  const by: Record<SortKey, (a: Lead, b: Lead) => number> = {
    name: (a, b) => leadName(a).localeCompare(leadName(b), 'en', { sensitivity: 'base' }),
    status: (a, b) => (STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99),
    attempts: (a, b) => (a.contactAttempts ?? 0) - (b.contactAttempts ?? 0),
    created: (a, b) => time(a) - time(b),
  };
  return [...leads].sort((a, b) => sign * by[s.key](a, b) || time(b) - time(a));
}

// ───────── Filters ─────────

type Params = Record<string, string | undefined>;
export interface BizFilters extends Filters {
  tag: string;
  reminderDue: boolean;        // the dashboard's "Reminders due" link (a chip)
  sort: Sort | null;
}

/** The platform page's filters (a business is the URL, so `studioId` is dropped) plus `tag`, `reminderDue` and `sort`. */
export function parseBizFilters(p: Params): BizFilters {
  return { ...parseFilters(p), studioId: '', tag: p.tag ?? '', reminderDue: p.reminderDue === 'true', sort: parseSort(p.sort) };
}

/** The filters as the API takes them. `withStatus: false` is for the stats call, so every tab can count its own status. */
export function filterQuery(f: BizFilters, withStatus = true): URLSearchParams {
  const q = apiQuery(f, withStatus);
  if (f.tag) q.set('tag', f.tag);
  if (f.reminderDue) q.set('reminderDue', 'true');
  return q;
}
/** The list call: the filters, plus `sort` once the API takes it. */
export function listQuery(f: BizFilters): URLSearchParams {
  const q = filterQuery(f);
  if (SORT_ON_SERVER && f.sort) q.set('sort', sortParam(f.sort));
  return q;
}
export const isBizFiltering = (f: BizFilters) => filterQuery(f).size > 0;

// ───────── Row facts ─────────

/** Up to five flags, in this order. The bell shows for any reminder (rose once it is overdue, grey while it is still ahead). */
export function bizFlags(l: Lead, now = Date.now()): Flag[] {
  const out: Flag[] = [];
  const at = l.reminderAt ? Date.parse(l.reminderAt) : NaN;
  if (!Number.isNaN(at)) out.push({ key: 'reminder', label: `Reminder ${fmtDate(l.reminderAt!, true)}`, overdue: at <= now });
  if (l.needsManualFollowup) out.push({ key: 'person', label: 'Needs a person' });
  if (l.hotLead) out.push({ key: 'hot', label: 'Hot lead' });
  if (l.trialPurchased) out.push({ key: 'trial', label: 'Trial bought' });
  if (l.dndEnabled) out.push({ key: 'dnd', label: 'Do not disturb' });
  return out;
}

export const MAX_TAGS = 2;
/** The tags shown under a name, and how many more there are (listed in a tooltip). */
export function splitTags(tags: string[] | undefined): { shown: string[]; more: string[] } {
  const all = (tags ?? []).filter((t) => t.trim());
  return { shown: all.slice(0, MAX_TAGS), more: all.slice(MAX_TAGS) };
}

// ───────── CSV (demo mode: the real API has its own /leads/export) ─────────

const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const yesNo = (b: boolean | undefined) => (b ? 'Yes' : 'No');
const iso = (s?: string) => (s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : '');

export function bizLeadsToCsv(leads: Lead[]): string {
  const rows = [['Name', 'Email', 'Phone', 'Campaign', 'Source', 'Tags', 'Status', 'Attempts', 'Last contacted', 'Hot', 'Needs a person', 'Reminder', 'Do not disturb', 'Owner', 'Created']];
  for (const l of leads) {
    rows.push([l.name?.trim() || l.phone?.trim() || '', l.email ?? '', l.phone ?? '', l.campaignName ?? '', humanizeSource(l.source ?? ''), (l.tags ?? []).join('; '),
      LEAD_STATUS_LABELS[l.status] ?? l.status, String(l.contactAttempts ?? 0), iso(l.lastContactedAt), yesNo(l.hotLead), yesNo(l.needsManualFollowup), iso(l.reminderAt), yesNo(l.dndEnabled), l.assignedTo ?? '', iso(l.createdAt)]);
  }
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}
