// Pure rules for the Birthdays page (spec 31): the types, URL state, counts, date-only maths and the calendar's matching of a
// birthday to "this year's message". No React, no Date in the viewer's zone: a date-only value ("2026-11-25") is never put through
// `new Date(string)`, which reads it as UTC midnight and shows it a day early west of UTC (spec problem 9). Self-check: logic.check.ts.

export type BirthdayApprovalStatus = 'pending' | 'approved' | 'rejected' | 'sent' | 'expired';

export interface BirthdayApproval {
  id: string;
  studioId: string;
  leadId: string;
  leadName?: string;
  leadPhone?: string;
  /** The birthday this message is for, a date-only "YYYY-MM-DD" in the business's time zone. */
  scheduledDate: string;
  messageBody: string;
  imageUrl?: string;
  status: BirthdayApprovalStatus;
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
}

export interface LeadBirthday {
  leadId: string;
  name: string;
  phone?: string;
  month: number; // 1-12
  day: number; // 1-31
  status: string;
}

export type View = 'queue' | 'calendar' | 'upcoming';
export type StatusFilter = BirthdayApprovalStatus | '';

export const STATUS_LABEL: Record<BirthdayApprovalStatus, string> = { pending: 'Pending', approved: 'Approved', sent: 'Sent', rejected: 'Rejected', expired: 'Expired' };
/** "All" is the empty string, as in the address (`?status=`), so today's links keep working. */
export const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'pending', label: 'Pending' }, { key: 'approved', label: 'Approved' }, { key: 'sent', label: 'Sent' },
  { key: 'rejected', label: 'Rejected' }, { key: 'expired', label: 'Expired' }, { key: '', label: 'All' },
];
export const PAGE_SIZE = 25;
export const UPCOMING_DAYS = 30;
export const UNKNOWN_NAME = 'Unknown visitor';

// ───────── URL state ─────────

export const parseView = (v: string | null | undefined): View => (v === 'calendar' || v === 'upcoming' ? v : 'queue');

/** Missing or unknown → Pending (today's behaviour); an empty `status=` is All. */
export function parseStatus(v: string | null | undefined): StatusFilter {
  if (v === null || v === undefined) return 'pending';
  if (v === '') return '';
  return (STATUS_TABS.some((t) => t.key === v) ? v : 'pending') as StatusFilter;
}

/** 1 when absent, null when it is not a whole number of 1 or more (the page then redirects to page 1). */
export function parsePage(v: string | null | undefined): number | null {
  if (v === null || v === undefined) return 1;
  return /^[1-9]\d{0,5}$/.test(v) ? Number(v) : null;
}
export const lastPage = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));

// ───────── Queue ─────────

export const displayName = (name?: string | null) => name?.trim() || UNKNOWN_NAME;
export const firstNameOf = (name?: string | null) => name?.trim().split(/\s+/)[0] ?? '';

/** One count per tab, from the single list of every approval. */
export function countByStatus(rows: BirthdayApproval[]): Record<StatusFilter, number> {
  const out: Record<StatusFilter, number> = { pending: 0, approved: 0, sent: 0, rejected: 0, expired: 0, '': rows.length };
  for (const r of rows) if (r.status in out) out[r.status]++;
  return out;
}

/** The rows of one tab. What is still to be sent reads soonest first; what is done reads newest first. */
export function rowsFor(rows: BirthdayApproval[], status: StatusFilter): BirthdayApproval[] {
  const upcoming = status === 'pending' || status === 'approved';
  const day = (r: BirthdayApproval) => dateOf(r.scheduledDate);
  return rows
    .filter((r) => !status || r.status === status)
    .sort((a, b) => (upcoming ? day(a).localeCompare(day(b)) : day(b).localeCompare(day(a))) || displayName(a.leadName).localeCompare(displayName(b.leadName), 'en', { sensitivity: 'base' }));
}

// ───────── Date-only maths (all UTC, so the viewer's zone never enters) ─────────

