// The time picker after paying (moved here from the retired /book page). Weekdays and dates are the business's own:
// computed in its `availabilityTimezone`, never the visitor's, and a "YYYY-MM-DD" is never parsed as UTC midnight and
// read back in local time (that showed the previous day's times west of UTC).
// Self-check: slots.check.ts.
import { partsIn, zoneLabel, zonedToInstant } from '../../admin/social-planner/zone';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Weekly opening slots by weekday name, each a sorted list of "HH:MM". */
export type WeeklySlots = Record<string, string[]>;

/**
 * Accepts both shapes seen in this repo: Settings › Availability saves `[{ day: 'Monday', times: ['09:00'] }]`;
 * the public studio type (and the old /book page) reads `{ Monday: ['09:00'] }`. Anything else is ignored.
 */
export function normalizeSlots(raw: unknown): WeeklySlots {
  const entries: [unknown, unknown][] = Array.isArray(raw)
    ? raw.map((r) => [(r as { day?: unknown })?.day, (r as { times?: unknown })?.times])
    : raw && typeof raw === 'object' ? Object.entries(raw) : [];
  const out: WeeklySlots = {};
  for (const [day, times] of entries) {
    const name = WEEKDAYS.find((w) => w.toLowerCase() === String(day).trim().toLowerCase());
    if (!name || !Array.isArray(times)) continue;
    const clean = times.flatMap((t) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(t).trim()); // 24-hour "HH:MM", as Settings saves it
      return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? [`${pad(Number(m[1]))}:${m[2]}`] : [];
    });
    if (clean.length) out[name] = [...new Set([...(out[name] ?? []), ...clean])].sort();
  }
  return out;
}

export interface SlotDay { date: string; weekday: string; day: number; month: string; times: string[] }

/**
 * The next `count` days that have at least one time still ahead, starting with today in the business's zone.
 * Weekly slots recur, so 98 days (14 weeks) always covers 14 such days when there is any slot at all.
 */
export function slotDays(weekly: WeeklySlots, tz: string | undefined, now = new Date(), count = 14): SlotDay[] {
  const today = partsIn(now, tz);
  const out: SlotDay[] = [];
  for (let i = 0; i < 98 && out.length < count; i++) {
    const cal = new Date(Date.UTC(today.y, today.m - 1, today.d + i)); // calendar arithmetic only, read back with getUTC*
    const name = WEEKDAYS[cal.getUTCDay()]!;
    const date = `${cal.getUTCFullYear()}-${pad(cal.getUTCMonth() + 1)}-${pad(cal.getUTCDate())}`;
    let times = weekly[name] ?? [];
    if (i === 0) times = times.filter((t) => zonedToInstant(date, t, tz).getTime() > now.getTime());
    if (times.length) out.push({ date, weekday: name.slice(0, 3), day: cal.getUTCDate(), month: MONTHS[cal.getUTCMonth()]!, times });
  }
  return out;
}

/** "Sat 28 Nov" */
export const dayLabel = (d: SlotDay) => `${d.weekday} ${d.day} ${d.month}`;

/** "Singapore time (GMT+8)": the zone's name and its offset on that day. */
export function zoneName(tz: string, date: string): string {
  return zoneLabel(tz, zonedToInstant(date, '12:00', tz)).replace(/ (?:Standard )?Time \(/, ' time (');
}
