package leads

import "time"

// PeriodKey identifies a calendar-period bucket for the KPI dashboard
// (studio-kpi-dashboard design.md's "Calendar periods are computed
// server-side from explicit boundaries, not client-guessed") — distinct
// from the existing lookback-window range picker (today|7|30|90|custom)
// used by /admin/analytics, which answers "last N days" rather than
// "this week/month/quarter/year".
type PeriodKey string

const (
	PeriodDay     PeriodKey = "day"
	PeriodWeek    PeriodKey = "week"
	PeriodMonth   PeriodKey = "month"
	PeriodQuarter PeriodKey = "quarter"
	PeriodYear    PeriodKey = "year"
)

func (p PeriodKey) Valid() bool {
	switch p {
	case PeriodDay, PeriodWeek, PeriodMonth, PeriodQuarter, PeriodYear:
		return true
	}
	return false
}

// PeriodBounds is a half-open [Start, End) UTC range.
type PeriodBounds struct {
	Start time.Time
	End   time.Time
}

// ComputePeriodBounds returns the UTC calendar-period boundaries
// containing ref for the given period key — all in UTC, matching every
// other date computation in this codebase (design.md's Decisions).
// day = ref's own UTC day; week = the current ISO week (Monday–Sunday);
// month/quarter/year = the current calendar unit. ref is normalized to
// UTC internally, so a caller may pass any time.Time regardless of its
// original location.
func ComputePeriodBounds(key PeriodKey, ref time.Time) PeriodBounds {
	ref = ref.UTC()
	y, m, d := ref.Date()

	switch key {
	case PeriodDay:
		start := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
		return PeriodBounds{Start: start, End: start.AddDate(0, 0, 1)}

	case PeriodWeek:
		day := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
		// time.Weekday: Sunday=0 .. Saturday=6. ISO week starts Monday,
		// so Monday needs 0 days subtracted, Sunday needs 6.
		offset := (int(day.Weekday()) + 6) % 7
		start := day.AddDate(0, 0, -offset)
		return PeriodBounds{Start: start, End: start.AddDate(0, 0, 7)}

	case PeriodMonth:
		start := time.Date(y, m, 1, 0, 0, 0, 0, time.UTC)
		return PeriodBounds{Start: start, End: start.AddDate(0, 1, 0)}

	case PeriodQuarter:
		quarterStartMonth := time.Month(((int(m)-1)/3)*3 + 1)
		start := time.Date(y, quarterStartMonth, 1, 0, 0, 0, 0, time.UTC)
		return PeriodBounds{Start: start, End: start.AddDate(0, 3, 0)}

	case PeriodYear:
		start := time.Date(y, time.January, 1, 0, 0, 0, 0, time.UTC)
		return PeriodBounds{Start: start, End: start.AddDate(1, 0, 0)}

	default:
		// Unreachable for a Valid() key; callers must validate first —
		// fall back to "day" rather than panic or return a zero range
		// that would silently match everything.
		start := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
		return PeriodBounds{Start: start, End: start.AddDate(0, 0, 1)}
	}
}
