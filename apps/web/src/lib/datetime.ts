// Deterministic date/time formatting for SSR.
//
// Why this file exists: `new Date(iso).toLocaleDateString()` (and friends)
// without an explicit locale uses the *runtime's* default locale — which
// differs between the Next.js server (typically en-GB / en-US depending on
// the host OS) and the user's browser. That difference makes the server
// HTML and the client's first render disagree → React hydration mismatch.
//
// Every Date → string in the UI goes through one of these helpers. They all
// pin a fixed locale so server and client always render the same string.

const LOCALE = 'en-GB'; // unambiguous "DD MMM YYYY" / 24h time. Stable choice.

/** "7 May 2026" — short, unambiguous date. Use for "created at", "connected" etc. */
export function formatDate(iso: string | Date | number): string {
  return toDate(iso).toLocaleDateString(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** "7 May 2026, 14:32" — date + 24h time. Use for full timestamps. */
export function formatDateTime(iso: string | Date): string {
  return toDate(iso).toLocaleString(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "14:32" — 24h time only. */
export function formatTime(iso: string | Date): string {
  return toDate(iso).toLocaleTimeString(LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Relative time ("2m ago", "3h ago", "Yesterday"). Inherently changes between
 * server render and client render because `Date.now()` advances. Callers MUST
 * either:
 *   1. wrap the rendered span with `suppressHydrationWarning`, or
 *   2. only call this from a `useEffect` after mount.
 *
 * For tightly-formatted output (chat timestamps, list rows) we go with #1 —
 * the visual difference is at most one bucket boundary and React quietly
 * accepts it.
 */
export function relativeTime(iso: string | Date): string {
  const diff = Date.now() - toDate(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return formatDate(iso);
}

function toDate(v: string | Date | number): Date {
  return v instanceof Date ? v : new Date(v);
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Calendar days between `iso` and now (0 = today, 1 = yesterday, ...). Can be negative for a future date. */
function daysAgo(iso: string | Date): number {
  const d = toDate(iso);
  return Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);
}

/** WhatsApp Web–style conversation-list timestamp: time for today, "Yesterday", weekday
 * name for the rest of the past week, short date beyond that. */
export function formatChatListTimestamp(iso: string | Date): string {
  const d = daysAgo(iso);
  if (d <= 0) return formatTime(iso);
  if (d === 1) return 'Yesterday';
  if (d < 7) return toDate(iso).toLocaleDateString(LOCALE, { weekday: 'long' });
  return formatDate(iso);
}

/** WhatsApp Web–style day-divider label: "Today" / "Yesterday" / weekday / short date. */
export function formatDayDivider(iso: string | Date): string {
  const d = daysAgo(iso);
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 7) return toDate(iso).toLocaleDateString(LOCALE, { weekday: 'long' });
  return formatDate(iso);
}

/** Calendar-day key (e.g. "2026-10-07") for grouping messages by day. */
export function dayKey(iso: string | Date): string {
  const d = toDate(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

// ───────── Ported from web-developer-handoff/src/lib/datetime.ts for the business dashboard and analytics charts ─────────

export const NO_DATE = '—';
const isValid = (d: Date) => !Number.isNaN(d.getTime());

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0m';
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hours = mins / 60;
  if (hours < 24) return `${hours.toFixed(1)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

/** A date-only string ("2026-11-20") as a local Date. `new Date("2026-11-20")` would be UTC midnight, a day early west of UTC. */
export function parseDay(day: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00`) : toDate(day);
}

/** "20 Nov": day and month, from a date-only string, ISO timestamp or Date. */
export function formatDayMonth(v: string | Date | number): string {
  const d = typeof v === 'string' ? parseDay(v) : toDate(v);
  return isValid(d) ? d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }) : NO_DATE;
}

/** "20 Nov, 14:05": day, month and 24h time. */
export function formatDayMonthTime(iso: string | Date | number): string {
  const d = toDate(iso);
  return isValid(d) ? d.toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : NO_DATE;
}

/** Today's date in the viewer's own time zone, "YYYY-MM-DD". */
export function todayYmd(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The cookie that tells server pages the visitor's time zone (set by TimeZoneSync), so "today" is their today. */
export const TZ_COOKIE = 'tz';

/** The app's one greeting: morning before 12:00, afternoon before 18:00, then evening. */
export function greetingFor(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/**
 * "Now" (or `at`) as the wall clock in `timeZone`: a Date whose local getters read that zone's date and time, so server code
 * can work with the visitor's calendar. A missing or unknown zone leaves the runtime's own clock.
 */
export function inZone(timeZone: string | undefined, at: Date = new Date()): Date {
  if (!timeZone || !isValid(at)) return at;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at);
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return new Date(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  } catch {
    return at; // an invalid zone name throws a RangeError
  }
}

/** "Wednesday 25 November". */
export function formatLongDay(v: Date): string {
  return isValid(v) ? `${v.toLocaleDateString(LOCALE, { weekday: 'long' })} ${v.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })}` : NO_DATE;
}

/** "just now", "12 min ago", "3 h ago", "Yesterday", "2 days ago", then "12 Nov" (with the year when it isn't this one). Days are calendar days in `timeZone`. */
export function agoWords(iso: string, timeZone?: string, now: Date = new Date()): string {
  const at = toDate(iso);
  if (!isValid(at)) return NO_DATE;
  const mins = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const then = inZone(timeZone, at), today = inZone(timeZone, now);
  const days = Math.round((startOfDay(today) - startOfDay(then)) / 86_400_000);
  if (days <= 0) return `${Math.floor(mins / 60)} h ago`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return then.getFullYear() === today.getFullYear() ? formatDayMonth(then) : formatDate(then);
}

const RTF = new Intl.RelativeTimeFormat('en', { numeric: 'always' });
const REL_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]];
/** "just now", "5 minutes ago", "3 days ago", "2 months ago" (words, for sentences); NO_DATE for a bad date. */
export function relativeLong(iso: string | Date | number): string {
  const d = toDate(iso);
  if (!isValid(d)) return NO_DATE;
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  const hit = REL_UNITS.find(([, n]) => s >= n);
  return hit ? RTF.format(-Math.floor(s / hit[1]), hit[0]) : 'just now';
}
