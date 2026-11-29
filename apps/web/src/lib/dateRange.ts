// Pure URL/range helpers shared by the admin screens (Analytics, LLM monitor), safe on both server and client.
// The URL carries the state: ?range=today|7|30|90 (or 7d|30d|90d, which the business dashboard writes)
// or ?from=YYYY-MM-DD&to=YYYY-MM-DD (other params are kept by the caller).

export interface RangeParams { range?: string; from?: string; to?: string }
export type RangeKey = 'today' | '7' | '30' | '90' | 'custom';
export interface Range { key: RangeKey; from: string; to: string; label: string; days: number }

const PRESETS: Record<Exclude<RangeKey, 'custom'>, { days: number; label: string }> = {
  today: { days: 1, label: 'Today' }, '7': { days: 7, label: 'Last 7 days' }, '30': { days: 30, label: 'Last 30 days' }, '90': { days: 90, label: 'Last 90 days' },
};
export const PRESET_KEYS: Exclude<RangeKey, 'custom'>[] = ['today', '7', '30', '90']; // explicit: object keys '7'… would sort before 'today'
export const presetLabel = (k: Exclude<RangeKey, 'custom'>) => PRESETS[k].label;

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseYmd = (s?: string) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) || ymd(d) !== s ? null : d; // rejects 2026-02-31
};

/** "1 Nov – 24 Nov 2026" (year once when both ends share it); one day reads "5 Nov 2026". */
export function rangeLabel(from: Date, to: Date) {
  const dm = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  if (from.toDateString() === to.toDateString()) return `${dm(to)} ${to.getFullYear()}`;
  return from.getFullYear() === to.getFullYear()
    ? `${dm(from)} – ${dm(to)} ${to.getFullYear()}`
    : `${dm(from)} ${from.getFullYear()} – ${dm(to)} ${to.getFullYear()}`;
}

/** Custom range when from/to are valid (from ≤ to ≤ today); else a preset; default last 30 days. */
export function parseRange(sp: RangeParams, now = new Date()): Range {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from = parseYmd(sp.from), to = parseYmd(sp.to);
  if (from && to && from <= to && to <= today) {
    return { key: 'custom', from: ymd(from), to: ymd(to), label: rangeLabel(from, to), days: Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1 };
  }
  const asked = sp.range?.replace(/^(\d+)d$/, '$1') ?? '';
  const key = (PRESET_KEYS as string[]).includes(asked) ? (asked as Exclude<RangeKey, 'custom'>) : '30';
  const { days, label } = PRESETS[key];
  const start = new Date(today); start.setDate(start.getDate() - (days - 1));
  return { key, from: ymd(start), to: ymd(today), label, days };
}

/** A custom range typed into the address with its start after its end. `parseRange` falls back to a preset, so the page says why. */
export const isBackwards = (sp: RangeParams) => {
  const from = parseYmd(sp.from), to = parseYmd(sp.to);
  return !!from && !!to && from > to;
};
export const BACKWARDS_MESSAGE = 'Start date must be before end date';

/** A page address with this range in it (the default, 30 days, is omitted) plus any other params the page keeps. `daySuffix` writes 7d / 90d. */
export function rangeHref(range: Pick<Range, 'key' | 'from' | 'to'>, basePath: string, extra: Record<string, string | undefined> = {}, daySuffix = false) {
  const p = new URLSearchParams();
  if (range.key === 'custom') { p.set('from', range.from); p.set('to', range.to); } else if (range.key !== '30') p.set('range', daySuffix && range.key !== 'today' ? `${range.key}d` : range.key);
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  const q = p.toString();
  return q ? `${basePath}?${q}` : basePath;
}
