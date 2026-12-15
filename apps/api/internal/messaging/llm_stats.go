package messaging

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/projectx/api/internal/platform/httpx"
)

// parseStatsRange reads optional `from`/`to` query params (YYYY-MM-DD,
// inclusive on both ends) and returns the [since, until) window to query
// with. Defaults to the last 30 days when either is missing or invalid,
// matching this endpoint's previous hardcoded behavior.
func parseStatsRange(r *http.Request) (since, until time.Time) {
	now := time.Now()
	since = now.AddDate(0, 0, -30)
	until = now

	if from := r.URL.Query().Get("from"); from != "" {
		if t, err := time.Parse("2006-01-02", from); err == nil {
			since = t
		}
	}
	if to := r.URL.Query().Get("to"); to != "" {
		if t, err := time.Parse("2006-01-02", to); err == nil {
			// `to` is inclusive of that whole day, so query up to its
			// start-of-next-day.
			until = t.AddDate(0, 0, 1)
		}
	}
	return since, until
}

// LLMStat is one row of the aggregated LLM usage report.
type LLMStat struct {
	Provider     string  `json:"provider"`
	Model        string  `json:"model"`
	Count        int     `json:"count"`
	SuccessCount int     `json:"successCount"`
	AvgLatencyMs float64 `json:"avgLatencyMs"`
	TokensIn     int     `json:"tokensIn"`
	TokensOut    int     `json:"tokensOut"`
	CostUSD      float64 `json:"costUsd"`
	Date         string  `json:"date"` // YYYY-MM-DD
}

// LLMStudioStat represents aggregated usage for a single studio and model.
type LLMStudioStat struct {
	StudioID     *uuid.UUID `json:"studioId"`
	StudioName   string     `json:"studioName"`
	Provider     string     `json:"provider"`
	Model        string     `json:"model"`
	Count        int        `json:"count"`
	SuccessCount int        `json:"successCount"`
	AvgLatencyMs float64    `json:"avgLatencyMs"`
	TokensIn     int        `json:"tokensIn"`
	TokensOut    int        `json:"tokensOut"`
	CostUSD      float64    `json:"costUsd"`
}

// llmStatsDB is the part of pgx the report needs, so it runs the same against
// the pool (the handler) and a transaction (the tests).
type llmStatsDB interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// statsDays turns the [since, until) window into the inclusive range of UTC
// days the daily roll-up (llm_usage_daily) is keyed by. The report is
// day-granular, exactly as it was when it grouped by DATE(created_at).
func statsDays(since, until time.Time) (from, to string) {
	return since.UTC().Format("2006-01-02"), until.UTC().Add(-time.Nanosecond).Format("2006-01-02")
}

// queryLLMStatsByDay returns per-day, per-provider/model totals from the daily
// roll-up. It reads a few hundred rows however large llm_usage_logs grows; the
// roll-up is kept exact by a trigger (migration 20261215020001), so this is
// always current. Do NOT go back to aggregating llm_usage_logs here: at ~70k
// rows a day that scan took 5-14 s and blocked the super-admin home page.
func queryLLMStatsByDay(ctx context.Context, db llmStatsDB, fromDay, toDay string) ([]LLMStat, error) {
	rows, err := db.Query(ctx, `
		SELECT
			provider,
			model,
			SUM(request_count)::bigint                                     AS count,
			SUM(success_count)::bigint                                     AS success_count,
			COALESCE(SUM(latency_ms_sum)::float8 / NULLIF(SUM(request_count), 0), 0) AS avg_latency_ms,
			COALESCE(SUM(tokens_in), 0)::bigint                            AS tokens_in,
			COALESCE(SUM(tokens_out), 0)::bigint                           AS tokens_out,
			COALESCE(SUM(cost_usd), 0)                                     AS cost_usd,
			day
		FROM llm_usage_daily
		WHERE day >= $1::date AND day <= $2::date
		GROUP BY provider, model, day
		ORDER BY day DESC, count DESC
	`, fromDay, toDay)
	if err != nil {
		return nil, fmt.Errorf("query LLM stats: %w", err)
	}
	defer rows.Close()

	stats := make([]LLMStat, 0)
	for rows.Next() {
		var s LLMStat
		var day time.Time
		if err := rows.Scan(&s.Provider, &s.Model, &s.Count, &s.SuccessCount, &s.AvgLatencyMs, &s.TokensIn, &s.TokensOut, &s.CostUSD, &day); err != nil {
			return nil, fmt.Errorf("scan LLM stats: %w", err)
		}
		s.Date = day.Format("2006-01-02")
		stats = append(stats, s)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read LLM stats: %w", err)
	}
	return stats, nil
}

