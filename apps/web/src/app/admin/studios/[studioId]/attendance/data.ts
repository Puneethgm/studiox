// Pure logic for a business's Attendance page (no React): the view in the URL (search, regular filter, sort, page), the
// "regular customer" rule, plan period and visits text, "last synced" words, the CSV and the page-at-a-time loader.
// Shared by the server page (page-range redirect), the client view and the export. Self-check: data.check.ts.

import { formatDate, formatDayMonth } from '@/lib/datetime';
import type { GlofoxAttendanceRow } from '@/lib/types';
import { lastPage as lastPageOf, parsePage, withPage } from '@/app/admin/campaigns/data';

export { parsePage, withPage };

export const PAGE_SIZE = 50;
/** Up to this many customers are loaded once and searched, filtered and sorted in the browser; above it the page falls back to server paging. */
export const MAX_CLIENT = 500;
/** The most rows the export will fetch in the paged fallback. */
export const EXPORT_MAX = 5000;
/** How many leads the page reads to find the ones that match a customer (see page.tsx). */
export const LEAD_SCAN_MAX = 2000;

export const lastPage = (total: number) => lastPageOf(total, PAGE_SIZE);

export interface AttendanceResp {
  members?: GlofoxAttendanceRow[];
  total?: number;
  qualifyingThreshold?: number;
  qualifyingCount?: number;
  lastSyncedAt?: string | null;
}

// ───────── The view in the URL ─────────

export type Show = 'all' | 'regular' | 'not';
export type SortKey = 'visits' | 'customer' | 'period';
export interface Sort { key: SortKey; dir: 'asc' | 'desc' }
export interface View { q: string; show: Show; sort: Sort }

export const SHOW_OPTIONS: { value: Show; label: string }[] = [
  { value: 'all', label: 'All customers' },
  { value: 'regular', label: 'Regular' },
  { value: 'not', label: 'Not yet regular' },
];

export const DEFAULT_SORT: Sort = { key: 'visits', dir: 'desc' };
const DEFAULT_DIR: Record<SortKey, Sort['dir']> = { visits: 'desc', customer: 'asc', period: 'asc' };

type Params = Record<string, string | undefined>;

/** `?q=`, `?show=regular|not` and `?sort=visits|customer|period` ("-" in front = high to low). Anything else is the default. */
export function parseView(p: Params): View {
  const m = /^(-?)(visits|customer|period)$/.exec(p.sort ?? '');
  return {
    q: (p.q ?? '').trim(),
    show: p.show === 'regular' || p.show === 'not' ? p.show : 'all',
    sort: m ? { key: m[2] as SortKey, dir: m[1] ? 'desc' : 'asc' } : DEFAULT_SORT,
  };
}

export const isFiltering = (v: Pick<View, 'q' | 'show'>) => !!v.q || v.show !== 'all';

const sortParam = (s: Sort) => (s.dir === 'desc' ? '-' : '') + s.key;

/** What a click on a column header writes to `?sort=`: the other direction on the same column, its usual direction on another. null = remove the param (the default). */
export function nextSort(current: Sort, key: SortKey): string | null {
  const dir = current.key === key ? (current.dir === 'asc' ? 'desc' : 'asc') : DEFAULT_DIR[key];
  return key === DEFAULT_SORT.key && dir === DEFAULT_SORT.dir ? null : sortParam({ key, dir });
}

// ───────── Rows ─────────

/** The name, or "Glofox #{id}" when Glofox has none. */
export const customerName = (r: GlofoxAttendanceRow) => r.name?.trim() || `Glofox #${r.glofoxUserId}`;

/** A regular customer has reached the threshold this plan period. A threshold below 1 means none is set, so nobody is regular. */
export const isRegular = (r: GlofoxAttendanceRow, threshold: number) => threshold >= 1 && r.classesAttended >= threshold;

const time = (s: string | null | undefined) => { const t = s ? Date.parse(s) : NaN; return Number.isNaN(t) ? null : t; };

/** "14 of 20" when the plan has a limit, otherwise "14". */
export const visitsText = (r: GlofoxAttendanceRow) => (r.planLimit > 0 ? `${r.classesAttended} of ${r.planLimit}` : String(r.classesAttended));

