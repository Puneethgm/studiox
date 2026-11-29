package messaging

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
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
	since, until := parseStatsRange(r)

	rows, err := h.svc.repo.pool.Query(r.Context(), `
		SELECT
			provider,
			model,
			COUNT(*)::int                                       AS count,
			SUM(CASE WHEN success THEN 1 ELSE 0 END)::int      AS success_count,
			COALESCE(AVG(latency_ms), 0)                       AS avg_latency_ms,
			COALESCE(SUM(tokens_in), 0)::int                   AS tokens_in,
			COALESCE(SUM(tokens_out), 0)::int                  AS tokens_out,
			COALESCE(SUM(cost_usd), 0)                          AS cost_usd,
			DATE(created_at)                                    AS date
		FROM llm_usage_logs
		WHERE created_at >= $1 AND created_at < $2
		GROUP BY provider, model, DATE(created_at)
		ORDER BY date DESC, count DESC
	`, since, until)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to query LLM stats")
		return
	}
	defer rows.Close()

	stats := make([]LLMStat, 0)
	for rows.Next() {
		var s LLMStat
		var date time.Time
		if err := rows.Scan(&s.Provider, &s.Model, &s.Count, &s.SuccessCount, &s.AvgLatencyMs, &s.TokensIn, &s.TokensOut, &s.CostUSD, &date); err != nil {
			continue
		}
		s.Date = date.Format("2006-01-02")
		stats = append(stats, s)
	}
	if err := rows.Err(); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to read LLM stats")
		return
	}

	// Query studio-level stats
	studioRows, err := h.svc.repo.pool.Query(r.Context(), `
		SELECT
			l.studio_id,
			COALESCE(s.name, 'Platform / System')               AS studio_name,
			l.provider,
			l.model,
			COUNT(*)::int                                       AS count,
			SUM(CASE WHEN l.success THEN 1 ELSE 0 END)::int      AS success_count,
			COALESCE(AVG(l.latency_ms), 0)                       AS avg_latency_ms,
			COALESCE(SUM(l.tokens_in), 0)::int                   AS tokens_in,
			COALESCE(SUM(l.tokens_out), 0)::int                  AS tokens_out,
			COALESCE(SUM(l.cost_usd), 0)                         AS cost_usd
		FROM llm_usage_logs l
		LEFT JOIN studios s ON s.id = l.studio_id
		WHERE l.created_at >= $1 AND l.created_at < $2
		GROUP BY l.studio_id, s.name, l.provider, l.model
		ORDER BY count DESC
	`, since, until)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to query LLM studio stats")
		return
	}
	defer studioRows.Close()

	studioStats := make([]LLMStudioStat, 0)
	for studioRows.Next() {
		var ss LLMStudioStat
		if err := studioRows.Scan(&ss.StudioID, &ss.StudioName, &ss.Provider, &ss.Model, &ss.Count, &ss.SuccessCount, &ss.AvgLatencyMs, &ss.TokensIn, &ss.TokensOut, &ss.CostUSD); err != nil {
			continue
		}
		studioStats = append(studioStats, ss)
	}
	if err := studioRows.Err(); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to read LLM studio stats")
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
