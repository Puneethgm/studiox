package leads

import (
	"testing"
	"time"
)

func mustParse(t *testing.T, s string) time.Time {
	t.Helper()
	ts, err := time.Parse(time.RFC3339, s)
	if err != nil {
		t.Fatalf("parse %q: %v", s, err)
	}
	return ts
}

// TestComputePeriodBounds covers studio-kpi-dashboard task 1.1 — each
// period type at several reference dates, including year/quarter/month
// boundary edge cases (Jan 1, Dec 31, a leap-day week).
func TestComputePeriodBounds(t *testing.T) {
	cases := []struct {
		name      string
		key       PeriodKey
		ref       string
		wantStart string
		wantEnd   string
	}{
		{"day, mid-month", PeriodDay, "2026-06-15T14:30:00Z", "2026-06-15T00:00:00Z", "2026-06-16T00:00:00Z"},
		{"week, a Wednesday", PeriodWeek, "2026-06-17T09:00:00Z", "2026-06-15T00:00:00Z", "2026-06-22T00:00:00Z"}, // Mon 15 - Mon 22
		{"week, a Monday itself", PeriodWeek, "2026-06-15T00:00:01Z", "2026-06-15T00:00:00Z", "2026-06-22T00:00:00Z"},
		{"week, a Sunday", PeriodWeek, "2026-06-21T23:59:59Z", "2026-06-15T00:00:00Z", "2026-06-22T00:00:00Z"},
		{"month, mid-month", PeriodMonth, "2026-06-15T00:00:00Z", "2026-06-01T00:00:00Z", "2026-07-01T00:00:00Z"},
		{"month, Dec 31 rolls to next year", PeriodMonth, "2026-12-31T23:00:00Z", "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z"},
		{"quarter, Q1 Jan 1", PeriodQuarter, "2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z", "2026-04-01T00:00:00Z"},
		{"quarter, Q2 mid-May", PeriodQuarter, "2026-05-15T00:00:00Z", "2026-04-01T00:00:00Z", "2026-07-01T00:00:00Z"},
		{"quarter, Q4 Dec 31", PeriodQuarter, "2026-12-31T23:59:59Z", "2026-10-01T00:00:00Z", "2027-01-01T00:00:00Z"},
		{"year, Jan 1", PeriodYear, "2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z"},
		{"year, Dec 31", PeriodYear, "2026-12-31T23:59:59Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z"},
		{"week, leap day 2028-02-29 (Tuesday)", PeriodWeek, "2028-02-29T12:00:00Z", "2028-02-28T00:00:00Z", "2028-03-06T00:00:00Z"},
		{"month, leap-day February", PeriodMonth, "2028-02-29T12:00:00Z", "2028-02-01T00:00:00Z", "2028-03-01T00:00:00Z"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			ref := mustParse(t, c.ref)
			got := ComputePeriodBounds(c.key, ref)
			wantStart := mustParse(t, c.wantStart)
			wantEnd := mustParse(t, c.wantEnd)
			if !got.Start.Equal(wantStart) {
				t.Errorf("Start = %v, want %v", got.Start, wantStart)
			}
			if !got.End.Equal(wantEnd) {
				t.Errorf("End = %v, want %v", got.End, wantEnd)
			}
			if got.Start.Location() != time.UTC || got.End.Location() != time.UTC {
				t.Errorf("bounds must be in UTC, got Start loc=%v End loc=%v", got.Start.Location(), got.End.Location())
			}
		})
	}
}

// TestComputePeriodBounds_NonUTCInputNormalized confirms a non-UTC
// reference time is normalized before computing boundaries, so the
// result doesn't silently depend on the caller's local time.Time.
func TestComputePeriodBounds_NonUTCInputNormalized(t *testing.T) {
	sgt := time.FixedZone("SGT", 8*60*60)
	// 2026-06-16 01:00 SGT == 2026-06-15 17:00 UTC — same UTC calendar day.
	ref := time.Date(2026, 6, 16, 1, 0, 0, 0, sgt)
	got := ComputePeriodBounds(PeriodDay, ref)
	want := mustParse(t, "2026-06-15T00:00:00Z")
	if !got.Start.Equal(want) {
		t.Errorf("Start = %v, want %v (the UTC day, not the SGT day)", got.Start, want)
	}
}

func TestPeriodKey_Valid(t *testing.T) {
	for _, k := range []PeriodKey{PeriodDay, PeriodWeek, PeriodMonth, PeriodQuarter, PeriodYear} {
		if !k.Valid() {
			t.Errorf("%q should be valid", k)
		}
	}
	if PeriodKey("fortnight").Valid() {
		t.Error("\"fortnight\" should not be valid")
	}
}