// queryLLMStatsByStudio returns per-studio, per-provider/model totals from the
// daily roll-up. Platform/system calls (nil studio in the roll-up) and calls
// from studios that have since been deleted both land in "Platform / System"
// with a null studioId, as before.
func queryLLMStatsByStudio(ctx context.Context, db llmStatsDB, fromDay, toDay string) ([]LLMStudioStat, error) {
	rows, err := db.Query(ctx, `
		SELECT
			s.id                                                           AS studio_id,
			COALESCE(s.name, 'Platform / System')                          AS studio_name,
			d.provider,
			d.model,
			SUM(d.request_count)::bigint                                   AS count,
			SUM(d.success_count)::bigint                                   AS success_count,
			COALESCE(SUM(d.latency_ms_sum)::float8 / NULLIF(SUM(d.request_count), 0), 0) AS avg_latency_ms,
			COALESCE(SUM(d.tokens_in), 0)::bigint                          AS tokens_in,
			COALESCE(SUM(d.tokens_out), 0)::bigint                         AS tokens_out,
			COALESCE(SUM(d.cost_usd), 0)                                   AS cost_usd
		FROM llm_usage_daily d
		LEFT JOIN studios s ON s.id = d.studio_id
		WHERE d.day >= $1::date AND d.day <= $2::date
		GROUP BY s.id, s.name, d.provider, d.model
		ORDER BY count DESC
	`, fromDay, toDay)
	if err != nil {
		return nil, fmt.Errorf("query LLM studio stats: %w", err)
	}
	defer rows.Close()

	out := make([]LLMStudioStat, 0)
	for rows.Next() {
		var ss LLMStudioStat
		if err := rows.Scan(&ss.StudioID, &ss.StudioName, &ss.Provider, &ss.Model, &ss.Count, &ss.SuccessCount, &ss.AvgLatencyMs, &ss.TokensIn, &ss.TokensOut, &ss.CostUSD); err != nil {
			return nil, fmt.Errorf("scan LLM studio stats: %w", err)
		}
		out = append(out, ss)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read LLM studio stats: %w", err)
	}
	return out, nil
}

// GetLLMStats godoc
//
//	@Summary		Get platform-wide LLM usage stats
//	@Description	Returns per-day, per-provider/model usage aggregates (request count, success count, average latency, token totals) for the given date range, as well as per-studio usage aggregations. Defaults to the last 30 days when `from`/`to` (YYYY-MM-DD) are omitted. Super-admin only, global platform-level view (no studio scope).
//	@Tags			Platform Stats
//	@Security		CookieAuth
//	@Produce		json
//	@Param			from	query	string	false	"Start date, inclusive (YYYY-MM-DD)"
//	@Param			to		query	string	false	"End date, inclusive (YYYY-MM-DD)"
//	@Success		200	{object}	map[string]interface{}
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/llm-stats [get]
func (h *Handler) GetLLMStats(w http.ResponseWriter, r *http.Request) {
	fromDay, toDay := statsDays(parseStatsRange(r))

	stats, err := queryLLMStatsByDay(r.Context(), h.svc.repo.pool, fromDay, toDay)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to query LLM stats")
		return
	}
	studioStats, err := queryLLMStatsByStudio(r.Context(), h.svc.repo.pool, fromDay, toDay)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to query LLM studio stats")
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"stats":       stats,
		"studioStats": studioStats,
	})
}

// SuperAdminRoutes mounts routes that require super-admin privileges and have
// no studio-scope (global platform-level views).
func (h *Handler) SuperAdminRoutes(r chi.Router) {
	r.Get("/llm-stats", h.GetLLMStats)
}