/** "2 Oct 2026 – ongoing", "2 Oct – 2 Nov 2026" (same year) or "No active plan". */
export function periodText(r: GlofoxAttendanceRow): string {
  const start = time(r.planStart);
  if (start === null) return 'No active plan';
  const end = time(r.planEnd);
  if (end === null) return `${formatDate(r.planStart!)} – ongoing`;
  return `${new Date(start).getFullYear() === new Date(end).getFullYear() ? formatDayMonth(r.planStart!) : formatDate(r.planStart!)} – ${formatDate(r.planEnd!)}`;
}

export function sortRows(rows: GlofoxAttendanceRow[], s: Sort): GlofoxAttendanceRow[] {
  const sign = s.dir === 'asc' ? 1 : -1;
  const byName = (a: GlofoxAttendanceRow, b: GlofoxAttendanceRow) => customerName(a).localeCompare(customerName(b), 'en', { sensitivity: 'base' });
  return [...rows].sort((a, b) => {
    if (s.key === 'period') {
      const x = time(a.planStart), y = time(b.planStart);
      if (x === null || y === null) return (x === y ? 0 : x === null ? 1 : -1) || byName(a, b); // no plan: last, whichever way it is sorted
      return sign * (x - y) || byName(a, b);
    }
    return sign * (s.key === 'visits' ? a.classesAttended - b.classesAttended : byName(a, b)) || byName(a, b);
  });
}

/** The rows for this view: the search (name, phone, email or Glofox id), the regular filter, then the sort. */
export function applyView(rows: GlofoxAttendanceRow[], v: View, threshold: number): GlofoxAttendanceRow[] {
  const needle = v.q.toLowerCase();
  const kept = rows.filter((r) =>
    (v.show === 'all' || (v.show === 'regular') === isRegular(r, threshold)) &&
    (!needle || [r.name, r.phone, r.email, r.glofoxUserId].some((x) => x?.toLowerCase().includes(needle))));
  return sortRows(kept, v.sort);
}

// ───────── Last synced ─────────

/** "just now", "42 min ago", "3 hours ago", "2 days ago". */
export function syncedAgo(iso: string, now = Date.now()): string {
  const t = time(iso);
  if (t === null) return '—';
  const min = Math.max(0, Math.floor((now - t) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}

// ───────── CSV ─────────

/** One CSV cell: quoted when needed, and a leading = + - @ is defused so a customer's name can't become a spreadsheet formula. */
const cell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const day = (s: string | null) => { const t = time(s); return t === null ? '' : new Date(t).toISOString().slice(0, 10); };

export function membersToCsv(rows: GlofoxAttendanceRow[], threshold: number): string {
  const out: unknown[][] = [['Customer', 'Glofox ID', 'Phone', 'Email', 'Plan', 'Plan start', 'Plan end', 'Visits', 'Visit limit', 'Regular']];
  for (const r of rows) {
    out.push([customerName(r), r.glofoxUserId, r.phone ?? '', r.email ?? '', r.planName ?? '', day(r.planStart), day(r.planEnd), r.classesAttended, r.planLimit > 0 ? r.planLimit : '', isRegular(r, threshold) ? 'Yes' : 'No']);
  }
  return out.map((r) => r.map(cell).join(',')).join('\n');
}

// ───────── Loading ─────────

/**
 * Keeps asking for more rows (the API may cap `limit` below what is asked) until it has `total`, or `cap`, or the API stops
 * giving rows. `have` is what is already in hand, starting at offset 0.
 */
export async function collect(get: (limit: number, offset: number) => Promise<AttendanceResp>, have: GlofoxAttendanceRow[], total: number, cap: number) {
  const all = [...have];
  while (all.length < Math.min(total, cap)) {
    const more = (await get(MAX_CLIENT, all.length)).members ?? [];
    if (!more.length) break;
    all.push(...more);
  }
  return all;
}

/** The HTTP status an API failure carries: a real `serverFetch` error says "API /path: 404", the demo's errors also have `.status`. */
export function statusOf(e: unknown): number | null {
  const s = (e as { status?: unknown })?.status;
  if (typeof s === 'number') return s;
  const m = e instanceof Error ? /:\s*([45]\d\d)\s*$/.exec(e.message) : null;
  return m ? Number(m[1]) : null;
}
