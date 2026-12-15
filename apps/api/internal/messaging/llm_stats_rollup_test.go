package messaging

import (
	"context"
	"fmt"
	"math"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

// The LLM stats report reads llm_usage_daily, a roll-up a trigger keeps in step
// with llm_usage_logs (migration 20261215020001). This proves the roll-up gives
// exactly what the old report got by aggregating the raw log: same counts,
// token sums, cost, average latency and per-studio split, including platform
// (NULL studio) calls and a day boundary. Everything runs in one transaction
// that is rolled back, so it leaves no data behind.
func TestLLMStatsRollup_MatchesRawAggregation(t *testing.T) {
	_ = godotenv.Load("../../../../.env")
	if os.Getenv("POSTGRES_PORT") == "" {
		t.Skip("skipping integration test; no DB env vars found")
	}
	dsn := fmt.Sprintf("postgres://%s:%s@%s:%s/%s?sslmode=disable",
		os.Getenv("POSTGRES_USER"), os.Getenv("POSTGRES_PASSWORD"),
		os.Getenv("POSTGRES_HOST"), os.Getenv("POSTGRES_PORT"), os.Getenv("POSTGRES_DB"))
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect to db: %v", err)
	}
	t.Cleanup(pool.Close)

	var haveRollup bool
	if err := pool.QueryRow(ctx, `SELECT to_regclass('llm_usage_daily') IS NOT NULL`).Scan(&haveRollup); err != nil || !haveRollup {
		t.Skip("llm_usage_daily not migrated on this DB; run `make migrate-up`")
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	t.Cleanup(func() { _ = tx.Rollback(ctx) })

	// A real studio if the dev DB has one, so the per-studio join is exercised.
	var studioID *uuid.UUID
	var sid uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT id FROM studios LIMIT 1`).Scan(&sid); err == nil {
		studioID = &sid
	}

	const provider = "rolluptest"
	type row struct {
		studio  *uuid.UUID
		model   string
		at      string // UTC timestamp
		latency int
		ok      bool
		tin     int
		tout    int
		cost    float64
	}
	rows := []row{
		{nil, "m1", "2001-02-03 00:00:00+00", 100, true, 10, 20, 0.5},
		{nil, "m1", "2001-02-03 23:59:59+00", 300, false, 0, 0, 0},
		{nil, "m2", "2001-02-03 12:00:00+00", 50, true, 5, 5, 0.25},
		{nil, "m1", "2001-02-04 00:00:00+00", 200, true, 7, 8, 1.5}, // next UTC day
	}
	if studioID != nil {
		rows = append(rows,
			row{studioID, "m1", "2001-02-03 08:00:00+00", 400, true, 11, 22, 2},
			row{studioID, "m1", "2001-02-04 09:00:00+00", 600, false, 1, 2, 3},
		)
	}
	for _, r := range rows {
		if _, err := tx.Exec(ctx, `
			INSERT INTO llm_usage_logs (studio_id, provider, model, latency_ms, success, tokens_in, tokens_out, cost_usd, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)`,
			r.studio, provider, r.model, r.latency, r.ok, r.tin, r.tout, r.cost, r.at); err != nil {
			t.Fatalf("insert log row: %v", err)
		}
	}

	// --- per day / provider / model -------------------------------------
	got, err := queryLLMStatsByDay(ctx, tx, "2001-02-03", "2001-02-04")
	if err != nil {
		t.Fatalf("queryLLMStatsByDay: %v", err)
	}
	gotByKey := map[string]LLMStat{}
	for _, s := range got {
		if s.Provider == provider {
			gotByKey[s.Date+"/"+s.Model] = s
		}
	}

	// The old report's own query, verbatim, as the reference.
	since, _ := time.Parse("2006-01-02", "2001-02-03")
	until := since.AddDate(0, 0, 2)
	rawRows, err := tx.Query(ctx, `
		SELECT provider, model, COUNT(*)::int, SUM(CASE WHEN success THEN 1 ELSE 0 END)::int,
		       COALESCE(AVG(latency_ms), 0), COALESCE(SUM(tokens_in), 0)::int, COALESCE(SUM(tokens_out), 0)::int,
		       COALESCE(SUM(cost_usd), 0), DATE(created_at)
		FROM llm_usage_logs
		WHERE created_at >= $1 AND created_at < $2 AND provider = $3
		GROUP BY provider, model, DATE(created_at)`, since, until, provider)
	if err != nil {
		t.Fatalf("raw aggregation: %v", err)
	}
	defer rawRows.Close()
	n := 0
	for rawRows.Next() {
		var w LLMStat
		var day time.Time
		if err := rawRows.Scan(&w.Provider, &w.Model, &w.Count, &w.SuccessCount, &w.AvgLatencyMs, &w.TokensIn, &w.TokensOut, &w.CostUSD, &day); err != nil {
			t.Fatal(err)
		}
		n++
		g, ok := gotByKey[day.Format("2006-01-02")+"/"+w.Model]
		if !ok {
			t.Errorf("roll-up is missing %s %s", day.Format("2006-01-02"), w.Model)
			continue
		}
		if g.Count != w.Count || g.SuccessCount != w.SuccessCount || g.TokensIn != w.TokensIn || g.TokensOut != w.TokensOut ||
			math.Abs(g.CostUSD-w.CostUSD) > 1e-9 || math.Abs(g.AvgLatencyMs-w.AvgLatencyMs) > 1e-9 {
			t.Errorf("%s %s: roll-up %+v != raw %+v", day.Format("2006-01-02"), w.Model, g, w)
		}
	}
	rawRows.Close()
	if n == 0 || n != len(gotByKey) {
		t.Fatalf("expected the same number of groups: raw=%d roll-up=%d", n, len(gotByKey))
	}

	// A one-day window must only see that day (the day-range boundary).
	one, err := queryLLMStatsByDay(ctx, tx, "2001-02-04", "2001-02-04")
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range one {
		if s.Provider == provider && s.Date != "2001-02-04" {
			t.Errorf("one-day window returned %s", s.Date)
		}
	}

	// --- per studio -------------------------------------------------------
	gotStudio, err := queryLLMStatsByStudio(ctx, tx, "2001-02-03", "2001-02-04")
	if err != nil {
		t.Fatalf("queryLLMStatsByStudio: %v", err)
	}
	platformCount := 0
	studioCount := 0
	for _, s := range gotStudio {
		if s.Provider != provider {
			continue
		}
		if s.StudioID == nil {
			platformCount += s.Count
			if s.StudioName != "Platform / System" {
				t.Errorf("platform row named %q", s.StudioName)
			}
		} else {
			studioCount += s.Count
		}
	}
	if platformCount != 4 {
		t.Errorf("platform calls: got %d, want 4", platformCount)
	}
	if studioID != nil && studioCount != 2 {
		t.Errorf("studio calls: got %d, want 2", studioCount)
	}
}

func TestStatsDays(t *testing.T) {
	d := func(s string) time.Time { x, _ := time.Parse("2006-01-02", s); return x }
	// An explicit from/to pair: `to` is inclusive, so `until` is the start of the next day.
	if from, to := statsDays(d("2026-12-01"), d("2026-12-14").AddDate(0, 0, 1)); from != "2026-12-01" || to != "2026-12-14" {
		t.Errorf("explicit range: %s..%s", from, to)
	}
	// Default window ends "now": today (UTC) must be included.
	now := time.Date(2026, 12, 15, 13, 30, 0, 0, time.UTC)
	if from, to := statsDays(now.AddDate(0, 0, -30), now); from != "2026-11-15" || to != "2026-12-15" {
		t.Errorf("default range: %s..%s", from, to)
	}
}
