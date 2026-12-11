// Calendar-period boundary helper for the KPI dashboard
// (studio-kpi-dashboard design.md's "Calendar periods are computed
// server-side from explicit boundaries, not client-guessed") — mirrors
// apps/api/internal/leads/period.go exactly, so the frontend can label
// the selected period's date range (e.g. "Dec 4 - Dec 10, 2026") without
// a round trip to the API. This is a distinct concept from the existing
// lookback-window range picker in src/lib/dateRange.ts
// (today|7|30|90|custom = "last N days"), which answers a different
// question than "this week/month/quarter/year".

export type PeriodKey = 'day' | 'week' | 'month' | 'quarter' | 'year';

export const PERIOD_KEYS: PeriodKey[] = ['day', 'week', 'month', 'quarter', 'year'];

export interface PeriodBounds {
  /** Inclusive UTC start of the period. */
  start: Date;
  /** Exclusive UTC end of the period (the instant the next period begins). */
  end: Date;
}

/**
 * Computes the UTC calendar-period boundaries containing `ref` for the
 * given period key — all in UTC, matching the Go helper exactly (no
 * per-studio timezone handling, per design.md's Decisions). `ref`'s own
 * local time zone is ignored; only its UTC calendar date/time is used,
 * so the result matches the Go side regardless of the browser's locale.
 */
export function computePeriodBounds(key: PeriodKey, ref: Date): PeriodBounds {
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth(); // 0-indexed
  const d = ref.getUTCDate();

  switch (key) {
    case 'day': {
      const start = new Date(Date.UTC(y, m, d));
      const end = new Date(Date.UTC(y, m, d + 1));
      return { start, end };
    }
    case 'week': {
      const day = new Date(Date.UTC(y, m, d));
      // JS getUTCDay(): Sunday=0 .. Saturday=6. ISO week starts Monday,
      // so Monday needs 0 days subtracted, Sunday needs 6 — same
      // formula as the Go helper.
      const offset = (day.getUTCDay() + 6) % 7;
      const start = new Date(Date.UTC(y, m, d - offset));
      const end = new Date(Date.UTC(y, m, d - offset + 7));
      return { start, end };
    }
    case 'month': {
      const start = new Date(Date.UTC(y, m, 1));
      const end = new Date(Date.UTC(y, m + 1, 1));
      return { start, end };
    }
    case 'quarter': {
      const quarterStartMonth = Math.floor(m / 3) * 3;
      const start = new Date(Date.UTC(y, quarterStartMonth, 1));
      const end = new Date(Date.UTC(y, quarterStartMonth + 3, 1));
      return { start, end };
    }
    case 'year': {
      const start = new Date(Date.UTC(y, 0, 1));
      const end = new Date(Date.UTC(y + 1, 0, 1));
      return { start, end };
    }
  }
}
