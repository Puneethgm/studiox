// Time-zone helpers for the Social planner (no React). `tz` is an IANA zone: the business's `availabilityTimezone`.
// `undefined` means the browser's own zone, which is what the platform-wide planner has always used, so every helper
// then gives exactly what the plain Date getters would. Self-check: src/lib/mock/businessSocial.check.ts.

import { NO_DATE, formatTime } from '../../../lib/datetime';

const pad = (n: number) => String(n).padStart(2, '0');

/** `tz` if the browser knows that zone, else undefined (the browser's own zone). */
export function zoneOrUndefined(tz: string | null | undefined): string | undefined {
  if (!tz) return undefined;
  try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return tz; } catch { return undefined; }
}

export interface Parts { y: number; m: number; d: number; h: number; min: number }

const readers = new Map<string, Intl.DateTimeFormat>(); // building a formatter is slow and the list sorts hundreds of posts, so one per zone

/** The wall-clock reading of an instant in `tz` (m is 1–12). */
export function partsIn(d: Date, tz?: string): Parts {
  if (!tz) return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), min: d.getMinutes() };
  let fmt = readers.get(tz);
  if (!fmt) readers.set(tz, fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
  const p = fmt.formatToParts(d);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour') % 24, min: g('minute') };
}

/** A whole number per calendar day in `tz`: differences of two of these are whole days. */
export const dayNumber = (d: Date, tz?: string) => { const p = partsIn(d, tz); return Date.UTC(p.y, p.m - 1, p.d) / 86400000; };

/** "2026-11-25": the calendar day of an instant in `tz`. */
export const ymdIn = (d: Date, tz?: string) => { const p = partsIn(d, tz); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; };

/** The date ("YYYY-MM-DD") and time ("HH:MM") an instant reads as in `tz`. */
export function wallParts(d: Date, tz?: string): { date: string; time: string } {
  const p = partsIn(d, tz);
  return { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.min)}` };
}

/** The instant a date ("YYYY-MM-DD") and time ("HH:MM") mean on the clock in `tz`. Invalid input gives an Invalid Date. */
export function zonedToInstant(date: string, time: string, tz?: string): Date {
  if (!tz) return new Date(`${date}T${time}`);
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  if (![y, m, d, h, min].every((n) => Number.isFinite(n))) return new Date(NaN);
  const wall = Date.UTC(y!, m! - 1, d!, h!, min!);
  let t = wall;
  for (let i = 0; i < 3; i++) { // the offset depends on the instant itself (daylight saving), so settle on it
    const p = partsIn(new Date(t), tz);
    t += wall - Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
  }
  return new Date(t);
}

/** The next whole hour on the clock in `tz`, after `now`. */
export function nextWholeHour(now: Date, tz?: string): { date: string; time: string } {
  const p = partsIn(now, tz);
  const w = new Date(Date.UTC(p.y, p.m - 1, p.d, p.h + 1));
  return { date: `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())}`, time: `${pad(w.getUTCHours())}:00` };
}

/** Today in `tz`, as a local midnight Date: the token a calendar (react-day-picker) uses for a day. */
export function todayIn(tz?: string, now = new Date()): Date {
  const p = partsIn(now, tz);
  return new Date(p.y, p.m - 1, p.d);
}

/** "Eastern Time (GMT-5)": the zone's name and its offset today. Falls back to what the browser can say. */
export function zoneLabel(tz?: string, at = new Date()): string {
  try {
    const name = (style: 'longGeneric' | 'shortOffset') => new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: style }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value;
    const long = name('longGeneric'), offset = name('shortOffset');
    return long && offset ? `${long} (${offset})` : long || offset || tz || '';
  } catch { return tz ?? ''; }
}

/** "14:30" in `tz` (lib/datetime's formatTime when there is no zone: the platform planner is unchanged). */
export function formatTimeIn(iso: string, tz?: string): string {
  if (!tz) return formatTime(iso);
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? NO_DATE : new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(d);
}
