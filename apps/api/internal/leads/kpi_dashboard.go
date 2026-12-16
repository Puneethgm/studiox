package leads

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// ============================================================
// 2. AI activity & human effort reduction
// ============================================================

// CountOutboundMessagesBySourceKind counts outbound messages for
// studioID within bounds, grouped by source_kind (studio-kpi-dashboard
// task 2.1) — the building block for every AI-activity KPI. Scoped by
// studio_id + sent_at, matching messages' own idx_messages_studio_recent
// index (studio_id, sent_at DESC).
func (r *Repo) CountOutboundMessagesBySourceKind(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) (map[string]int, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT source_kind, count(*)
		FROM messages
		WHERE studio_id = $1 AND direction = 'outbound'
		  AND sent_at >= $2 AND sent_at < $3
		GROUP BY source_kind
	`, studioID, bounds.Start, bounds.End)
	if err != nil {
		return nil, fmt.Errorf("count outbound messages by source_kind: %w", err)
	}
	defer rows.Close()

	out := map[string]int{}
	for rows.Next() {
		var kind string
		var count int
		if err := rows.Scan(&kind, &count); err != nil {
			return nil, fmt.Errorf("scan source_kind count: %w", err)
		}
		out[kind] = count
	}
	return out, rows.Err()
}

// HumanHandoffRate returns the share (0..1) of conversations that sent
// at least one outbound message in bounds whose outbound messages
// include at least one human-sourced ("studio_user" — an actual staff
// member, not the deterministic "automation" source_kind) message
// (studio-kpi-dashboard task 2.2). Returns 0 if no conversation sent
// any outbound message in the period, rather than dividing by zero.
func (r *Repo) HumanHandoffRate(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) (float64, error) {
	total, handedOff, err := r.HumanHandoffCounts(ctx, studioID, bounds)
	if err != nil {
		return 0, err
	}
	if total == 0 {
		return 0, nil
	}
	return float64(handedOff) / float64(total), nil
}

// HumanHandoffCounts returns the two numbers HumanHandoffRate divides: how many
// conversations sent at least one outbound message in bounds, and how many of
// those included a staff ("studio_user") message. The dashboard shows both, so the
// rate is never presented without the total it comes from.
func (r *Repo) HumanHandoffCounts(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) (active, withStaff int, err error) {
	err = r.pool.QueryRow(ctx, `
		WITH active AS (
			SELECT DISTINCT conversation_id
			FROM messages
			WHERE studio_id = $1 AND direction = 'outbound'
			  AND sent_at >= $2 AND sent_at < $3
		)
		SELECT
			count(*),
			count(*) FILTER (
				WHERE EXISTS (
					SELECT 1 FROM messages m
					WHERE m.conversation_id = active.conversation_id
					  AND m.studio_id = $1 AND m.direction = 'outbound'
					  AND m.source_kind = 'studio_user'
					  AND m.sent_at >= $2 AND m.sent_at < $3
				)
			)
		FROM active
	`, studioID, bounds.Start, bounds.End).Scan(&active, &withStaff)
	if err != nil {
		return 0, 0, fmt.Errorf("human handoff counts: %w", err)
	}
	return active, withStaff, nil
}

// aiHoursSavedPerReply is a fixed estimate (studio-kpi-dashboard
// design.md: "a simple estimated multiplier, not a modeled metric") —
// not per-studio configurable, and explicitly labeled an estimate
// wherever it's shown.
const aiHoursSavedPerReplyMinutes = 4.0

// CountLeadsHandledByAIOnly counts leads whose conversations had at
// least one outbound message in bounds, none of which were
// human-sourced ("studio_user") — "handled by AI end-to-end" for the
// period (studio-kpi-dashboard task 2.3).
func (r *Repo) CountLeadsHandledByAIOnly(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) (int, error) {
	var count int
	err := r.pool.QueryRow(ctx, `
		SELECT count(DISTINCT c.lead_id)
		FROM conversations c
		WHERE c.studio_id = $1 AND c.lead_id IS NOT NULL
		  AND EXISTS (
			SELECT 1 FROM messages m
			WHERE m.conversation_id = c.id AND m.direction = 'outbound'
			  AND m.sent_at >= $2 AND m.sent_at < $3
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM messages m
			WHERE m.conversation_id = c.id AND m.direction = 'outbound'
			  AND m.source_kind = 'studio_user'
			  AND m.sent_at >= $2 AND m.sent_at < $3
		  )
	`, studioID, bounds.Start, bounds.End).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("count leads handled by ai only: %w", err)
	}
	return count, nil
}

// AITrendPoint is one bucket of the AI-replies trend chart.
type AITrendPoint struct {
	Label string `json:"label"`
	Value int    `json:"value"`
}

// trendBuckets is how many points the trend chart shows, regardless of
// period length — a fixed bucket count keeps the chart legible whether
// the period is a day or a year, same reasoning as GetDailyAnalytics
// capping at 90 days for a different reason (chart legibility).
const trendBuckets = 12

// GetAIActivityTrend buckets AI-sourced outbound messages into
// trendBuckets equal-width windows across bounds, for the AI-activity
// trend chart. Each bucket's label is a short time (hour) if the whole
// period spans a day or less, else a short date.
func (r *Repo) GetAIActivityTrend(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) ([]AITrendPoint, error) {
	span := bounds.End.Sub(bounds.Start)
	bucketWidth := span / trendBuckets

	rows, err := r.pool.Query(ctx, `
		WITH buckets AS (
			SELECT generate_series(0, $4 - 1) AS idx
		),
		counts AS (
			SELECT LEAST($4 - 1, floor(extract(epoch FROM (sent_at - $2::timestamptz)) / $5)::int) AS idx, count(*) AS cnt
			FROM messages
			WHERE studio_id = $1 AND direction = 'outbound' AND source_kind = 'ai'
			  AND sent_at >= $2 AND sent_at < $3
			GROUP BY idx
		)
		SELECT buckets.idx, COALESCE(counts.cnt, 0)
		FROM buckets LEFT JOIN counts ON counts.idx = buckets.idx
		ORDER BY buckets.idx
	`, studioID, bounds.Start, bounds.End, trendBuckets, bucketWidth.Seconds())
	if err != nil {
		return nil, fmt.Errorf("ai activity trend: %w", err)
	}
	defer rows.Close()

	shortPeriod := span <= 25*time.Hour
	out := make([]AITrendPoint, 0, trendBuckets)
	for rows.Next() {
		var idx, count int
		if err := rows.Scan(&idx, &count); err != nil {
			return nil, fmt.Errorf("scan ai activity trend: %w", err)
		}
		bucketStart := bounds.Start.Add(time.Duration(idx) * bucketWidth)
		label := bucketStart.Format("Jan 2")
		if shortPeriod {
			label = bucketStart.Format("3pm")
		}
		out = append(out, AITrendPoint{Label: label, Value: count})
	}
	return out, rows.Err()
}

// AIActivityKPI is the "AI activity & human effort reduction" section's
// payload for one period (studio-kpi-dashboard task 2.4).
type AIActivityKPI struct {
	AIRepliesSent       int     `json:"aiRepliesSent"`
	LeadsHandledByAI    int     `json:"leadsHandledByAI"`
	EstimatedHoursSaved float64 `json:"estimatedHoursSaved"`
	HumanHandoffRate    float64 `json:"humanHandoffRate"`
	// The totals behind HumanHandoffRate: conversations with an outbound message
	// in the period, and how many of them included a staff reply.
	ConversationsActive    int            `json:"conversationsActive"`
	ConversationsWithStaff int            `json:"conversationsWithStaff"`
	Trend                  []AITrendPoint `json:"trend"`
}

// GetAIActivityKPI assembles AIActivityKPI from CountOutboundMessagesBySourceKind,
// HumanHandoffRate, CountLeadsHandledByAIOnly, and GetAIActivityTrend (studio-kpi-dashboard task 2.4).
func (r *Repo) GetAIActivityKPI(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) (*AIActivityKPI, error) {
	bySourceKind, err := r.CountOutboundMessagesBySourceKind(ctx, studioID, bounds)
	if err != nil {
		return nil, err
	}
	convActive, convWithStaff, err := r.HumanHandoffCounts(ctx, studioID, bounds)
	if err != nil {
		return nil, err
	}
	handoffRate := 0.0
	if convActive > 0 {
		handoffRate = float64(convWithStaff) / float64(convActive)
	}
	leadsHandledByAI, err := r.CountLeadsHandledByAIOnly(ctx, studioID, bounds)
	if err != nil {
		return nil, err
	}
	trend, err := r.GetAIActivityTrend(ctx, studioID, bounds)
	if err != nil {
		return nil, err
	}

	aiReplies := bySourceKind["ai"]
	return &AIActivityKPI{
		AIRepliesSent:       aiReplies,
		LeadsHandledByAI:    leadsHandledByAI,
		EstimatedHoursSaved: float64(aiReplies) * aiHoursSavedPerReplyMinutes / 60,
		HumanHandoffRate:    handoffRate,
		ConversationsActive: convActive, ConversationsWithStaff: convWithStaff,
		Trend: trend,
	}, nil
}

// ============================================================
// 3. Broadcast & campaign analytics
// ============================================================
//
// design.md calls for this to reach into messaging's broadcast tables
// "via an injected repo dependency... rather than duplicating broadcast
// table knowledge in leads". In practice that's satisfied more simply:
// broadcast_campaign_recipients/outbound_jobs/messages/conversations
// all live in the same Postgres database as leads, so this queries
// them directly by table name via r.pool — no Go-level import of the
// messaging package is needed (and importing it here would create an
// import cycle: messaging already imports leads).

// BroadcastChannelStats is one channel's (whatsapp/email) broadcast
// performance for a period.
type BroadcastChannelStats struct {
	Channel      string  `json:"channel"`
	Sent         int     `json:"sent"`
	Responded    int     `json:"responded"`
	ResponseRate float64 `json:"responseRate"`
}

// GetBroadcastResponseStats computes, per channel_kind, how many
// broadcast sends actually went out in bounds and how many of those
// recipients' conversations received an inbound reply afterward
// (studio-kpi-dashboard task 3.1 / design.md's response-rate query
// shape). A recipient still "pending"/"failed" never had a real send
// and is excluded entirely — not counted in Sent, Responded, or the
// rate's denominator.
func (r *Repo) GetBroadcastResponseStats(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) ([]BroadcastChannelStats, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT
			bc.channel_kind,
			count(*) AS sent,
			count(*) FILTER (
				WHERE EXISTS (
					SELECT 1 FROM messages m
					WHERE m.conversation_id = oj.conversation_id
					  AND m.direction = 'inbound'
					  AND m.sent_at > oj.sent_at
				)
			) AS responded
		FROM broadcast_campaign_recipients bcr
		JOIN broadcast_campaigns bc ON bc.id = bcr.campaign_id
		JOIN outbound_jobs oj ON oj.id = bcr.outbound_job_id
		WHERE bc.studio_id = $1 AND bcr.status = 'enqueued'
		  AND oj.sent_at IS NOT NULL AND oj.sent_at >= $2 AND oj.sent_at < $3
		GROUP BY bc.channel_kind
	`, studioID, bounds.Start, bounds.End)
	if err != nil {
		return nil, fmt.Errorf("broadcast response stats: %w", err)
	}
	defer rows.Close()

	out := make([]BroadcastChannelStats, 0)
	for rows.Next() {
		var s BroadcastChannelStats
		var sent, responded int
		if err := rows.Scan(&s.Channel, &sent, &responded); err != nil {
			return nil, fmt.Errorf("scan broadcast response stats: %w", err)
		}
		s.Sent, s.Responded = sent, responded
		if sent > 0 {
			s.ResponseRate = float64(responded) / float64(sent)
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// BroadcastAttributedConversions is how many broadcast responses within
// bounds are attributed to a trial booking or a membership, per
// design.md's "Broadcast-attributed conversions follow the recipient's
// linked lead" requirement — a response whose conversation has no
// linked lead is never attributed to either.
type BroadcastAttributedConversions struct {
	ResponseToTrial  int `json:"responseToTrial"`
	ResponseToMember int `json:"responseToMember"`
}

// GetBroadcastAttributedConversions implements that requirement
// (studio-kpi-dashboard task 3.2): among broadcast recipients in bounds
// whose conversation received a reply, count the distinct leads (via
// conversations.lead_id) whose status is trial_booked or member.
// Counting distinct leads (not recipient rows) avoids double-counting
// if a lead was somehow targeted by more than one recipient row.
func (r *Repo) GetBroadcastAttributedConversions(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) (*BroadcastAttributedConversions, error) {
	out := &BroadcastAttributedConversions{}
	err := r.pool.QueryRow(ctx, `
		WITH responded_leads AS (
			SELECT DISTINCT c.lead_id
			FROM broadcast_campaign_recipients bcr
			JOIN broadcast_campaigns bc ON bc.id = bcr.campaign_id
			JOIN outbound_jobs oj ON oj.id = bcr.outbound_job_id
			JOIN conversations c ON c.id = oj.conversation_id
			WHERE bc.studio_id = $1 AND bcr.status = 'enqueued'
			  AND oj.sent_at IS NOT NULL AND oj.sent_at >= $2 AND oj.sent_at < $3
			  AND c.lead_id IS NOT NULL
			  AND EXISTS (
				SELECT 1 FROM messages m
				WHERE m.conversation_id = oj.conversation_id
				  AND m.direction = 'inbound' AND m.sent_at > oj.sent_at
			  )
		)
		SELECT
			count(*) FILTER (WHERE l.status = 'trial_booked'),
			count(*) FILTER (WHERE l.status = 'member')
		FROM responded_leads rl
		JOIN leads l ON l.id = rl.lead_id
	`, studioID, bounds.Start, bounds.End).Scan(&out.ResponseToTrial, &out.ResponseToMember)
	if err != nil {
		return nil, fmt.Errorf("broadcast attributed conversions: %w", err)
	}
	return out, nil
}

// ============================================================
// 4. Lead & conversion analytics, and AI-vs-human comparison
// ============================================================

// LeadConversionBucket is one hot/cold/trial-to-member bucket: how many
// converted within the period, out of how many total leads in that
// bucket (all-time, for this studio) — the same total/converted/rate
// shape AnalyticsSummary's existing ByCampaign/ByPlatform already use.
type LeadConversionBucket struct {
	Converted int     `json:"converted"`
	Total     int     `json:"total"`
	Rate      float64 `json:"rate"`
}

// CampaignConversion is one campaign's (= one public landing page's)
// lead/conversion totals for the dashboard's period — the same
// total/converted/rate shape LeadConversionBucket already uses, mirroring
// AnalyticsSummary's all-time ByCampaign but bounded to the KPI dashboard's
// selected period instead.
//
// A bucket can also represent an external leads sheet's landing page
// instead of a platform campaign (see GetExternalSheetConversionBreakdown):
// Slug is empty for those (sheets have no public landing-page slug) and
// IsExternalSheet is true, so the frontend can label them distinctly.
type CampaignConversion struct {
	Name            string  `json:"name"`
	Slug            string  `json:"slug"`
	Total           int     `json:"total"`
	Converted       int     `json:"converted"`
	Rate            float64 `json:"rate"`
	IsExternalSheet bool    `json:"isExternalSheet,omitempty"`
}

// PlatformConversion is one traffic source's (Instagram/TikTok/Facebook/
// Google/Paid Ads/Direct) lead/conversion totals for the dashboard's
// period — mirrors AnalyticsSummary's all-time ByPlatform, bounded to the
// KPI dashboard's selected period.
type PlatformConversion struct {
	Platform  string  `json:"platform"`
	Total     int     `json:"total"`
	Converted int     `json:"converted"`
	Rate      float64 `json:"rate"`
}

// LeadConversionKPI is the "Lead & conversion analytics" section's
// payload for one period (studio-kpi-dashboard task 4.1).
type LeadConversionKPI struct {
	HotToTrial    LeadConversionBucket `json:"hotToTrial"`
	ColdToTrial   LeadConversionBucket `json:"coldToTrial"`
	TrialToMember LeadConversionBucket `json:"trialToMember"`
	ByCampaign    []CampaignConversion `json:"byCampaign"`
	ByPlatform    []PlatformConversion `json:"byPlatform"`
}

// GetLeadConversionKPI implements task 4.1: hot/cold lead -> trial and
// trial -> member conversion, using leads.hot_lead/status/updated_at —
// updated_at is the existing conversion-timestamp proxy
// GetDailyAnalytics already relies on (design.md's accepted
// limitation), not a new status-history table.
func (r *Repo) GetLeadConversionKPI(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) (*LeadConversionKPI, error) {
	var hotTotal, coldTotal, purchasedTotal int
	var hotConverted, coldConverted, trialToMemberConverted int

	err := r.pool.QueryRow(ctx, `
		SELECT
			count(*) FILTER (WHERE hot_lead),
			count(*) FILTER (WHERE NOT hot_lead),
			count(*) FILTER (WHERE status IN ('trial_booked', 'member')),
			count(*) FILTER (WHERE hot_lead AND status IN ('trial_booked', 'member') AND updated_at >= $2 AND updated_at < $3),
			count(*) FILTER (WHERE NOT hot_lead AND status IN ('trial_booked', 'member') AND updated_at >= $2 AND updated_at < $3),
			count(*) FILTER (WHERE status = 'member' AND updated_at >= $2 AND updated_at < $3)
		FROM leads
		WHERE studio_id = $1
	`, studioID, bounds.Start, bounds.End).Scan(
		&hotTotal, &coldTotal, &purchasedTotal,
		&hotConverted, &coldConverted, &trialToMemberConverted,
	)
	if err != nil {
		return nil, fmt.Errorf("lead conversion kpi: %w", err)
	}

	rate := func(converted, total int) float64 {
		if total == 0 {
			return 0
		}
		return float64(converted) / float64(total)
	}

	byCampaign, err := r.GetCampaignConversionBreakdown(ctx, studioID, bounds)
	if err != nil {
		return nil, err
	}
	bySheet, err := r.GetExternalSheetConversionBreakdown(ctx, studioID, bounds)
	if err != nil {
		return nil, err
	}
	byCampaign = append(byCampaign, bySheet...)
	byPlatform, err := r.GetPlatformConversionBreakdown(ctx, studioID, bounds)
	if err != nil {
		return nil, err
	}

	return &LeadConversionKPI{
		HotToTrial:    LeadConversionBucket{Converted: hotConverted, Total: hotTotal, Rate: rate(hotConverted, hotTotal)},
		ColdToTrial:   LeadConversionBucket{Converted: coldConverted, Total: coldTotal, Rate: rate(coldConverted, coldTotal)},
		TrialToMember: LeadConversionBucket{Converted: trialToMemberConverted, Total: purchasedTotal, Rate: rate(trialToMemberConverted, purchasedTotal)},
		ByCampaign:    byCampaign,
		ByPlatform:    byPlatform,
	}, nil
}

// GetCampaignConversionBreakdown computes, for each of studioID's own
// campaigns, how many leads that campaign's public landing page
// (/l/{studioSlug}/{campaignSlug}) brought in during bounds and how many of
// those reached trial_booked or member — the KPI dashboard's bounded
// equivalent of AnalyticsSummary's all-time ByCampaign (repo.go's
// GetAnalytics, "7. Campaign metrics"). A campaign with zero leads in the
// period still appears, with Total 0, since the LEFT JOIN's bounds live in
// the ON clause rather than a WHERE filter.
//
// Leads imported via an external sheet (l.external_sheet_id set) are
// excluded here even though they technically carry a campaign_id too (the
// inbound sheets worker attributes every sheet-imported lead to the
// studio's single default/oldest-active campaign) — they get their own
// bucket from GetExternalSheetConversionBreakdown instead, and counting
// them here too would double-count them across both breakdowns and wrongly
// inflate that one campaign's numbers with leads its landing page never
// actually brought in.
func (r *Repo) GetCampaignConversionBreakdown(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) ([]CampaignConversion, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT
			c.name, c.slug,
			count(l.id) AS total,
			count(l.id) FILTER (WHERE l.status IN ('trial_booked', 'member')) AS converted
		FROM campaigns c
		LEFT JOIN leads l ON l.campaign_id = c.id AND l.created_at >= $2 AND l.created_at < $3
		                     AND l.external_sheet_id IS NULL
		WHERE c.studio_id = $1
		GROUP BY c.id, c.name, c.slug
		ORDER BY total DESC, c.name ASC
	`, studioID, bounds.Start, bounds.End)
	if err != nil {
		return nil, fmt.Errorf("campaign conversion breakdown: %w", err)
	}
	defer rows.Close()

	out := make([]CampaignConversion, 0)
	for rows.Next() {
		var cc CampaignConversion
		var total, converted int
		if err := rows.Scan(&cc.Name, &cc.Slug, &total, &converted); err != nil {
			return nil, fmt.Errorf("scan campaign conversion breakdown: %w", err)
		}
		cc.Total, cc.Converted = total, converted
		if total > 0 {
			cc.Rate = float64(converted) / float64(total)
		}
		out = append(out, cc)
	}
	return out, rows.Err()
}

// GetExternalSheetConversionBreakdown computes, for each of studioID's
// active external leads sheets that have a landing page name set, how many
// leads carry that sheet's ID on Lead.ExternalSheetID (set by the inbound
// sheets import worker) during bounds and how many of those reached
// trial_booked or member — the sheet-import analogue of
// GetCampaignConversionBreakdown's platform-campaign buckets. A sheet
// without a landing page name is skipped entirely: there's nothing
// meaningful to label the bucket with, and omitting it (rather than
// grouping it under a generic label) avoids silently merging unrelated
// sheets together. Buckets from this function are appended to
// GetCampaignConversionBreakdown's own buckets by GetLeadConversionKPI —
// they're both just "landing pages", platform campaigns and external
// sheets alike.
func (r *Repo) GetExternalSheetConversionBreakdown(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) ([]CampaignConversion, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT
			s.landing_page_name,
			count(l.id) AS total,
			count(l.id) FILTER (WHERE l.status IN ('trial_booked', 'member')) AS converted
		FROM studio_external_leads_sheet_settings s
		LEFT JOIN leads l ON l.external_sheet_id = s.id AND l.created_at >= $2 AND l.created_at < $3
		WHERE s.studio_id = $1 AND s.active AND s.landing_page_name != ''
		GROUP BY s.id, s.landing_page_name
		ORDER BY total DESC, s.landing_page_name ASC
	`, studioID, bounds.Start, bounds.End)
	if err != nil {
		return nil, fmt.Errorf("external sheet conversion breakdown: %w", err)
	}
	defer rows.Close()

	out := make([]CampaignConversion, 0)
	for rows.Next() {
		var cc CampaignConversion
		var total, converted int
		if err := rows.Scan(&cc.Name, &total, &converted); err != nil {
			return nil, fmt.Errorf("scan external sheet conversion breakdown: %w", err)
		}
		cc.Total, cc.Converted = total, converted
		cc.IsExternalSheet = true
		if total > 0 {
			cc.Rate = float64(converted) / float64(total)
		}
		out = append(out, cc)
	}
	return out, rows.Err()
}

// GetPlatformConversionBreakdown computes, per traffic source (classified
// from leads.source/referrer, same CASE expression as repo.go's GetAnalytics
// "8. Platform metrics"), how many of studioID's own leads arrived and
// converted during bounds — the KPI dashboard's bounded equivalent of
// AnalyticsSummary's all-time ByPlatform.
func (r *Repo) GetPlatformConversionBreakdown(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) ([]PlatformConversion, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT
			CASE
				WHEN lower(l.source) LIKE '%instagram%' OR lower(l.referrer) LIKE '%instagram.com%' OR lower(l.referrer) LIKE '%ig.me%' THEN 'Instagram'
				WHEN lower(l.source) LIKE '%tiktok%' OR lower(l.referrer) LIKE '%tiktok.com%' THEN 'TikTok'
				WHEN lower(l.source) LIKE '%youtube%' OR lower(l.referrer) LIKE '%youtube.com%' OR lower(l.referrer) LIKE '%youtu.be%' THEN 'YouTube'
				WHEN lower(l.source) LIKE '%facebook%' OR lower(l.referrer) LIKE '%facebook.com%' OR lower(l.source) LIKE '%messenger%' OR lower(l.referrer) LIKE '%m.me%' THEN 'Facebook'
				WHEN lower(l.source) LIKE '%google%' OR lower(l.referrer) LIKE '%google.com%' OR lower(l.source) LIKE '%seo%' THEN 'Google / SEO'
				WHEN lower(l.source) LIKE '%ad%' OR lower(l.referrer) LIKE '%ad%' OR lower(l.referrer) LIKE '%gclid%' OR l.source = 'public_form' THEN 'Paid Ads'
				ELSE 'Direct / Organic'
			END AS platform,
			count(*) AS total,
			count(*) FILTER (WHERE l.status IN ('trial_booked', 'member')) AS converted
		FROM leads l
		WHERE l.studio_id = $1 AND l.created_at >= $2 AND l.created_at < $3
		GROUP BY platform
		ORDER BY total DESC, platform ASC
	`, studioID, bounds.Start, bounds.End)
	if err != nil {
		return nil, fmt.Errorf("platform conversion breakdown: %w", err)
	}
	defer rows.Close()

	out := make([]PlatformConversion, 0)
	for rows.Next() {
		var pc PlatformConversion
		var total, converted int
		if err := rows.Scan(&pc.Platform, &total, &converted); err != nil {
			return nil, fmt.Errorf("scan platform conversion breakdown: %w", err)
		}
		pc.Total, pc.Converted = total, converted
		if total > 0 {
			pc.Rate = float64(converted) / float64(total)
		}
		out = append(out, pc)
	}
	return out, rows.Err()
}

// AIVsHumanGroup is one side (AI-assisted or human-handled) of the
// comparison for a period.
type AIVsHumanGroup struct {
	Leads           int     `json:"leads"`
	TrialBookedRate float64 `json:"trialBookedRate"`
	MemberRate      float64 `json:"memberRate"`
}

// AIVsHumanComparisonKPI is the "AI-assisted vs non-AI performance"
// section's payload for one period (studio-kpi-dashboard task 4.2).
type AIVsHumanComparisonKPI struct {
	AIAssisted   AIVsHumanGroup `json:"aiAssisted"`
	HumanHandled AIVsHumanGroup `json:"humanHandled"`
}

// GetAIVsHumanComparisonKPI implements task 4.2: a lead is classified
// AI-assisted if any outbound message on its conversation(s) within
// the period has source_kind = 'ai', else human-handled — matching
// spec's "A lead is classified AI-assisted or human-handled from
// message history" requirement. A lead with zero outbound messages in
// the period is excluded from both groups entirely, not counted as
// human-handled.
func (r *Repo) GetAIVsHumanComparisonKPI(ctx context.Context, studioID uuid.UUID, bounds PeriodBounds) (*AIVsHumanComparisonKPI, error) {
	var aiLeads, aiTrial, aiMember, humanLeads, humanTrial, humanMember int

	err := r.pool.QueryRow(ctx, `
		WITH lead_activity AS (
			SELECT c.lead_id, bool_or(m.source_kind = 'ai') AS has_ai
			FROM conversations c
			JOIN messages m ON m.conversation_id = c.id
			WHERE c.studio_id = $1 AND c.lead_id IS NOT NULL
			  AND m.direction = 'outbound' AND m.sent_at >= $2 AND m.sent_at < $3
			GROUP BY c.lead_id
		)
		SELECT
			count(*) FILTER (WHERE la.has_ai),
			count(*) FILTER (WHERE la.has_ai AND l.status IN ('trial_booked', 'member')),
			count(*) FILTER (WHERE la.has_ai AND l.status = 'member'),
			count(*) FILTER (WHERE NOT la.has_ai),
			count(*) FILTER (WHERE NOT la.has_ai AND l.status IN ('trial_booked', 'member')),
			count(*) FILTER (WHERE NOT la.has_ai AND l.status = 'member')
		FROM lead_activity la
		JOIN leads l ON l.id = la.lead_id
	`, studioID, bounds.Start, bounds.End).Scan(
		&aiLeads, &aiTrial, &aiMember, &humanLeads, &humanTrial, &humanMember,
	)
	if err != nil {
		return nil, fmt.Errorf("ai vs human comparison kpi: %w", err)
	}

	rate := func(n, total int) float64 {
		if total == 0 {
			return 0
		}
		return float64(n) / float64(total)
	}

	return &AIVsHumanComparisonKPI{
		AIAssisted:   AIVsHumanGroup{Leads: aiLeads, TrialBookedRate: rate(aiTrial, aiLeads), MemberRate: rate(aiMember, aiLeads)},
		HumanHandled: AIVsHumanGroup{Leads: humanLeads, TrialBookedRate: rate(humanTrial, humanLeads), MemberRate: rate(humanMember, humanLeads)},
	}, nil
}

// ============================================================
// 5. Endpoint aggregation
// ============================================================

// BroadcastKPI is the "Broadcast & campaign analytics" section's
// payload for one period: sends/responses by channel plus
// broadcast-attributed conversions.
type BroadcastKPI struct {
	ByChannel        []BroadcastChannelStats `json:"byChannel"`
	ResponseToTrial  int                     `json:"responseToTrial"`
	ResponseToMember int                     `json:"responseToMember"`
}

// KPIDashboard is the full aggregated payload for
// GET /api/v1/studios/{studioId}/kpi-dashboard (studio-kpi-dashboard
// task 5.1) — one call assembling tasks 2-4's four sections for a
// single selected period.
type KPIDashboard struct {
	Period         PeriodKey              `json:"period"`
	PeriodStart    time.Time              `json:"periodStart"`
	PeriodEnd      time.Time              `json:"periodEnd"`
	AIActivity     AIActivityKPI          `json:"aiActivity"`
	Broadcast      BroadcastKPI           `json:"broadcast"`
	LeadConversion LeadConversionKPI      `json:"leadConversion"`
	AIVsHuman      AIVsHumanComparisonKPI `json:"aiVsHuman"`
}

// GetKPIDashboard assembles the full dashboard payload for studioID and
// period, computing period's boundaries from ref (normally time.Now();
// a parameter so tests can pin it).
func (r *Repo) GetKPIDashboard(ctx context.Context, studioID uuid.UUID, period PeriodKey, ref time.Time) (*KPIDashboard, error) {
	if !period.Valid() {
		return nil, fmt.Errorf("invalid period %q", period)
	}
	return r.getKPIDashboardForBounds(ctx, studioID, period, ComputePeriodBounds(period, ref))
}

// PeriodCustom labels a KPIDashboard response built from an explicit
// start/end range (GetKPIDashboardCustomRange) rather than one of
// PeriodKey's calendar periods — not accepted by ComputePeriodBounds or
// Valid(), only ever set on an already-assembled response.
const PeriodCustom PeriodKey = "custom"

// GetKPIDashboardCustomRange is GetKPIDashboard for an explicit
// [start, end) range instead of a calendar period — the dashboard's
// "Custom" date option.
func (r *Repo) GetKPIDashboardCustomRange(ctx context.Context, studioID uuid.UUID, start, end time.Time) (*KPIDashboard, error) {
	return r.getKPIDashboardForBounds(ctx, studioID, PeriodCustom, PeriodBounds{Start: start, End: end})
}

func (r *Repo) getKPIDashboardForBounds(ctx context.Context, studioID uuid.UUID, period PeriodKey, bounds PeriodBounds) (*KPIDashboard, error) {
	aiActivity, err := r.GetAIActivityKPI(ctx, studioID, bounds)
	if err != nil {
		return nil, fmt.Errorf("kpi dashboard: ai activity: %w", err)
	}
	byChannel, err := r.GetBroadcastResponseStats(ctx, studioID, bounds)
	if err != nil {
		return nil, fmt.Errorf("kpi dashboard: broadcast response stats: %w", err)
	}
	attributedConversions, err := r.GetBroadcastAttributedConversions(ctx, studioID, bounds)
	if err != nil {
		return nil, fmt.Errorf("kpi dashboard: broadcast attributed conversions: %w", err)
	}
	leadConversion, err := r.GetLeadConversionKPI(ctx, studioID, bounds)
	if err != nil {
		return nil, fmt.Errorf("kpi dashboard: lead conversion: %w", err)
	}
	aiVsHuman, err := r.GetAIVsHumanComparisonKPI(ctx, studioID, bounds)
	if err != nil {
		return nil, fmt.Errorf("kpi dashboard: ai vs human: %w", err)
	}

	return &KPIDashboard{
		Period:      period,
		PeriodStart: bounds.Start,
		PeriodEnd:   bounds.End,
		AIActivity:  *aiActivity,
		Broadcast: BroadcastKPI{
			ByChannel:        byChannel,
			ResponseToTrial:  attributedConversions.ResponseToTrial,
			ResponseToMember: attributedConversions.ResponseToMember,
		},
		LeadConversion: *leadConversion,
		AIVsHuman:      *aiVsHuman,
	}, nil
}