const DAY = 86_400_000;
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Monday first, like the other date pickers. */
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const pad2 = (n: number) => String(n).padStart(2, '0');
export const ymdOf = (y: number, m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`;
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

/** The "YYYY-MM-DD" at the start of a value (an API timestamp keeps its own date), or ''. */
export const dateOf = (v: string) => /^\d{4}-\d{2}-\d{2}/.exec(v ?? '')?.[0] ?? '';

export function parseYmd(v: string): { y: number; m: number; d: number } | null {
  const s = dateOf(v);
  if (!s) return null;
  const [y, m, d] = [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))] as [number, number, number];
  const t = new Date(utc(y, m, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? { y, m, d } : null;
}

export const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** A month and day that exist in some year (29 Feb counts). */
export const validMonthDay = (m: number, d: number) => Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(2024, m);

export function addDays(ymd: string, n: number): string {
  const p = parseYmd(ymd);
  if (!p) return '';
  const t = new Date(utc(p.y, p.m, p.d) + n * DAY);
  return ymdOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Whole days from `b` to `a` (a − b). NaN if either is not a date. */
export function diffDays(a: string, b: string): number {
  const x = parseYmd(a), y = parseYmd(b);
  return x && y ? Math.round((utc(x.y, x.m, x.d) - utc(y.y, y.m, y.d)) / DAY) : NaN;
}

/** The date of a month-and-day birthday in a year. 29 Feb lands on 28 Feb in a year without one, so it never drops off the calendar. */
export const birthdayIn = (y: number, m: number, d: number) => (m === 2 && d === 29 && !isLeap(y) ? ymdOf(y, 2, 28) : ymdOf(y, m, d));

/** The next time a birthday falls on or after `today` ("YYYY-MM-DD"). */
export function nextBirthday(today: string, m: number, d: number): string {
  const t = parseYmd(today);
  if (!t) return '';
  const here = birthdayIn(t.y, m, d);
  return here >= today ? here : birthdayIn(t.y + 1, m, d);
}

/** "Wed 25 Nov", with the year when it is asked for ("Wed 25 Nov 2027"). */
export function dayText(ymd: string, withYear = false): string {
  const p = parseYmd(ymd);
  if (!p) return '—';
  return `${WEEKDAY[new Date(utc(p.y, p.m, p.d)).getUTCDay()]} ${p.d} ${MONTH_SHORT[p.m - 1]}${withYear ? ` ${p.y}` : ''}`;
}

/** "Tomorrow · Wed 25 Nov" (Today, Tomorrow, Yesterday; otherwise just the day). The year shows when it is not this year's. */
export function dateLabel(ymd: string, today: string): string {
  const p = parseYmd(ymd), t = parseYmd(today);
  if (!p) return '—';
  const diff = diffDays(ymd, today);
  const rel = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : '';
  const day = dayText(ymd, !!t && p.y !== t.y);
  return rel ? `${rel} · ${day}` : day;
}

export const monthTitle = (y: number, m: number) => `${MONTH_LONG[m - 1]} ${y}`;

/** "2026-11" → the month shown; null when it is not one. */
export function parseMonth(v: string | null | undefined): { y: number; m: number } | null {
  const hit = /^(\d{4})-(\d{2})$/.exec(v ?? '');
  const y = hit ? Number(hit[1]) : 0, m = hit ? Number(hit[2]) : 0;
  return hit && y >= 1900 && y <= 2200 && m >= 1 && m <= 12 ? { y, m } : null;
}
export const shiftMonth = (y: number, m: number, by: number) => { const i = y * 12 + (m - 1) + by; return { y: Math.floor(i / 12), m: (i % 12) + 1 }; };

/** The days of a month in weeks of seven, Monday first; `null` pads the first and last week. */
export function monthCells(y: number, m: number): (string | null)[] {
  const lead = (new Date(utc(y, m, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: daysInMonth(y, m) }, (_, i) => ymdOf(y, m, i + 1))];
  while (cells.length % 7) cells.push(null);
  return cells;
}

// ───────── Matching a birthday to this year's message ─────────

/** What the dot beside a name shows: this year's message for that birthday (none, or its status; rejected and expired look alike). */
export type Dot = 'none' | 'pending' | 'approved' | 'sent' | 'closed';
export const dotOf = (a?: BirthdayApproval): Dot => (!a ? 'none' : a.status === 'rejected' || a.status === 'expired' ? 'closed' : a.status);
export const DOT_LABEL: Record<Dot, string> = { none: 'No message yet', pending: 'Pending', approved: 'Approved', sent: 'Sent', closed: 'Rejected or expired' };
/** The exact label of a message, for a sentence ("Rejected", not "Rejected or expired"). */
export const messageStatusLabel = (a?: BirthdayApproval) => (a ? STATUS_LABEL[a.status] : DOT_LABEL.none);

/** Approvals by lead and birthday date: the message for one lead's birthday in one year. A second message for the same day: the newest wins. */
export function approvalIndex(rows: BirthdayApproval[]): Map<string, BirthdayApproval> {
  const out = new Map<string, BirthdayApproval>();
  for (const r of rows) {
    const key = `${r.leadId}|${dateOf(r.scheduledDate)}`;
    const old = out.get(key);
    if (!old || (r.createdAt ?? '') >= (old.createdAt ?? '')) out.set(key, r);
  }
  return out;
}
export const messageFor = (index: Map<string, BirthdayApproval>, leadId: string, ymd: string) => index.get(`${leadId}|${ymd}`);

const byName = (a: LeadBirthday, b: LeadBirthday) => displayName(a.name).localeCompare(displayName(b.name), 'en', { sensitivity: 'base' });

/** The month's birthdays by day: only days of this month, each day's people A to Z. */
export function birthdaysByDay(birthdays: LeadBirthday[], y: number, m: number): Map<string, LeadBirthday[]> {
  const out = new Map<string, LeadBirthday[]>();
  for (const b of birthdays) {
    if (!validMonthDay(b.month, b.day)) continue;
    const ymd = birthdayIn(y, b.month, b.day);
    if (!ymd.startsWith(`${y}-${pad2(m)}-`)) continue;
    out.set(ymd, [...(out.get(ymd) ?? []), b]);
  }
  for (const list of out.values()) list.sort(byName);
  return out;
}

export interface DayGroup { ymd: string; people: LeadBirthday[] }

/** The next 30 days (today included) that have a birthday, soonest first. */
export function upcoming(birthdays: LeadBirthday[], today: string, days = UPCOMING_DAYS): DayGroup[] {
  const by = new Map<string, LeadBirthday[]>();
  for (const b of birthdays) {
    if (!validMonthDay(b.month, b.day)) continue;
    const ymd = nextBirthday(today, b.month, b.day);
    if (ymd && diffDays(ymd, today) < days) by.set(ymd, [...(by.get(ymd) ?? []), b]);
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ymd, people]) => ({ ymd, people: people.sort(byName) }));
}

// ───────── The send time ─────────

/** "9:00" from the template's hour and minute (9:00 when the template has none, as the Templates page does). */
export function timeText(hour?: number | null, minute?: number | null): string {
  const h = typeof hour === 'number' && Number.isInteger(hour) && hour >= 0 && hour < 24 ? hour : 9;
  const mm = typeof minute === 'number' && Number.isInteger(minute) && minute >= 0 && minute < 60 ? minute : 0;
  return `${h}:${pad2(mm)}`;
}
