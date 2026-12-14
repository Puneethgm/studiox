package leads

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-pdf/fpdf"
	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"

	"github.com/projectx/api/internal/identity"
	"github.com/projectx/api/internal/platform/config"
	"github.com/projectx/api/internal/platform/httpx"
)

type Handler struct {
	svc        *Service
	publicBase string
}

func NewHandler(svc *Service, cfg config.Config) *Handler {
	return &Handler{svc: svc, publicBase: cfg.PublicFormBaseURL}
}

// AdminRoutes are mounted UNDER /admin/studios/{studioId} and require an
// authenticated user. Authorization (super_admin OR matching studio_admin) is
// enforced by resolveStudioID below.
func (h *Handler) AdminRoutes(r chi.Router) {
	r.Get("/campaigns", h.listCampaigns)
	r.Post("/campaigns", h.createCampaign)
	r.Get("/campaigns/{id}", h.getCampaign)
	r.Patch("/campaigns/{id}", h.patchCampaign)

	r.Get("/leads", h.listLeads)
	r.Get("/leads/export", h.exportLeads)
	r.Get("/leads/stats", h.leadStats)
	r.Get("/analytics", h.getAnalytics)
	r.Get("/analytics/daily", h.getDailyAnalytics)
	r.Get("/analytics/converted-leads", h.exportConvertedLeads)
	r.Get("/kpi-dashboard", h.getKPIDashboard)
	r.Get("/kpi-dashboard/export.csv", h.exportKPIDashboardCSV)
	r.Get("/kpi-dashboard/export.pdf", h.exportKPIDashboardPDF)
	r.Get("/full-report.pdf", h.exportStudioFullReportPDF)
	r.Get("/leads/sheets-settings", h.getSheetsSettings)
	r.Post("/leads/sheets-settings", h.saveSheetsSettings)
	r.Get("/leads/external-sheet-settings", h.getExternalLeadsSheetSettings)
	r.Post("/leads/external-sheet-settings", h.saveExternalLeadsSheetSettings)
	r.Get("/leads/external-sheets", h.listExternalLeadsSheets)
	r.Post("/leads/external-sheets", h.createExternalLeadsSheet)
	r.Put("/leads/external-sheets/{sheetId}", h.updateExternalLeadsSheet)
	r.Delete("/leads/external-sheets/{sheetId}", h.deleteExternalLeadsSheet)
	r.Post("/leads/import", h.importLeads)
	r.Post("/leads/auto-contact/enable", h.enableAutoContactForStatus)
	r.Get("/leads/sources", h.listUniqueSources)
	r.Get("/leads/tags", h.listUniqueTags)
	r.Get("/leads/birthdays-calendar", h.listLeadBirthdaysCalendar)
	r.Get("/birthday-approvals", h.listBirthdayApprovals)
	r.Patch("/birthday-approvals/{id}", h.patchBirthdayApproval)
	r.Post("/leads", h.createLead)
	r.Get("/leads/{id}", h.getLead)
	r.Patch("/leads/{id}", h.patchLead)
	r.Delete("/leads/{id}", h.deleteLead)
	r.Patch("/leads/{id}/dnd", h.setLeadDND)
}

// SuperAdminRoutes mounts routes that are super-admin only and span
// multiple studios, so (unlike AdminRoutes) they have no {studioId} path
// segment and must not use resolveStudioID. Mounted directly under
// "/admin" in main.go, which already wraps that whole group in
// identity.RequireRole(identity.RoleSuperAdmin) — same pattern as
// messaging.Handler.SuperAdminRoutes.
func (h *Handler) SuperAdminRoutes(r chi.Router) {
	r.Get("/full-reports.pdf", h.exportStudiosFullReportPDF)
}

// PublicRoutes are unauthenticated.
//
//	GET  /public/studios/{studioSlug}/campaigns/{campaignSlug}
//	POST /public/studios/{studioSlug}/campaigns/{campaignSlug}/leads
//	POST /public/studios/{studioSlug}/trial-signup
func (h *Handler) PublicRoutes(r chi.Router) {
	r.Get("/public/studios/{studioSlug}/campaigns/{campaignSlug}", h.publicCampaign)
	r.Post("/public/studios/{studioSlug}/campaigns/{campaignSlug}/leads", h.publicSubmit)
	r.Patch("/public/leads/{leadId}/trial-slot", h.publicBookSlot)
	r.Post("/public/studios/{studioSlug}/trial-signup", h.publicTrialSignup)
}

// resolveStudioID returns the effective studio_id for the request and
// short-circuits with the right error response if forbidden.
func (h *Handler) resolveStudioID(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	c := identity.MustClaims(r.Context())

	// Super admins can access any studio via URL param. These handlers are
	// mounted both under /studios/{studioId} (always has the param) and
	// directly under /admin (never does — chi can't match an empty segment
	// there, so an empty studioIDStr can only mean this route). At the
	// latter mount, uuid.Nil means "all studios" — the repo layer (see
	// leads.Repo.Stats/GetAnalytics) already branches on it for that.
	if c.IsSuper() {
		studioIDStr := chi.URLParam(r, "studioId")
		if studioIDStr == "" {
			return uuid.Nil, true
		}
		studioID, err := uuid.Parse(studioIDStr)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid studioId format")
			return uuid.Nil, false
		}
		return studioID, true
	}

	// Studio admins use their bound studio
	if c.StudioID == nil {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "no studio bound to this user")
		return uuid.Nil, false
	}
	return *c.StudioID, true
}

// ----- admin: campaigns -----

type createCampaignReq struct {
	Slug         string   `json:"slug"`
	Name         string   `json:"name"`
	Description  string   `json:"description"`
	FitnessPlans []string `json:"fitnessPlans"`
}

type campaignRes struct {
	Campaign
	ShareURL string `json:"shareUrl"`
}

// createCampaign godoc
//
//	@Summary		Create a campaign
//	@Description	Creates a new campaign (slug, name, description, fitness plans) for the resolved studio and returns it with its public share URL. Mounted at both the super-admin prefix and the studio-scoped prefix. resolveStudioID reads `studioId` only from the URL path; the super-admin prefix below has no `{studioId}` path segment, so calling it there currently returns 400 studioId parameter required — the studio-scoped path is the only way this works today.
//	@Tags			Campaigns
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string				true	"Studio ID"
//	@Param			body		body		createCampaignReq	true	"Campaign fields"
//	@Success		201			{object}	campaignRes
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed or missing/invalid studioId"
//	@Failure		409			{object}	httpx.ErrorResponse	"slug already in use"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/campaigns [post]
//	@Router			/api/v1/studios/{studioId}/campaigns [post]
func (h *Handler) createCampaign(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	c := identity.MustClaims(r.Context())
	var req createCampaignReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	camp, errs, err := h.svc.CreateCampaign(r.Context(), studioID, c.UserID, CreateCampaignInput{
		Slug:         req.Slug,
		Name:         req.Name,
		Description:  req.Description,
		FitnessPlans: req.FitnessPlans,
	})
	if errs != nil {
		httpx.WriteValidationError(w, errs)
		return
	}
	if err != nil {
		if errors.Is(err, ErrSlugTaken) {
			httpx.WriteError(w, http.StatusConflict, "slug_taken", "slug already in use")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	// Re-fetch to include studio name/slug for shareUrl rendering.
	full, _ := h.svc.GetCampaign(r.Context(), studioID, camp.ID)
	if full == nil {
		full = camp
	}
	httpx.JSON(w, http.StatusCreated, h.toCampaignRes(full))
}

// listCampaigns godoc
//
//	@Summary		List campaigns
//	@Description	Lists campaigns for the resolved studio, paginated via `limit`/`offset` query params (default limit 50), each with its public share URL. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Campaigns
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			limit		query		int		false	"Max campaigns to return (default 50)"
//	@Param			offset		query		int		false	"Offset for pagination (default 0)"
//	@Success		200			{object}	map[string]interface{}	"{campaigns: campaignRes[], total: int}"
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/campaigns [get]
//	@Router			/api/v1/studios/{studioId}/campaigns [get]
func (h *Handler) listCampaigns(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	limitVal := 50
	if lStr := r.URL.Query().Get("limit"); lStr != "" {
		if val, err := strconv.Atoi(lStr); err == nil && val > 0 {
			limitVal = val
		}
	}
	offsetVal := 0
	if oStr := r.URL.Query().Get("offset"); oStr != "" {
		if val, err := strconv.Atoi(oStr); err == nil && val >= 0 {
			offsetVal = val
		}
	}

	list, total, err := h.svc.ListCampaigns(r.Context(), studioID, limitVal, offsetVal)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	out := make([]campaignRes, 0, len(list))
	for i := range list {
		out = append(out, h.toCampaignRes(&list[i]))
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"campaigns": out,
		"total":     total,
	})
}

// getCampaign godoc
//
//	@Summary		Get a campaign
//	@Description	Fetches a single campaign by ID for the resolved studio, including its public share URL. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Campaigns
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			id			path		string	true	"Campaign ID"
//	@Success		200			{object}	campaignRes
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId or invalid campaign id"
//	@Failure		404			{object}	httpx.ErrorResponse	"campaign not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/campaigns/{id} [get]
//	@Router			/api/v1/studios/{studioId}/campaigns/{id} [get]
func (h *Handler) getCampaign(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	camp, err := h.svc.GetCampaign(r.Context(), studioID, id)
	if err != nil {
		if errors.Is(err, ErrCampaignNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "campaign not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, h.toCampaignRes(camp))
}

type patchCampaignReq struct {
	Active       *bool     `json:"active"`
	FitnessPlans *[]string `json:"fitnessPlans"`
}

// patchCampaign godoc
//
//	@Summary		Update a campaign
//	@Description	Partially updates a campaign: `fitnessPlans` (replaces the list) and/or `active` (activate/deactivate). Either or both fields may be supplied; returns the campaign after applying the requested changes. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Campaigns
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string				true	"Studio ID"
//	@Param			id			path		string				true	"Campaign ID"
//	@Param			body		body		patchCampaignReq	true	"Fields to update"
//	@Success		200			{object}	campaignRes
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed, missing/invalid studioId, or invalid campaign id"
//	@Failure		404			{object}	httpx.ErrorResponse	"campaign not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/campaigns/{id} [patch]
//	@Router			/api/v1/studios/{studioId}/campaigns/{id} [patch]
func (h *Handler) patchCampaign(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req patchCampaignReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.FitnessPlans != nil {
		camp, errs, err := h.svc.UpdateCampaignFitnessPlans(r.Context(), studioID, id, *req.FitnessPlans)
		if errs != nil {
			httpx.WriteValidationError(w, errs)
			return
		}
		if err != nil {
			if errors.Is(err, ErrCampaignNotFound) {
				httpx.WriteError(w, http.StatusNotFound, "not_found", "campaign not found")
				return
			}
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
			return
		}
		if req.Active == nil {
			httpx.JSON(w, http.StatusOK, h.toCampaignRes(camp))
			return
		}
	}
	if req.Active != nil {
		if err := h.svc.SetCampaignActive(r.Context(), studioID, id, *req.Active); err != nil {
			if errors.Is(err, ErrCampaignNotFound) {
				httpx.WriteError(w, http.StatusNotFound, "not_found", "campaign not found")
				return
			}
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
			return
		}
	}
	camp, err := h.svc.GetCampaign(r.Context(), studioID, id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, h.toCampaignRes(camp))
}

// ----- admin: leads -----

// listLeads godoc
//
//	@Summary		List leads
//	@Description	Lists leads for the resolved studio with extensive optional filtering (campaign, status, attempt count, source, date range/duration, hot lead, contact made, trial purchased) plus free-text search and pagination. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId		path		string	true	"Studio ID"
//	@Param			campaignId		query		string	false	"Filter by campaign ID"
//	@Param			status			query		string	false	"Filter by a single lead status"
//	@Param			statuses		query		string	false	"Filter by comma-separated lead statuses"
//	@Param			maxAttempts		query		int		false	"Filter by maximum contact attempts"
//	@Param			source			query		string	false	"Filter by lead source"
//	@Param			startDate		query		string	false	"Filter: created on/after this date"
//	@Param			endDate			query		string	false	"Filter: created on/before this date"
//	@Param			duration		query		string	false	"Filter: created within the last N days, e.g. '30d'"
//	@Param			hotLead			query		bool	false	"Filter by hot-lead flag"
//	@Param			contactMade		query		bool	false	"Filter by contact-made flag"
//	@Param			trialPurchased	query		bool	false	"Filter by trial-purchased flag"
//	@Param			search			query		string	false	"Free-text search"
//	@Param			limit			query		int		false	"Max leads to return"
//	@Param			offset			query		int		false	"Offset for pagination"
//	@Success		200				{object}	map[string]interface{}	"{leads: Lead[], total: int}"
//	@Failure		400				{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500				{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads [get]
//	@Router			/api/v1/studios/{studioId}/leads [get]
//
// parseListLeadsFilter reads every filter listLeads and exportLeads both support, so the
// two can never drift apart.
func parseListLeadsFilter(q url.Values) ListLeadsFilter {
	f := ListLeadsFilter{}
	if v := q.Get("campaignId"); v != "" {
		id, err := uuid.Parse(v)
		if err == nil {
			f.CampaignID = &id
		}
	}
	if v := q.Get("status"); v != "" {
		s := LeadStatus(v)
		if s.Valid() {
			f.Status = &s
		}
	}
	if v := q.Get("statuses"); v != "" {
		parts := strings.Split(v, ",")
		for _, p := range parts {
			s := LeadStatus(p)
			if s.Valid() {
				f.Statuses = append(f.Statuses, s)
			}
		}
	}
	if v := q.Get("maxAttempts"); v != "" {
		n, err := strconv.Atoi(v)
		if err == nil {
			f.MaxAttempts = &n
		}
	}
	if v := q.Get("source"); v != "" {
		f.Source = v
	}
	if v := q.Get("tag"); v != "" {
		f.Tag = v
	}
	if v := q.Get("reminderDue"); v == "true" {
		f.ReminderDue = true
	}
	if v := q.Get("startDate"); v != "" {
		f.StartDate = v
	}
	if v := q.Get("endDate"); v != "" {
		f.EndDate = v
	}
	if v := q.Get("duration"); v != "" {
		v = strings.TrimSuffix(v, "d")
		n, err := strconv.Atoi(v)
		if err == nil {
			f.DurationDays = n
		}
	}
	if v := q.Get("hotLead"); v != "" {
		b, err := strconv.ParseBool(v)
		if err == nil {
			f.HotLead = &b
		}
	}
	if v := q.Get("contactMade"); v != "" {
		b, err := strconv.ParseBool(v)
		if err == nil {
			f.ContactMade = &b
		}
	}
	if v := q.Get("trialPurchased"); v != "" {
		b, err := strconv.ParseBool(v)
		if err == nil {
			f.TrialPurchased = &b
		}
	}
	if v := q.Get("limit"); v != "" {
		n, _ := strconv.Atoi(v)
		f.Limit = n
	}
	if v := q.Get("offset"); v != "" {
		n, _ := strconv.Atoi(v)
		f.Offset = n
	}
	if v := q.Get("search"); v != "" {
		f.Search = v
	}
	return f
}

func (h *Handler) listLeads(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	f := parseListLeadsFilter(r.URL.Query())

	list, total, err := h.svc.ListLeads(r.Context(), studioID, f)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"leads": list,
		"total": total,
	})
}

// exportLeadsMaxRows bounds a single export against an unexpectedly huge result set.
const exportLeadsMaxRows = 20000

// exportLeads streams every lead matching listLeads' filters as an .xlsx file, paging
// past the repo's 200-row-per-call cap until it has everything or hits exportLeadsMaxRows.
func (h *Handler) exportLeads(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	f := parseListLeadsFilter(r.URL.Query())
	f.Offset = 0

	var all []Lead
	for {
		f.Limit = 200
		f.Offset = len(all)
		page, total, err := h.svc.ListLeads(r.Context(), studioID, f)
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
			return
		}
		all = append(all, page...)
		if len(page) == 0 || len(all) >= total || len(all) >= exportLeadsMaxRows {
			break
		}
	}

	xf := excelize.NewFile()
	defer func() { _ = xf.Close() }()
	const sheet = "Leads"
	xf.SetSheetName(xf.GetSheetName(0), sheet)

	headers := []string{
		"Name", "Email", "Phone", "Campaign", "Source", "Attempts",
		"Last Contacted", "Needs Follow-up", "Hot Lead", "Trial Purchased",
		"Contact Made", "Status", "Created At", "Glofox Member ID",
	}
	for i, hdr := range headers {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		_ = xf.SetCellValue(sheet, cell, hdr)
	}

	const dateLayout = "2006-01-02 15:04"
	for i, l := range all {
		row := i + 2
		lastContacted := ""
		if l.LastContactedAt != nil {
			lastContacted = l.LastContactedAt.Format(dateLayout)
		}
		values := []any{
			l.Name, l.Email, l.Phone, l.CampaignName, l.Source, l.ContactAttempts,
			lastContacted, l.NeedsManualFollowup, l.HotLead, l.TrialPurchased,
			l.ContactMade, string(l.Status), l.CreatedAt.Format(dateLayout), l.GlofoxMemberID,
		}
		for col, v := range values {
			cell, _ := excelize.CoordinatesToCellName(col+1, row)
			_ = xf.SetCellValue(sheet, cell, v)
		}
	}

	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="leads-export-%s.xlsx"`, time.Now().Format("2006-01-02")))
	if err := xf.Write(w); err != nil {
		slog.Error("export leads: failed to write workbook", "studio_id", studioID, "err", err)
	}
}

// leadStats godoc
//
//	@Summary		Lead stats
//	@Description	Returns aggregate lead counts (total + breakdown by status) for the resolved studio, for pipeline widgets. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	LeadStats
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/stats [get]
//	@Router			/api/v1/studios/{studioId}/leads/stats [get]
func (h *Handler) leadStats(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	stats, err := h.svc.Stats(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, stats)
}

// getAnalytics godoc
//
//	@Summary		Lead analytics summary
//	@Description	Returns an analytics summary for the resolved studio over a time window. `duration` accepts '15d'/'30d'/'90d'/'365d' or any 'Nd' value; an explicit `startDate`/`endDate` range can also be supplied; omitting duration returns all-time. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			duration	query		string	false	"Time window, e.g. '30d' (default: all-time)"
//	@Param			startDate	query		string	false	"Explicit range start date"
//	@Param			endDate		query		string	false	"Explicit range end date"
//	@Success		200			{object}	AnalyticsSummary
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/analytics [get]
//	@Router			/api/v1/studios/{studioId}/analytics [get]
func (h *Handler) getAnalytics(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}

	durationStr := r.URL.Query().Get("duration")
	startDate := r.URL.Query().Get("startDate")
	endDate := r.URL.Query().Get("endDate")

	var durationDays int
	if strings.HasSuffix(durationStr, "d") {
		days, err := strconv.Atoi(strings.TrimSuffix(durationStr, "d"))
		if err == nil && days > 0 {
			durationDays = days
		}
	} else {
		switch durationStr {
		case "15d":
			durationDays = 15
		case "30d":
			durationDays = 30
		case "90d":
			durationDays = 90
		case "365d":
			durationDays = 365
		default:
			durationDays = 0 // all-time
		}
	}

	summary, err := h.svc.GetAnalytics(r.Context(), studioID, durationDays, startDate, endDate)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, summary)
}

// exportConvertedLeads godoc
//
//	@Summary		Download converted-leads report
//	@Description	Streams every lead that reached trial_booked or member within the same duration/startDate/endDate window getAnalytics accepts, as a .pdf file — the row-level breakdown behind the dashboard's Conversion Rate figure.
//	@Tags			Leads
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			duration	query	string	false	"Time window, e.g. '30d' (default: all-time)"
//	@Param			startDate	query	string	false	"Explicit range start date"
//	@Param			endDate		query	string	false	"Explicit range end date"
//	@Success		200	{file}	binary
//	@Failure		400	{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/analytics/converted-leads [get]
func (h *Handler) exportConvertedLeads(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}

	durationStr := r.URL.Query().Get("duration")
	startDate := r.URL.Query().Get("startDate")
	endDate := r.URL.Query().Get("endDate")

	var durationDays int
	if strings.HasSuffix(durationStr, "d") {
		days, err := strconv.Atoi(strings.TrimSuffix(durationStr, "d"))
		if err == nil && days > 0 {
			durationDays = days
		}
	} else {
		switch durationStr {
		case "15d":
			durationDays = 15
		case "30d":
			durationDays = 30
		case "90d":
			durationDays = 90
		case "365d":
			durationDays = 365
		default:
			durationDays = 0 // all-time
		}
	}

	converted, err := h.svc.GetConvertedLeads(r.Context(), studioID, durationDays, startDate, endDate)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}

	// Studio name/contact email for the report header — best-effort: a
	// lookup failure shouldn't block the report, it just falls back to
	// showing the raw ID (still fully traceable).
	studioHeader, err := h.svc.GetStudioHeader(r.Context(), studioID)
	if err != nil {
		slog.Warn("export converted leads: studio header lookup failed, falling back to ID only", "studio_id", studioID, "err", err)
	}

	// Same aggregate figures the dashboard's Detailed Analytics section
	// shows, over the same window — best-effort for the same reason as
	// the studio header above.
	summary, summaryErr := h.svc.GetAnalytics(r.Context(), studioID, durationDays, startDate, endDate)
	if summaryErr != nil {
		slog.Warn("export converted leads: analytics summary fetch failed, report will omit it", "studio_id", studioID, "err", summaryErr)
	}

	rangeLabel := "All time"
	switch {
	case startDate != "" || endDate != "":
		rangeLabel = fmt.Sprintf("%s to %s", orDash(startDate), orDash(endDate))
	case durationDays > 0:
		rangeLabel = fmt.Sprintf("Last %d days", durationDays)
	}

	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetTitle("Converted Leads Report", false)
	pdf.AddPage()

	pdf.SetFont("Helvetica", "B", 16)
	pdf.CellFormat(0, 10, "Converted Leads Report", "", 1, "L", false, 0, "")
	pdf.SetFont("Helvetica", "B", 12)
	if studioHeader.Name != "" {
		pdf.CellFormat(0, 7, studioHeader.Name, "", 1, "L", false, 0, "")
	}
	pdf.SetFont("Helvetica", "", 10)
	if studioHeader.ContactEmail != "" {
		pdf.CellFormat(0, 6, studioHeader.ContactEmail, "", 1, "L", false, 0, "")
	}
	pdf.SetFont("Helvetica", "", 9)
	pdf.SetTextColor(120, 120, 120)
	pdf.CellFormat(0, 5, fmt.Sprintf("Studio ID: %s", studioID), "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	pdf.SetFont("Helvetica", "", 10)
	pdf.CellFormat(0, 6, fmt.Sprintf("Date range: %s", rangeLabel), "", 1, "L", false, 0, "")
	pdf.CellFormat(0, 6, fmt.Sprintf("Generated: %s", time.Now().Format("2006-01-02 15:04")), "", 1, "L", false, 0, "")
	pdf.Ln(4)

	if summary != nil {
		pdf.SetFont("Helvetica", "B", 13)
		pdf.CellFormat(0, 8, "Analytics Summary", "", 1, "L", false, 0, "")
		pdf.Ln(1)

		statLabels := []string{"Total Leads", "Conversion Rate", "Connection Rate", "Dropped Rate", "Paused Rate"}
		statValues := []string{
			strconv.Itoa(summary.TotalLeads),
			fmt.Sprintf("%.1f%%", summary.ConversionRate),
			fmt.Sprintf("%.1f%%", summary.ConnectionRate),
			fmt.Sprintf("%.1f%%", summary.DroppedRate),
			fmt.Sprintf("%.1f%%", summary.PausedRate),
		}
		statColWidth := 38.0
		pdf.SetFont("Helvetica", "B", 9)
		pdf.SetFillColor(230, 230, 230)
		for _, lbl := range statLabels {
			pdf.CellFormat(statColWidth, 7, lbl, "1", 0, "C", true, 0, "")
		}
		pdf.Ln(-1)
		pdf.SetFont("Helvetica", "", 10)
		for _, v := range statValues {
			pdf.CellFormat(statColWidth, 7, v, "1", 0, "C", false, 0, "")
		}
		pdf.Ln(-1)
		pdf.Ln(5)

		renderBreakdownTable(pdf, "Campaign Conversions", []string{"Campaign", "Total Leads", "Conversions", "Conv. Rate"},
			len(summary.ByCampaign), func(i int) []string {
				c := summary.ByCampaign[i]
				return []string{c.Name, strconv.Itoa(c.TotalLeads), strconv.Itoa(c.ConvertedLeads), fmt.Sprintf("%.1f%%", c.ConversionRate)}
			})
		pdf.Ln(5)

		renderBreakdownTable(pdf, "Acquisition Channels", []string{"Platform", "Total Leads", "Conversions", "Conv. Rate"},
			len(summary.ByPlatform), func(i int) []string {
				p := summary.ByPlatform[i]
				return []string{p.Platform, strconv.Itoa(p.TotalLeads), strconv.Itoa(p.ConvertedLeads), fmt.Sprintf("%.1f%%", p.ConversionRate)}
			})
		pdf.Ln(5)
	}

	pdf.SetFont("Helvetica", "B", 13)
	pdf.CellFormat(0, 8, fmt.Sprintf("Converted Leads (%d)", len(converted)), "", 1, "L", false, 0, "")
	pdf.Ln(1)

	colWidths := []float64{45, 55, 30, 25, 35}
	headers := []string{"Name", "Email", "Phone", "Status", "Converted At"}
	pdf.SetFont("Helvetica", "B", 10)
	pdf.SetFillColor(230, 230, 230)
	for i, hdr := range headers {
		pdf.CellFormat(colWidths[i], 8, hdr, "1", 0, "L", true, 0, "")
	}
	pdf.Ln(-1)

	const dateLayout = "2006-01-02 15:04"
	pdf.SetFont("Helvetica", "", 9)
	for _, cl := range converted {
		row := []string{cl.Name, cl.Email, cl.Phone, string(cl.Status), cl.ConvertedAt.Format(dateLayout)}
		for i, v := range row {
			pdf.CellFormat(colWidths[i], 7, v, "1", 0, "L", false, 0, "")
		}
		pdf.Ln(-1)
	}

	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="converted-leads-%s.pdf"`, time.Now().Format("2006-01-02")))
	if err := pdf.Output(w); err != nil {
		slog.Error("export converted leads: failed to write pdf", "studio_id", studioID, "err", err)
	}
}

// renderBreakdownTable renders one of the Analytics Summary's by-campaign/
// by-platform tables — same column shape, just a different row source, so
// exportConvertedLeads doesn't repeat this cell-layout code twice.
func renderBreakdownTable(pdf *fpdf.Fpdf, title string, headers []string, rowCount int, row func(i int) []string) {
	pdf.SetFont("Helvetica", "B", 11)
	pdf.CellFormat(0, 7, title, "", 1, "L", false, 0, "")

	colWidths := []float64{70, 35, 35, 35}
	pdf.SetFont("Helvetica", "B", 9)
	pdf.SetFillColor(230, 230, 230)
	for i, hdr := range headers {
		pdf.CellFormat(colWidths[i], 7, hdr, "1", 0, "L", true, 0, "")
	}
	pdf.Ln(-1)

	pdf.SetFont("Helvetica", "", 9)
	if rowCount == 0 {
		pdf.CellFormat(175, 7, "No data for this period", "1", 1, "L", false, 0, "")
		return
	}
	for i := 0; i < rowCount; i++ {
		for j, v := range row(i) {
			pdf.CellFormat(colWidths[j], 7, v, "1", 0, "L", false, 0, "")
		}
		pdf.Ln(-1)
	}
}

// reportColor values match the exact per-row colors the real on-screen KPI
// dashboard uses (apps/web .../kpi/page.tsx's BarTrack `color` props and
// apps/web .../admin/studios/charts.tsx's SITE palette) — read directly from
// those files, not guessed, per studio-kpi-dashboard-pdf-charts task.
var (
	reportColorGrid         = [3]int{236, 232, 226} // SITE.grid — bar track background
	reportColorBroadcast    = [3]int{3, 105, 161}   // page.tsx broadcast channel BarTrack
	reportColorHotToTrial   = [3]int{155, 216, 169} // page.tsx leadConversion "Hot → trial" (SITE.green)
	reportColorColdToTrial  = [3]int{211, 227, 248} // page.tsx leadConversion "Cold → trial"
	reportColorTrialToMem   = [3]int{242, 54, 107}  // page.tsx leadConversion "Trial → member"
	reportColorCampaign     = [3]int{184, 202, 245} // page.tsx byCampaign BarTrack (SITE.lavender)
	reportColorAIAssisted   = [3]int{184, 202, 245} // page.tsx AI-assisted BarTrack (SITE.lavender)
	reportColorHumanHandled = [3]int{18, 19, 24}    // page.tsx human-handled BarTrack (near-black)
	// reportPlatformCycle is the fixed small palette platform-breakdown bars
	// cycle through when there are more platforms than colors, reusing the
	// site's own palette (charts.tsx's SITE) the way `plans` already cycles
	// colors per subscription plan — platform names aren't a fixed enum, so
	// unlike the single-color broadcast/campaign bars each platform gets its
	// own color, assigned by position after GetPlatformConversionBreakdown's
	// existing "total DESC" ordering.
	reportPlatformCycle = [][3]int{
		{155, 216, 169}, // SITE.green
		{184, 202, 245}, // SITE.lavender
		{249, 195, 168}, // SITE.coral
		{253, 233, 155}, // SITE.yellow
		{246, 185, 205}, // SITE.rose
		{207, 235, 214}, // SITE.mint
		{239, 231, 217}, // SITE.sand
	}
)

// ensureSpace calls pdf.AddPage() if the remaining space on the current
// page (down to the bottom margin) is less than neededHeight mm — used
// before embedding a chart image or a multi-row bar-chart block so a
// borderline-full page doesn't cut one off mid-way across the page break
// fpdf would otherwise insert automatically mid-table.
func ensureSpace(pdf *fpdf.Fpdf, neededHeight float64) {
	_, pageH := pdf.GetPageSize()
	_, _, _, bottom := pdf.GetMargins()
	if pdf.GetY()+neededHeight > pageH-bottom {
		pdf.AddPage()
	}
}

// reportBarRowHeight/reportBarRowLabelW/reportBarRowTrackW are the fixed
// layout constants renderBarRow and its callers below use to lay out each
// row's label, track, and value text, so every bar-row block in the report
// lines up the same way.
const (
	reportBarRowHeight = 7.0
	reportBarRowLabelW = 55.0
	reportBarRowTrackW = 90.0
	reportBarRowValueW = 20.0
)

// renderBarRow draws one horizontal proportional bar — a label, a light
// "track" background the full width of a 100% bar, a colored foreground bar
// filling frac (0..1) of that track, and a trailing value label — at the
// current cursor position, advancing it by one row's height. This mirrors
// the on-screen dashboard's BarTrack component (kpi/page.tsx), but as a
// direct fpdf vector Rect rather than a baked-into-a-raster-PNG bar: unlike
// renderAITrendChartPNG/renderAIVsHumanBarChartPNG (kept as PNG images,
// matching kpi_dashboard_chart.go's existing technique, since those need a
// line/area/point shapes a flat Rect can't draw), a plain proportional bar
// with a text label next to it is both simpler and more reliably aligned to
// its label when drawn as native fpdf shapes+text than by baking text into
// a bitmap with no font library on hand — so for the broadcast/lead-
// conversion/platform/campaign sections below, this is the "your call"
// implementation picked over a PNG.
func renderBarRow(pdf *fpdf.Fpdf, label string, frac float64, valueLabel string, col [3]int) {
	x, y := pdf.GetX(), pdf.GetY()
	pdf.SetFont("Helvetica", "", 9)
	pdf.CellFormat(reportBarRowLabelW, reportBarRowHeight, label, "", 0, "L", false, 0, "")

	barX := x + reportBarRowLabelW
	barTop := y + 1.2
	barH := reportBarRowHeight - 2.4
	pdf.SetFillColor(reportColorGrid[0], reportColorGrid[1], reportColorGrid[2])
	pdf.Rect(barX, barTop, reportBarRowTrackW, barH, "F")
	if f := clamp01(frac); f > 0 {
		pdf.SetFillColor(col[0], col[1], col[2])
		pdf.Rect(barX, barTop, reportBarRowTrackW*f, barH, "F")
	}

	pdf.SetXY(barX+reportBarRowTrackW+3, y)
	pdf.CellFormat(reportBarRowValueW, reportBarRowHeight, valueLabel, "", 0, "L", false, 0, "")
	pdf.SetXY(x, y+reportBarRowHeight)
}

// renderBroadcastChannelChart draws one colored bar row per broadcast
// channel, sized by its response rate — the chart companion to the
// existing "Broadcast & campaign analytics" renderBreakdownTable call,
// which keeps the exact Sent/Responded/Rate figures. All channels share one
// color (reportColorBroadcast), matching page.tsx's BarTrack — the real
// on-screen dashboard doesn't color channels distinctly, so neither does
// this.
func renderBroadcastChannelChart(pdf *fpdf.Fpdf, channels []BroadcastChannelStats) {
	if len(channels) == 0 {
		return
	}
	ensureSpace(pdf, reportBarRowHeight*float64(len(channels))+10)
	pdf.SetFont("Helvetica", "B", 10)
	pdf.SetTextColor(80, 80, 80)
	pdf.CellFormat(0, 6, "Response rate by channel", "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	for _, c := range channels {
		renderBarRow(pdf, c.Channel, c.ResponseRate, fmt.Sprintf("%.1f%%", c.ResponseRate*100), reportColorBroadcast)
	}
	pdf.Ln(3)
}

// renderLeadConversionBucketChart draws the hot/cold/trial-to-member
// conversion-rate bars, one distinct color each (matching page.tsx's three
// LeadConversionKPI bucket colors), as the chart companion to the existing
// "Lead & conversion analytics" renderBreakdownTable call above it.
func renderLeadConversionBucketChart(pdf *fpdf.Fpdf, k LeadConversionKPI) {
	rows := []struct {
		label  string
		bucket LeadConversionBucket
		color  [3]int
	}{
		{"Hot to trial", k.HotToTrial, reportColorHotToTrial},
		{"Cold to trial", k.ColdToTrial, reportColorColdToTrial},
		{"Trial to member", k.TrialToMember, reportColorTrialToMem},
	}
	ensureSpace(pdf, reportBarRowHeight*float64(len(rows))+10)
	pdf.SetFont("Helvetica", "B", 10)
	pdf.SetTextColor(80, 80, 80)
	pdf.CellFormat(0, 6, "Conversion rate by stage", "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	for _, r := range rows {
		renderBarRow(pdf, r.label, r.bucket.Rate, fmt.Sprintf("%.1f%%", r.bucket.Rate*100), r.color)
	}
	pdf.Ln(3)
}

// renderCampaignConversionChart draws one bar per campaign/landing page,
// sized by conversion rate, capped at reportChartMaxRows so a studio with
// many campaigns doesn't turn this into a page of bars with no numbers —
// the full list stays available in the renderBreakdownTable above it.
func renderCampaignConversionChart(pdf *fpdf.Fpdf, rows []CampaignConversion) {
	if len(rows) == 0 {
		return
	}
	n := len(rows)
	if n > reportChartMaxRows {
		n = reportChartMaxRows
	}
	ensureSpace(pdf, reportBarRowHeight*float64(n)+10)
	pdf.SetFont("Helvetica", "B", 10)
	pdf.SetTextColor(80, 80, 80)
	title := "Conversion rate by campaign"
	if n < len(rows) {
		title = fmt.Sprintf("%s (top %d of %d)", title, n, len(rows))
	}
	pdf.CellFormat(0, 6, title, "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	for i := 0; i < n; i++ {
		renderBarRow(pdf, rows[i].Name, rows[i].Rate, fmt.Sprintf("%.1f%%", rows[i].Rate*100), reportColorCampaign)
	}
	pdf.Ln(3)
}

// reportChartMaxRows caps how many bars renderCampaignConversionChart and
// renderPlatformConversionChart draw, so a studio with dozens of
// campaigns/platforms doesn't produce an unreadable wall of bars — the
// numeric renderBreakdownTable above each chart always lists every row
// regardless of this cap.
const reportChartMaxRows = 8

// renderPlatformConversionChart draws one bar per traffic-source platform,
// sized by lead count (not rate — a platform with 1 lead and a 100% rate
// shouldn't look as prominent as one with 200 leads at 20%, matching how
// the on-screen page itself shows rate as the bar but total count as the
// adjacent number; here lead volume is the more useful "donut-style"
// visual signal across platforms of very different sample sizes), each
// platform getting its own color by cycling reportPlatformCycle in the
// breakdown's existing total-DESC order.
func renderPlatformConversionChart(pdf *fpdf.Fpdf, rows []PlatformConversion) {
	if len(rows) == 0 {
		return
	}
	n := len(rows)
	if n > reportChartMaxRows {
		n = reportChartMaxRows
	}
	max := 1
	for i := 0; i < n; i++ {
		if rows[i].Total > max {
			max = rows[i].Total
		}
	}
	ensureSpace(pdf, reportBarRowHeight*float64(n)+10)
	pdf.SetFont("Helvetica", "B", 10)
	pdf.SetTextColor(80, 80, 80)
	title := "Leads by platform"
	if n < len(rows) {
		title = fmt.Sprintf("%s (top %d of %d)", title, n, len(rows))
	}
	pdf.CellFormat(0, 6, title, "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	for i := 0; i < n; i++ {
		col := reportPlatformCycle[i%len(reportPlatformCycle)]
		frac := float64(rows[i].Total) / float64(max)
		renderBarRow(pdf, rows[i].Platform, frac, strconv.Itoa(rows[i].Total), col)
	}
	pdf.Ln(3)
}

// orDash returns "—" for an empty date-range boundary so the PDF's header
// line reads cleanly when only one of startDate/endDate was supplied.
func orDash(s string) string {
	if s == "" {
		return "—"
	}
	return s
}

// getDailyAnalytics godoc
//
//	@Summary		Daily analytics trend
//	@Description	Returns one point per day (outbound messages sent, newly-connected leads, newly-converted leads) for the resolved studio over the same time window getAnalytics accepts. An unbounded all-time request is capped at the last 90 days for chart legibility.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			duration	query		string	false	"Time window, e.g. '30d' (default: last 90 days)"
//	@Param			startDate	query		string	false	"Explicit range start date"
//	@Param			endDate		query		string	false	"Explicit range end date"
//	@Success		200			{array}		DailyAnalyticsPoint
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/analytics/daily [get]
//	@Router			/api/v1/studios/{studioId}/analytics/daily [get]
func (h *Handler) getDailyAnalytics(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}

	durationStr := r.URL.Query().Get("duration")
	startDate := r.URL.Query().Get("startDate")
	endDate := r.URL.Query().Get("endDate")

	var durationDays int
	if strings.HasSuffix(durationStr, "d") {
		days, err := strconv.Atoi(strings.TrimSuffix(durationStr, "d"))
		if err == nil && days > 0 {
			durationDays = days
		}
	}

	points, err := h.svc.GetDailyAnalytics(r.Context(), studioID, durationDays, startDate, endDate)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"points": points})
}

// getKPIDashboard godoc
//
//	@Summary		Periodized KPI dashboard
//	@Description	Returns AI activity, broadcast, lead-conversion, and AI-vs-human KPIs for the resolved studio. Either a calendar period (day/week/month/quarter/year — "this week", not a lookback window) or an explicit startDate/endDate range; an explicit range, when both dates are given and valid, wins over period. Defaults to "week" if neither is given.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			period		query		string	false	"day | week | month | quarter | year (default: week; ignored if startDate/endDate are given)"
//	@Param			startDate	query		string	false	"Explicit range start date (YYYY-MM-DD) — requires endDate too"
//	@Param			endDate		query		string	false	"Explicit range end date (YYYY-MM-DD, inclusive) — requires startDate too"
//	@Success		200			{object}	KPIDashboard
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId, or an invalid/backwards custom range"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/kpi-dashboard [get]
//	@Router			/api/v1/studios/{studioId}/kpi-dashboard [get]
func (h *Handler) getKPIDashboard(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	dashboard, ok := h.resolveKPIDashboard(w, r, studioID)
	if !ok {
		return
	}
	httpx.JSON(w, http.StatusOK, dashboard)
}

// resolveKPIDashboard is getKPIDashboard's period/custom-range parsing
// and fetch, shared with the PDF/CSV export handlers below so all three
// honor the same precedence (an explicit startDate/endDate wins over
// period) and the same validation. Writes its own error response and
// returns ok=false on any failure — same calling convention as
// resolveStudioID above.
func (h *Handler) resolveKPIDashboard(w http.ResponseWriter, r *http.Request, studioID uuid.UUID) (*KPIDashboard, bool) {
	startDateStr := strings.TrimSpace(r.URL.Query().Get("startDate"))
	endDateStr := strings.TrimSpace(r.URL.Query().Get("endDate"))
	if startDateStr != "" || endDateStr != "" {
		start, err := time.Parse("2006-01-02", startDateStr)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid or missing startDate (want YYYY-MM-DD)")
			return nil, false
		}
		endDay, err := time.Parse("2006-01-02", endDateStr)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid or missing endDate (want YYYY-MM-DD)")
			return nil, false
		}
		end := endDay.AddDate(0, 0, 1) // endDate is inclusive; bounds are a half-open [start, end)
		if !start.Before(end) {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "startDate must be before endDate")
			return nil, false
		}

		dashboard, err := h.svc.GetKPIDashboardCustomRange(r.Context(), studioID, start, end)
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
			return nil, false
		}
		return dashboard, true
	}

	period := PeriodKey(r.URL.Query().Get("period"))
	if !period.Valid() {
		period = PeriodWeek
	}

	dashboard, err := h.svc.GetKPIDashboard(r.Context(), studioID, period, time.Now())
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return nil, false
	}
	return dashboard, true
}

// kpiDashboardRangeLabel is the human-readable range shown on both
// exports' headers, derived from the dashboard's own resolved bounds —
// never re-derives it from the request's raw period/startDate/endDate,
// so the label always matches the data that was actually fetched.
func kpiDashboardRangeLabel(d *KPIDashboard) string {
	start := d.PeriodStart.UTC().Format("2 Jan 2006")
	end := d.PeriodEnd.UTC().Add(-time.Second).Format("2 Jan 2006")
	if start == end {
		return start
	}
	// A plain hyphen, not an en dash — fpdf's default Helvetica font is
	// WinAnsi/Latin-1, not UTF-8, so a Unicode en dash (–) renders as
	// mojibake ("â€\"") in the PDF export; CSV would render it fine, but
	// using the same plain-ASCII label in both keeps one function, one
	// behavior for both exports.
	return fmt.Sprintf("%s - %s", start, end)
}

// exportKPIDashboardCSV godoc
//
//	@Summary		Download KPI dashboard as CSV
//	@Description	Same data and period/startDate/endDate rules as getKPIDashboard, flattened to one (section, metric, value) row per figure.
//	@Tags			Leads
//	@Produce		text/csv
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			period		query	string	false	"day | week | month | quarter | year (default: week; ignored if startDate/endDate are given)"
//	@Param			startDate	query	string	false	"Explicit range start date (YYYY-MM-DD)"
//	@Param			endDate		query	string	false	"Explicit range end date (YYYY-MM-DD, inclusive)"
//	@Success		200			{file}	file
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/kpi-dashboard/export.csv [get]
//	@Router			/api/v1/studios/{studioId}/kpi-dashboard/export.csv [get]
func (h *Handler) exportKPIDashboardCSV(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	d, ok := h.resolveKPIDashboard(w, r, studioID)
	if !ok {
		return
	}

	w.Header().Set("Content-Type", "text/csv")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="kpi-dashboard-%s.csv"`, time.Now().Format("2006-01-02")))

	cw := csv.NewWriter(w)
	defer cw.Flush()

	_ = cw.Write([]string{"Period", kpiDashboardRangeLabel(d)})
	_ = cw.Write([]string{})
	_ = cw.Write([]string{"Section", "Metric", "Value"})

	pct := func(v float64) string { return fmt.Sprintf("%.1f%%", v*100) }
	row := func(section, metric, value string) { _ = cw.Write([]string{section, metric, value}) }

	row("AI activity", "AI replies sent", strconv.Itoa(d.AIActivity.AIRepliesSent))
	row("AI activity", "Leads handled by AI end-to-end", strconv.Itoa(d.AIActivity.LeadsHandledByAI))
	row("AI activity", "Estimated human hours saved", fmt.Sprintf("%.1f", d.AIActivity.EstimatedHoursSaved))
	row("AI activity", "Human handoff rate", pct(d.AIActivity.HumanHandoffRate))

	for _, c := range d.Broadcast.ByChannel {
		row("Broadcast", c.Channel+" sent", strconv.Itoa(c.Sent))
		row("Broadcast", c.Channel+" responded", strconv.Itoa(c.Responded))
		row("Broadcast", c.Channel+" response rate", pct(c.ResponseRate))
	}
	row("Broadcast", "Response to trial booked", strconv.Itoa(d.Broadcast.ResponseToTrial))
	row("Broadcast", "Response to became member", strconv.Itoa(d.Broadcast.ResponseToMember))

	bucket := func(label string, b LeadConversionBucket) {
		row("Lead conversion", label+" converted", strconv.Itoa(b.Converted))
		row("Lead conversion", label+" total", strconv.Itoa(b.Total))
		row("Lead conversion", label+" rate", pct(b.Rate))
	}
	bucket("Hot to trial", d.LeadConversion.HotToTrial)
	bucket("Cold to trial", d.LeadConversion.ColdToTrial)
	bucket("Trial to member", d.LeadConversion.TrialToMember)

	for _, c := range d.LeadConversion.ByCampaign {
		row("Lead conversion by campaign", c.Name+" total leads", strconv.Itoa(c.Total))
		row("Lead conversion by campaign", c.Name+" conversions", strconv.Itoa(c.Converted))
		row("Lead conversion by campaign", c.Name+" conv. rate", pct(c.Rate))
	}
	for _, p := range d.LeadConversion.ByPlatform {
		row("Lead conversion by platform", p.Platform+" total leads", strconv.Itoa(p.Total))
		row("Lead conversion by platform", p.Platform+" conversions", strconv.Itoa(p.Converted))
		row("Lead conversion by platform", p.Platform+" conv. rate", pct(p.Rate))
	}

	group := func(label string, g AIVsHumanGroup) {
		row("AI vs human", label+" leads", strconv.Itoa(g.Leads))
		row("AI vs human", label+" trial booking rate", pct(g.TrialBookedRate))
		row("AI vs human", label+" member conversion rate", pct(g.MemberRate))
	}
	group("AI-assisted", d.AIVsHuman.AIAssisted)
	group("Human-handled", d.AIVsHuman.HumanHandled)
}

// exportKPIDashboardPDF godoc
//
//	@Summary		Download KPI dashboard as PDF
//	@Description	Same data and period/startDate/endDate rules as getKPIDashboard, rendered as a printable snapshot.
//	@Tags			Leads
//	@Produce		application/pdf
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			period		query	string	false	"day | week | month | quarter | year (default: week; ignored if startDate/endDate are given)"
//	@Param			startDate	query	string	false	"Explicit range start date (YYYY-MM-DD)"
//	@Param			endDate		query	string	false	"Explicit range end date (YYYY-MM-DD, inclusive)"
//	@Success		200			{file}	file
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/kpi-dashboard/export.pdf [get]
//	@Router			/api/v1/studios/{studioId}/kpi-dashboard/export.pdf [get]
func (h *Handler) exportKPIDashboardPDF(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	d, ok := h.resolveKPIDashboard(w, r, studioID)
	if !ok {
		return
	}

	// Best-effort, same reasoning as exportConvertedLeads above: a
	// studio-header lookup failure shouldn't block the report.
	studioHeader, err := h.svc.GetStudioHeader(r.Context(), studioID)
	if err != nil {
		slog.Warn("export kpi dashboard: studio header lookup failed, falling back to ID only", "studio_id", studioID, "err", err)
	}

	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetTitle("KPI Dashboard", false)
	pdf.AddPage()
	renderKPIDashboardSections(pdf, studioHeader, studioID, d)

	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="kpi-dashboard-%s.pdf"`, time.Now().Format("2006-01-02")))
	if err := pdf.Output(w); err != nil {
		slog.Error("export kpi dashboard: failed to write pdf", "studio_id", studioID, "err", err)
	}
}

// renderKPIDashboardSections draws the KPI dashboard's header block plus its
// four sections (AI activity & human effort reduction, broadcast & campaign
// analytics, lead & conversion analytics, AI-assisted vs non-AI performance)
// onto the current page of pdf. Extracted from exportKPIDashboardPDF so
// exportStudioFullReportPDF's page 2 can render the exact same breakdown
// without duplicating this drawing code; exportKPIDashboardPDF's own
// behavior/route/output are unchanged, it just calls this helper now.
func renderKPIDashboardSections(pdf *fpdf.Fpdf, studioHeader StudioHeader, studioID uuid.UUID, d *KPIDashboard) {
	pdf.SetFont("Helvetica", "B", 16)
	pdf.CellFormat(0, 10, "KPI Dashboard", "", 1, "L", false, 0, "")
	pdf.SetFont("Helvetica", "B", 12)
	if studioHeader.Name != "" {
		pdf.CellFormat(0, 7, studioHeader.Name, "", 1, "L", false, 0, "")
	}
	pdf.SetFont("Helvetica", "", 9)
	pdf.SetTextColor(120, 120, 120)
	pdf.CellFormat(0, 5, fmt.Sprintf("Studio ID: %s", studioID), "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	pdf.SetFont("Helvetica", "", 10)
	pdf.CellFormat(0, 6, fmt.Sprintf("Period: %s", kpiDashboardRangeLabel(d)), "", 1, "L", false, 0, "")
	pdf.CellFormat(0, 6, fmt.Sprintf("Generated: %s", time.Now().Format("2006-01-02 15:04")), "", 1, "L", false, 0, "")
	pdf.Ln(4)

	pct := func(v float64) string { return fmt.Sprintf("%.1f%%", v*100) }

	renderBreakdownTable(pdf, "AI activity & human effort reduction", []string{"Metric", "Value", "", ""}, 4, func(i int) []string {
		switch i {
		case 0:
			return []string{"AI replies sent", strconv.Itoa(d.AIActivity.AIRepliesSent), "", ""}
		case 1:
			return []string{"Leads handled by AI end-to-end", strconv.Itoa(d.AIActivity.LeadsHandledByAI), "", ""}
		case 2:
			return []string{"Est. human hours saved", fmt.Sprintf("%.1f", d.AIActivity.EstimatedHoursSaved), "", ""}
		default:
			return []string{"Human handoff rate", pct(d.AIActivity.HumanHandoffRate), "", ""}
		}
	})
	pdf.Ln(2)
	// 175x50mm (3.5:1, matching renderAITrendChartPNG's 1120x320 canvas
	// exactly) — up from 170x48.6mm over a smaller/blurrier 560x160 source,
	// which per the user's reviewed page-3.jpg rendered as tiny monochrome
	// ticks.
	renderChartImage(pdf, fmt.Sprintf("ai-trend-%s", studioID), "AI replies this period", renderAITrendChartPNG(d.AIActivity.Trend), 175, 50)
	pdf.Ln(5)

	renderBreakdownTable(pdf, "Broadcast & campaign analytics", []string{"Channel", "Sent", "Responded", "Response rate"},
		len(d.Broadcast.ByChannel), func(i int) []string {
			c := d.Broadcast.ByChannel[i]
			return []string{c.Channel, strconv.Itoa(c.Sent), strconv.Itoa(c.Responded), pct(c.ResponseRate)}
		})
	pdf.Ln(2)
	renderBroadcastChannelChart(pdf, d.Broadcast.ByChannel)
	pdf.SetFont("Helvetica", "", 10)
	pdf.CellFormat(0, 6, fmt.Sprintf("Response to trial booked: %d", d.Broadcast.ResponseToTrial), "", 1, "L", false, 0, "")
	pdf.CellFormat(0, 6, fmt.Sprintf("Response to became member: %d", d.Broadcast.ResponseToMember), "", 1, "L", false, 0, "")
	pdf.Ln(5)

	leadRows := []struct {
		label  string
		bucket LeadConversionBucket
	}{
		{"Hot to trial", d.LeadConversion.HotToTrial},
		{"Cold to trial", d.LeadConversion.ColdToTrial},
		{"Trial to member", d.LeadConversion.TrialToMember},
	}
	renderBreakdownTable(pdf, "Lead & conversion analytics", []string{"Stage", "Converted", "Total", "Rate"}, len(leadRows), func(i int) []string {
		b := leadRows[i].bucket
		return []string{leadRows[i].label, strconv.Itoa(b.Converted), strconv.Itoa(b.Total), pct(b.Rate)}
	})
	pdf.Ln(2)
	renderLeadConversionBucketChart(pdf, d.LeadConversion)
	pdf.Ln(3)

	renderBreakdownTable(pdf, "Campaign Conversions", []string{"Campaign", "Total Leads", "Conversions", "Conv. Rate"},
		len(d.LeadConversion.ByCampaign), func(i int) []string {
			c := d.LeadConversion.ByCampaign[i]
			return []string{c.Name, strconv.Itoa(c.Total), strconv.Itoa(c.Converted), pct(c.Rate)}
		})
	pdf.Ln(2)
	renderCampaignConversionChart(pdf, d.LeadConversion.ByCampaign)
	pdf.Ln(3)

	renderBreakdownTable(pdf, "Acquisition Channels", []string{"Platform", "Total Leads", "Conversions", "Conv. Rate"},
		len(d.LeadConversion.ByPlatform), func(i int) []string {
			p := d.LeadConversion.ByPlatform[i]
			return []string{p.Platform, strconv.Itoa(p.Total), strconv.Itoa(p.Converted), pct(p.Rate)}
		})
	pdf.Ln(2)
	renderPlatformConversionChart(pdf, d.LeadConversion.ByPlatform)
	pdf.Ln(3)

	groupRows := []struct {
		label string
		group AIVsHumanGroup
	}{
		{"AI-assisted", d.AIVsHuman.AIAssisted},
		{"Human-handled", d.AIVsHuman.HumanHandled},
	}
	renderBreakdownTable(pdf, "AI-assisted vs non-AI performance", []string{"Group", "Leads", "Trial rate", "Member rate"}, len(groupRows), func(i int) []string {
		g := groupRows[i].group
		return []string{groupRows[i].label, strconv.Itoa(g.Leads), pct(g.TrialBookedRate), pct(g.MemberRate)}
	})
	pdf.Ln(2)
	renderAIVsHumanBarChart(pdf, groupRows)
}

// renderAIVsHumanBarChart draws one labeled bar row per group/metric
// combination (AI-assisted trial rate, AI-assisted member rate,
// human-handled trial rate, human-handled member rate), reusing
// renderBarRow for the same label+track+value layout as the other
// section charts above. Replaces the earlier PNG-rendered version
// (renderAIVsHumanBarChartPNG, kpi_dashboard_chart.go) — that raster had
// no font library on hand to draw row labels/percentages into the image
// itself, so it rendered as four unlabeled color bars with no indication
// of which bar meant what; native fpdf rows carry their own text, like
// the broadcast/lead-conversion/campaign/platform charts beside it.
func renderAIVsHumanBarChart(pdf *fpdf.Fpdf, groupRows []struct {
	label string
	group AIVsHumanGroup
}) {
	ensureSpace(pdf, reportBarRowHeight*4+10)
	pdf.SetFont("Helvetica", "B", 10)
	pdf.SetTextColor(80, 80, 80)
	pdf.CellFormat(0, 6, "AI-assisted vs human-handled: trial/member rate", "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	for _, r := range groupRows {
		col := reportColorAIAssisted
		if r.label == "Human-handled" {
			col = reportColorHumanHandled
		}
		renderBarRow(pdf, r.label+" trial rate", r.group.TrialBookedRate, fmt.Sprintf("%.1f%%", r.group.TrialBookedRate*100), col)
		renderBarRow(pdf, r.label+" member rate", r.group.MemberRate, fmt.Sprintf("%.1f%%", r.group.MemberRate*100), col)
	}
	pdf.Ln(3)
}

// renderChartImage registers pngBytes (from renderAITrendChartPNG/
// renderAIVsHumanBarChartPNG) under imgName and places it at the current
// page position, preceded by a small caption — the shared glue between
// those stdlib-image chart generators and fpdf's image embedding, so
// renderKPIDashboardSections' two call sites don't repeat it. imgName must
// be unique per embedded image within one fpdf document (the multi-studio
// full report calls renderKPIDashboardSections once per studio onto the
// same pdf, so callers key it off studioID). A nil pngBytes (e.g. no trend
// data for the period) skips the image entirely, same as the on-screen
// chart's own empty-state handling.
func renderChartImage(pdf *fpdf.Fpdf, imgName, caption string, pngBytes []byte, w, h float64) {
	if len(pngBytes) == 0 {
		return
	}
	// Caption line (~5mm) + the image itself + a little breathing room —
	// if that wouldn't fit in the remaining space on the current page,
	// start a fresh page first rather than let fpdf's own automatic
	// page-break cut the image in half.
	ensureSpace(pdf, h+9)
	pdf.SetFont("Helvetica", "", 9)
	pdf.SetTextColor(120, 120, 120)
	pdf.CellFormat(0, 5, caption, "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	pdf.RegisterImageOptionsReader(imgName, fpdf.ImageOptions{ImageType: "PNG", ReadDpi: false}, bytes.NewReader(pngBytes))
	x, y := pdf.GetX(), pdf.GetY()
	pdf.ImageOptions(imgName, x, y, w, h, false, fpdf.ImageOptions{ImageType: "PNG"}, 0, "")
	pdf.SetXY(x, y+h)
}

// fullReportLeadStatusOrder is the fixed display order for the full
// report's "Leads by status" breakdown — LeadStats.ByStatus is a map, so
// without a fixed order the row order would vary run to run.
var fullReportLeadStatusOrder = []LeadStatus{StatusNew, StatusContacted, StatusTrialBooked, StatusMember, StatusDropped, StatusPaused}

// renderStudioFullReportPages fetches one studio's cumulative overview and
// current-month KPI dashboard and draws them as two pages onto pdf (calling
// pdf.AddPage() twice), in the same layout exportStudioFullReportPDF has
// always produced. Extracted so both the single-studio
// (exportStudioFullReportPDF) and multi-studio (exportStudiosFullReportPDF)
// handlers can render one studio's pages per call without duplicating the
// data-fetching/table-rendering code — the multi-studio handler just calls
// this once per selected studio, in order, to build an N*2-page PDF.
//
// Returns the studio's display name (or its ID string if the header lookup
// came back empty), for use in Content-Disposition filenames, plus any
// error from a REQUIRED fetch (GetAnalytics/Stats/GetKPIDashboard) — the
// studio-header lookup itself stays best-effort, same reasoning as
// exportConvertedLeads/exportKPIDashboardPDF elsewhere in this file.
func renderStudioFullReportPages(pdf *fpdf.Fpdf, h *Handler, ctx context.Context, studioID uuid.UUID) (string, error) {
	studioHeader, err := h.svc.GetStudioHeader(ctx, studioID)
	if err != nil {
		slog.Warn("export full report: studio header lookup failed, falling back to ID only", "studio_id", studioID, "err", err)
	}

	// Page 1: cumulative/all-time overview — durationDays=0 means all-time,
	// same as getAnalytics' default.
	summary, err := h.svc.GetAnalytics(ctx, studioID, 0, "", "")
	if err != nil {
		return "", err
	}
	stats, err := h.svc.Stats(ctx, studioID)
	if err != nil {
		return "", err
	}

	// Page 2: this calendar month's KPI dashboard — a representative recent
	// snapshot rather than the studio's whole lifetime, so the breakdown
	// stays readable even for a studio that's been live for years.
	dashboard, err := h.svc.GetKPIDashboard(ctx, studioID, PeriodMonth, time.Now())
	if err != nil {
		return "", err
	}

	pdf.AddPage()

	pdf.SetFont("Helvetica", "B", 16)
	pdf.CellFormat(0, 10, "Cumulative Overview", "", 1, "L", false, 0, "")
	pdf.SetFont("Helvetica", "B", 12)
	if studioHeader.Name != "" {
		pdf.CellFormat(0, 7, studioHeader.Name, "", 1, "L", false, 0, "")
	}
	pdf.SetFont("Helvetica", "", 9)
	pdf.SetTextColor(120, 120, 120)
	pdf.CellFormat(0, 5, fmt.Sprintf("Studio ID: %s", studioID), "", 1, "L", false, 0, "")
	pdf.SetTextColor(0, 0, 0)
	pdf.SetFont("Helvetica", "", 10)
	pdf.CellFormat(0, 6, "Date range: All time", "", 1, "L", false, 0, "")
	pdf.CellFormat(0, 6, fmt.Sprintf("Generated: %s", time.Now().Format("2006-01-02 15:04")), "", 1, "L", false, 0, "")
	pdf.Ln(4)

	pdf.SetFont("Helvetica", "B", 13)
	pdf.CellFormat(0, 8, "Analytics Summary", "", 1, "L", false, 0, "")
	pdf.Ln(1)

	statLabels := []string{"Total Leads", "Conversion Rate", "Connection Rate", "Dropped Rate", "Paused Rate"}
	statValues := []string{
		strconv.Itoa(summary.TotalLeads),
		fmt.Sprintf("%.1f%%", summary.ConversionRate),
		fmt.Sprintf("%.1f%%", summary.ConnectionRate),
		fmt.Sprintf("%.1f%%", summary.DroppedRate),
		fmt.Sprintf("%.1f%%", summary.PausedRate),
	}
	statColWidth := 38.0
	pdf.SetFont("Helvetica", "B", 9)
	pdf.SetFillColor(230, 230, 230)
	for _, lbl := range statLabels {
		pdf.CellFormat(statColWidth, 7, lbl, "1", 0, "C", true, 0, "")
	}
	pdf.Ln(-1)
	pdf.SetFont("Helvetica", "", 10)
	for _, v := range statValues {
		pdf.CellFormat(statColWidth, 7, v, "1", 0, "C", false, 0, "")
	}
	pdf.Ln(-1)
	pdf.Ln(5)

	renderBreakdownTable(pdf, "Campaign Conversions", []string{"Campaign", "Total Leads", "Conversions", "Conv. Rate"},
		len(summary.ByCampaign), func(i int) []string {
			c := summary.ByCampaign[i]
			return []string{c.Name, strconv.Itoa(c.TotalLeads), strconv.Itoa(c.ConvertedLeads), fmt.Sprintf("%.1f%%", c.ConversionRate)}
		})
	pdf.Ln(5)

	renderBreakdownTable(pdf, "Acquisition Channels", []string{"Platform", "Total Leads", "Conversions", "Conv. Rate"},
		len(summary.ByPlatform), func(i int) []string {
			p := summary.ByPlatform[i]
			return []string{p.Platform, strconv.Itoa(p.TotalLeads), strconv.Itoa(p.ConvertedLeads), fmt.Sprintf("%.1f%%", p.ConversionRate)}
		})
	pdf.Ln(5)

	renderBreakdownTable(pdf, "Leads by Status", []string{"Status", "Count", "", ""}, len(fullReportLeadStatusOrder), func(i int) []string {
		status := fullReportLeadStatusOrder[i]
		return []string{string(status), strconv.Itoa(stats.ByStatus[status]), "", ""}
	})

	// Page 2: the same KPI dashboard breakdown exportKPIDashboardPDF renders.
	pdf.AddPage()
	renderKPIDashboardSections(pdf, studioHeader, studioID, dashboard)

	name := studioHeader.Name
	if name == "" {
		name = studioID.String()
	}
	return name, nil
}

// exportStudioFullReportPDF godoc
//
//	@Summary		Download a studio's full report (cumulative overview + KPI dashboard) as PDF
//	@Description	Superadmin "All businesses" page's "Download report" action: a 2-page PDF for one studio, picked from a popup since a superadmin manages many studios. Page 1 is the studio's cumulative/all-time overview (GetAnalytics with no time window, plus the lead-status breakdown from Stats). Page 2 is the same AI activity/broadcast/lead-conversion/AI-vs-human breakdown exportKPIDashboardPDF renders, for the current calendar month (chosen as a representative recent snapshot; use /kpi-dashboard/export.pdf with an explicit period/startDate/endDate for a different window). For 2+ studios in one combined PDF, see exportStudiosFullReportPDF below instead.
//	@Tags			Leads
//	@Produce		application/pdf
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Success		200	{file}	file
//	@Failure		400	{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/full-report.pdf [get]
func (h *Handler) exportStudioFullReportPDF(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}

	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetTitle("Studio Full Report", false)

	name, err := renderStudioFullReportPages(pdf, h, r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}

	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="studio-report-%s-%s.pdf"`, slugifyForFilename(name), time.Now().Format("2006-01-02")))
	if err := pdf.Output(w); err != nil {
		slog.Error("export full report: failed to write pdf", "studio_id", studioID, "err", err)
	}
}

// exportStudiosFullReportPDF godoc
//
//	@Summary		Download a combined full report (cumulative overview + KPI dashboard) for multiple studios as one PDF
//	@Description	Superadmin "All businesses" page's "Download report" action, multi-select case: one combined PDF with each requested studio's 2-page report (see exportStudioFullReportPDF) appended in the order given by `studioIds` — N studios selected means a 2N-page PDF. Super-admin only; unlike the single-studio route this is not studio-scoped, so it does NOT use resolveStudioID (which resolves exactly one studio from a URL path segment) — it is mounted at the super-admin-only "/admin" prefix and reads studio IDs from a query param instead, matching that prefix's existing authorization (see AdminRoutes in main.go, which wraps "/admin" in identity.RequireRole(identity.RoleSuperAdmin)). A studio ID that fails to parse is dropped; at least one valid UUID is required. A studio ID that parses but errors while fetching its data (bad id, deleted studio, etc.) is skipped with a logged warning rather than failing the whole request — same best-effort reasoning this file already applies to studio-header lookups — so one bad ID among several good ones still returns a report for the rest.
//	@Tags			Leads
//	@Produce		application/pdf
//	@Security		CookieAuth
//	@Param			studioIds	query	string	true	"Comma-separated studio UUIDs, in the order they should appear in the PDF"
//	@Success		200	{file}	file
//	@Failure		400	{object}	httpx.ErrorResponse	"no valid studioIds"
//	@Failure		403	{object}	httpx.ErrorResponse	"caller is not a super admin"
//	@Failure		500	{object}	httpx.ErrorResponse	"every requested studio failed to render"
//	@Router			/api/v1/admin/full-reports.pdf [get]
func (h *Handler) exportStudiosFullReportPDF(w http.ResponseWriter, r *http.Request) {
	c := identity.MustClaims(r.Context())
	if !c.IsSuper() {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "super admin only")
		return
	}

	var studioIDs []uuid.UUID
	for _, s := range strings.Split(r.URL.Query().Get("studioIds"), ",") {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		id, err := uuid.Parse(s)
		if err != nil {
			continue
		}
		studioIDs = append(studioIDs, id)
	}
	if len(studioIDs) == 0 {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "studioIds must contain at least one valid UUID")
		return
	}

	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetTitle("Studio Full Report", false)

	var firstName string
	rendered := 0
	for _, studioID := range studioIDs {
		name, err := renderStudioFullReportPages(pdf, h, r.Context(), studioID)
		if err != nil {
			// Best-effort across studios: one studio's data failing to load
			// shouldn't block the report for the rest of the selection.
			slog.Warn("export studios full report: studio render failed, skipping", "studio_id", studioID, "err", err)
			continue
		}
		if rendered == 0 {
			firstName = name
		}
		rendered++
	}
	if rendered == 0 {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to render any requested studio")
		return
	}

	filename := fmt.Sprintf("studio-reports-%s.pdf", time.Now().Format("2006-01-02"))
	if rendered == 1 {
		filename = fmt.Sprintf("studio-report-%s-%s.pdf", slugifyForFilename(firstName), time.Now().Format("2006-01-02"))
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	if err := pdf.Output(w); err != nil {
		slog.Error("export studios full report: failed to write pdf", "err", err)
	}
}

// slugifyForFilename turns a studio name into a filesystem/header-safe
// token for the full report's Content-Disposition filename (lowercase,
// spaces to hyphens, anything else stripped) — avoids quoting issues from
// special characters in a studio's display name.
func slugifyForFilename(name string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(name) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
		case r == ' ' || r == '-' || r == '_':
			b.WriteRune('-')
		}
	}
	s := strings.Trim(b.String(), "-")
	if s == "" {
		return "studio"
	}
	return s
}

// getLead godoc
//
//	@Summary		Get a lead
//	@Description	Fetches a single lead by ID for the resolved studio. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			id			path		string	true	"Lead ID"
//	@Success		200			{object}	Lead
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId or invalid lead id"
//	@Failure		404			{object}	httpx.ErrorResponse	"lead not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/{id} [get]
//	@Router			/api/v1/studios/{studioId}/leads/{id} [get]
func (h *Handler) getLead(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	l, err := h.svc.GetLead(r.Context(), studioID, id)
	if err != nil {
		if errors.Is(err, ErrLeadNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "lead not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, l)
}

type createLeadReq struct {
	CampaignID   *string `json:"campaignId"`
	Name         string  `json:"name"`
	FirstName    string  `json:"firstName"`
	LastName     string  `json:"lastName"`
	Email        string  `json:"email"`
	Phone        string  `json:"phone"`
	FitnessPlan  string  `json:"fitnessPlan"`
	Notes        string  `json:"notes"`
	SendGreeting bool    `json:"sendGreeting"`
}

// createLead godoc
//
//	@Summary		Manually add a lead
//	@Description	Creates a single lead directly from the admin UI (e.g. a walk-in or phone inquiry), as opposed to a public form submission or bulk CSV import. campaignId is optional — omitted, it falls back to the studio's oldest active campaign. sendGreeting defaults to false: a manually-added lead does not automatically fire the automated WhatsApp greeting unless explicitly requested.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string			true	"Studio ID"
//	@Param			body		body		createLeadReq	true	"New lead"
//	@Success		201			{object}	Lead
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads [post]
//	@Router			/api/v1/studios/{studioId}/leads [post]
func (h *Handler) createLead(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	var req createLeadReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	var campaignID *uuid.UUID
	if req.CampaignID != nil && *req.CampaignID != "" {
		id, err := uuid.Parse(*req.CampaignID)
		if err != nil {
			httpx.WriteValidationError(w, map[string]string{"campaignId": "invalid campaign id"})
			return
		}
		campaignID = &id
	}
	l, errs, err := h.svc.CreateLeadManually(r.Context(), studioID, CreateLeadManualInput{
		CampaignID:      campaignID,
		Name:            req.Name,
		FirstName:       req.FirstName,
		LastName:        req.LastName,
		Email:           req.Email,
		Phone:           req.Phone,
		FitnessPlan:     req.FitnessPlan,
		Notes:           req.Notes,
		SkipAutoContact: !req.SendGreeting,
	})
	if errs != nil {
		httpx.WriteValidationError(w, errs)
		return
	}
	if err != nil {
		slog.Error("createLead failed", "err", err, "studio_id", studioID)
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusCreated, l)
}

// deleteLead godoc
//
//	@Summary		Delete a lead
//	@Description	Permanently deletes a lead. Refused with 409 if the lead has payment/subscription history, since that would be silently destroyed along with it — resolve that separately before deleting. Every other reference to the lead (conversation, contact identity, etc.) is simply detached, not deleted, so chat history survives the lead record being removed.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Lead ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		404			{object}	httpx.ErrorResponse	"lead not found"
//	@Failure		409			{object}	httpx.ErrorResponse	"lead has payment/subscription history"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/{id} [delete]
//	@Router			/api/v1/studios/{studioId}/leads/{id} [delete]
func (h *Handler) deleteLead(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	if err := h.svc.DeleteLead(r.Context(), studioID, id); err != nil {
		switch {
		case errors.Is(err, ErrLeadNotFound):
			httpx.WriteError(w, http.StatusNotFound, "not_found", "lead not found")
		case errors.Is(err, ErrLeadHasPayments):
			httpx.WriteError(w, http.StatusConflict, "has_payments", "this lead has payment/subscription history and cannot be deleted")
		default:
			slog.Error("deleteLead failed", "err", err, "studio_id", studioID, "lead_id", id)
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		}
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

type patchLeadReq struct {
	Status         *LeadStatus `json:"status"`
	Notes          *string     `json:"notes"`
	ContactMade    *bool       `json:"contactMade"`
	HotLead        *bool       `json:"hotLead"`
	TrialPurchased *bool       `json:"trialPurchased"`
	FitnessPlan    *string     `json:"fitnessPlan"`
	FirstName      *string     `json:"firstName"`
	LastName       *string     `json:"lastName"`
	AssignedTo     *string     `json:"assignedTo"`
	TrialAttended  *bool       `json:"trialAttended"`
	MemberSold     *bool       `json:"memberSold"`
	MonthlyFee     *float64    `json:"monthlyFee"`
	Currency       *string     `json:"currency"`
	Offer          *string     `json:"offer"`
	FurtherNotes   *string     `json:"furtherNotes"`
	// Tags is nil when the client didn't send the field at all (leave
	// unchanged, same as every other pointer field here), and an empty
	// (non-nil) slice when they explicitly cleared all tags — both are
	// distinguishable since JSON null/absent both decode to a nil *[]string,
	// while `"tags": []` decodes to a pointer to an empty, non-nil slice.
	Tags *[]string `json:"tags"`
	// ReminderAt is a raw ISO datetime string, not *time.Time — a bare
	// *time.Time can't distinguish "field omitted" from "explicit null"
	// (both decode to a nil pointer), so there'd be no way for the client
	// to ever actually clear an already-set reminder. A *string sidesteps
	// that: the editor UI always sends this key on every save (same as
	// Tags above), using "" for "no reminder" and a real ISO string
	// otherwise — nil only happens for a client that omits the field
	// entirely, which still means "leave unchanged".
	ReminderAt   *string `json:"reminderAt"`
	ReminderNote *string `json:"reminderNote"`
	Phone        *string `json:"phone"`
	Email        *string `json:"email"`
}

type setLeadDNDReq struct {
	Enabled bool `json:"enabled"`
}

// setLeadDND godoc
//
//	@Summary		Set lead Do Not Disturb
//	@Description	Toggles Do Not Disturb for a lead. Turning it on silences all automated messaging (autocontact follow-ups, AI/decision-tree replies) and cancels every already-queued send for this lead; the lead's pipeline status is left untouched. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string			true	"Studio ID"
//	@Param			id			path		string			true	"Lead ID"
//	@Param			body		body		setLeadDNDReq	true	"DND state"
//	@Success		200			{object}	Lead
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId or invalid lead id"
//	@Failure		404			{object}	httpx.ErrorResponse	"lead not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/{id}/dnd [patch]
//	@Router			/api/v1/studios/{studioId}/leads/{id}/dnd [patch]
func (h *Handler) setLeadDND(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req setLeadDNDReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	lead, err := h.svc.SetDND(r.Context(), studioID, id, req.Enabled)
	if err != nil {
		if errors.Is(err, ErrLeadNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "lead not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, lead)
}

// patchLead godoc
//
//	@Summary		Update a lead
//	@Description	Partially updates a lead (status, notes, contact/hot-lead/trial flags, fitness plan, name, assignment, trial attendance, member sold, monthly fee, currency, offer, further notes, phone, email). Unset fields keep their current value; returns the lead after applying the requested changes. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string			true	"Studio ID"
//	@Param			id			path		string			true	"Lead ID"
//	@Param			body		body		patchLeadReq	true	"Fields to update"
//	@Success		200			{object}	Lead
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed, missing/invalid studioId, or invalid lead id"
//	@Failure		404			{object}	httpx.ErrorResponse	"lead not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/{id} [patch]
//	@Router			/api/v1/studios/{studioId}/leads/{id} [patch]
func (h *Handler) patchLead(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req patchLeadReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	current, err := h.svc.GetLead(r.Context(), studioID, id)
	if err != nil {
		if errors.Is(err, ErrLeadNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "lead not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	status := current.Status
	notes := current.Notes
	contactMade := current.ContactMade
	hotLead := current.HotLead
	trialPurchased := current.TrialPurchased
	fitnessPlan := current.FitnessPlan
	firstName := current.FirstName
	lastName := current.LastName
	assignedTo := current.AssignedTo
	trialAttended := current.TrialAttended
	memberSold := current.MemberSold
	monthlyFee := current.MonthlyFee
	currency := current.Currency
	offer := current.Offer
	furtherNotes := current.FurtherNotes
	tags := current.Tags
	reminderAt := current.ReminderAt
	reminderNote := current.ReminderNote
	phone := current.Phone
	email := current.Email

	if req.Status != nil {
		status = *req.Status
	}
	if req.Notes != nil {
		notes = *req.Notes
	}
	if req.ContactMade != nil {
		contactMade = *req.ContactMade
	}
	if req.HotLead != nil {
		hotLead = *req.HotLead
	}
	if req.TrialPurchased != nil {
		trialPurchased = *req.TrialPurchased
	}
	if req.FitnessPlan != nil {
		fitnessPlan = *req.FitnessPlan
	}
	if req.FirstName != nil {
		firstName = *req.FirstName
	}
	if req.LastName != nil {
		lastName = *req.LastName
	}
	if req.AssignedTo != nil {
		assignedTo = *req.AssignedTo
	}
	if req.TrialAttended != nil {
		trialAttended = *req.TrialAttended
	}
	if req.MemberSold != nil {
		memberSold = *req.MemberSold
	}
	if req.MonthlyFee != nil {
		monthlyFee = *req.MonthlyFee
	}
	if req.Currency != nil {
		currency = *req.Currency
	}
	if req.Offer != nil {
		offer = *req.Offer
	}
	if req.FurtherNotes != nil {
		furtherNotes = *req.FurtherNotes
	}
	if req.Tags != nil {
		tags = *req.Tags
	}
	if req.ReminderAt != nil {
		if *req.ReminderAt == "" {
			reminderAt = nil
		} else {
			parsed, err := time.Parse(time.RFC3339, *req.ReminderAt)
			if err != nil {
				httpx.WriteError(w, http.StatusBadRequest, "invalid", "reminderAt must be a valid ISO 8601 datetime or empty string to clear")
				return
			}
			reminderAt = &parsed
		}
	}
	if req.ReminderNote != nil {
		reminderNote = *req.ReminderNote
	}
	if req.Phone != nil {
		phone = *req.Phone
	}
	if req.Email != nil {
		email = *req.Email
	}

	if err := h.svc.UpdateLead(r.Context(), studioID, id, status, currency, notes, contactMade, hotLead, trialPurchased, firstName, lastName, fitnessPlan, assignedTo, trialAttended, memberSold, monthlyFee, offer, furtherNotes, tags, reminderAt, reminderNote, phone, email); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	updated, err := h.svc.GetLead(r.Context(), studioID, id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, updated)
}

// ----- public -----

type publicCampaignRes struct {
	StudioSlug   string   `json:"studioSlug"`
	StudioName   string   `json:"studioName"`
	Slug         string   `json:"slug"`
	Name         string   `json:"name"`
	Description  string   `json:"description"`
	FitnessPlans []string `json:"fitnessPlans"`
}

// publicCampaign godoc
//
//	@Summary		Get a public campaign's lead-capture form info
//	@Description	Public, unauthenticated endpoint that returns a campaign's public-facing details (studio branding info, name, description, fitness plans) for rendering the lead-capture form at /l/{studioSlug}/{campaignSlug}.
//	@Tags			Leads (Public)
//	@Produce		json
//	@Param			studioSlug		path		string	true	"Studio slug"
//	@Param			campaignSlug	path		string	true	"Campaign slug"
//	@Success		200				{object}	publicCampaignRes
//	@Failure		404				{object}	httpx.ErrorResponse	"campaign not found"
//	@Failure		500				{object}	httpx.ErrorResponse
//	@Router			/api/v1/public/studios/{studioSlug}/campaigns/{campaignSlug} [get]
func (h *Handler) publicCampaign(w http.ResponseWriter, r *http.Request) {
	studioSlug := chi.URLParam(r, "studioSlug")
	campaignSlug := chi.URLParam(r, "campaignSlug")
	c, err := h.svc.GetPublicCampaign(r.Context(), studioSlug, campaignSlug)
	if err != nil {
		if errors.Is(err, ErrCampaignNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "campaign not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, publicCampaignRes{
		StudioSlug:   c.StudioSlug,
		StudioName:   c.StudioName,
		Slug:         c.Slug,
		Name:         c.Name,
		Description:  c.Description,
		FitnessPlans: c.FitnessPlans,
	})
}

type publicSubmitReq struct {
	Name        string `json:"name"`
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	FitnessPlan string `json:"fitnessPlan"`
	Goals       string `json:"goals"`
}

// publicSubmit godoc
//
//	@Summary		Submit a lead via the public campaign form
//	@Description	Public, unauthenticated endpoint used by the public lead-capture form to submit a new lead for an active campaign. Captures referrer, user agent, and client IP server-side. Field lengths are validated (name/email <=255, firstName/lastName <=100, phone <=30, goals <=2000).
//	@Tags			Leads (Public)
//	@Accept			json
//	@Produce		json
//	@Param			studioSlug		path		string				true	"Studio slug"
//	@Param			campaignSlug	path		string				true	"Campaign slug"
//	@Param			body			body		publicSubmitReq		true	"Lead submission"
//	@Success		201				{object}	map[string]interface{}	"{id, studioName, campaignName}"
//	@Failure		400				{object}	httpx.ErrorResponse	"validation failed"
//	@Failure		404				{object}	httpx.ErrorResponse	"campaign not found or inactive"
//	@Failure		500				{object}	httpx.ErrorResponse
//	@Router			/api/v1/public/studios/{studioSlug}/campaigns/{campaignSlug}/leads [post]
func (h *Handler) publicSubmit(w http.ResponseWriter, r *http.Request) {
	studioSlug := chi.URLParam(r, "studioSlug")
	campaignSlug := chi.URLParam(r, "campaignSlug")
	var req publicSubmitReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	valErrs := map[string]string{}
	if len(req.Name) > 255 {
		valErrs["name"] = "must be 255 characters or less"
	}
	if len(req.FirstName) > 100 {
		valErrs["firstName"] = "must be 100 characters or less"
	}
	if len(req.LastName) > 100 {
		valErrs["lastName"] = "must be 100 characters or less"
	}
	if len(req.Email) > 255 {
		valErrs["email"] = "must be 255 characters or less"
	}
	if len(req.Phone) > 30 {
		valErrs["phone"] = "must be 30 characters or less"
	}
	if len(req.Goals) > 2000 {
		valErrs["goals"] = "must be 2000 characters or less"
	}
	if len(valErrs) > 0 {
		httpx.WriteValidationError(w, valErrs)
		return
	}
	lead, errs, err := h.svc.SubmitPublicLead(r.Context(), SubmitLeadInput{
		StudioSlug:   studioSlug,
		CampaignSlug: campaignSlug,
		Name:         req.Name,
		FirstName:    req.FirstName,
		LastName:     req.LastName,
		Email:        req.Email,
		Phone:        req.Phone,
		FitnessPlan:  req.FitnessPlan,
		Goals:        req.Goals,
		Referrer:     r.Header.Get("Referer"),
		UserAgent:    r.UserAgent(),
		IPAddress:    httpx.ClientIP(r),
	})
	if errs != nil {
		httpx.WriteValidationError(w, errs)
		return
	}
	if err != nil {
		if errors.Is(err, ErrCampaignNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "campaign not found or inactive")
			return
		}
		slog.Error("publicSubmit failed", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{
		"id":           lead.ID,
		"studioName":   lead.StudioName,
		"campaignName": lead.CampaignName,
	})
}

type publicTrialSignupReq struct {
	FullName    string `json:"fullName"`
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	Gender      string `json:"gender"`
	DateOfBirth string `json:"dateOfBirth"`
}

// publicTrialSignup godoc
//
//	@Summary		Submit a public trial signup
//	@Description	Public, unauthenticated endpoint for a visitor to sign up for a trial directly against a studio (not tied to a specific campaign slug in the URL). Captures referrer, user agent, and client IP server-side. Field lengths are validated (fullName <=255, email <=255, phone <=30).
//	@Tags			Leads (Public)
//	@Accept			json
//	@Produce		json
//	@Param			studioSlug	path		string					true	"Studio slug"
//	@Param			body		body		publicTrialSignupReq	true	"Trial signup"
//	@Success		201			{object}	map[string]interface{}	"{leadId}"
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed"
//	@Failure		404			{object}	httpx.ErrorResponse	"studio has no trial link configured"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/public/studios/{studioSlug}/trial-signup [post]
func (h *Handler) publicTrialSignup(w http.ResponseWriter, r *http.Request) {
	studioSlug := chi.URLParam(r, "studioSlug")
	var req publicTrialSignupReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	valErrs := map[string]string{}
	if len(req.FullName) > 255 {
		valErrs["fullName"] = "must be 255 characters or less"
	}
	if len(req.Email) > 255 {
		valErrs["email"] = "must be 255 characters or less"
	}
	if len(req.Phone) > 30 {
		valErrs["phone"] = "must be 30 characters or less"
	}
	if len(valErrs) > 0 {
		httpx.WriteValidationError(w, valErrs)
		return
	}
	lead, errs, err := h.svc.SubmitTrialSignup(r.Context(), TrialSignupInput{
		StudioSlug:  studioSlug,
		FullName:    req.FullName,
		Email:       req.Email,
		Phone:       req.Phone,
		Gender:      req.Gender,
		DateOfBirth: req.DateOfBirth,
		Referrer:    r.Header.Get("Referer"),
		UserAgent:   r.UserAgent(),
		IPAddress:   httpx.ClientIP(r),
	})
	if errs != nil {
		httpx.WriteValidationError(w, errs)
		return
	}
	if err != nil {
		if errors.Is(err, ErrCampaignNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "this studio doesn't have a trial link set up yet")
			return
		}
		slog.Error("publicTrialSignup failed", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"leadId": lead.ID})
}

// publicBookSlot godoc
//
//	@Summary		Book a trial slot for a lead
//	@Description	Public, unauthenticated endpoint that lets a lead pick/confirm a trial time slot after signup. `slot` is required.
//	@Tags			Leads (Public)
//	@Accept			json
//	@Produce		json
//	@Param			leadId	path		string					true	"Lead ID"
//	@Param			body	body		object{slot=string}		true	"Trial slot selection"
//	@Success		200		{object}	map[string]interface{}	"{status: \"ok\"}"
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid lead id or missing slot"
//	@Failure		404		{object}	httpx.ErrorResponse	"lead not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/public/leads/{leadId}/trial-slot [patch]
func (h *Handler) publicBookSlot(w http.ResponseWriter, r *http.Request) {
	leadID, err := uuid.Parse(chi.URLParam(r, "leadId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_lead_id", "invalid lead id")
		return
	}
	var req struct {
		Slot string `json:"slot"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.Slot == "" {
		httpx.WriteValidationError(w, map[string]string{"slot": "required"})
		return
	}
	err = h.svc.BookTrialSlot(r.Context(), leadID, req.Slot)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "lead not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

// ----- helpers -----

func (h *Handler) toCampaignRes(c *Campaign) campaignRes {
	share := h.publicBase + "/l/" + c.StudioSlug + "/" + c.Slug
	return campaignRes{Campaign: *c, ShareURL: share}
}

type saveSheetsSettingsReq struct {
	SpreadsheetID string `json:"spreadsheetId"`
	TabName       string `json:"tabName"`
	Active        bool   `json:"active"`
}

// getSheetsSettings godoc
//
//	@Summary		Get Google Sheets sync settings
//	@Description	Returns the resolved studio's Google Sheets outbox sync settings (spreadsheet ID, tab name, active flag). If none have been saved yet, returns a default {spreadsheetId: "", tabName: "Leads", active: false}. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	StudioSheetsSettings
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/sheets-settings [get]
//	@Router			/api/v1/studios/{studioId}/leads/sheets-settings [get]
func (h *Handler) getSheetsSettings(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	settings, err := h.svc.GetSheetsSettings(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	if settings == nil {
		httpx.JSON(w, http.StatusOK, map[string]any{"spreadsheetId": "", "tabName": "Leads", "active": false})
		return
	}
	httpx.JSON(w, http.StatusOK, settings)
}

// saveSheetsSettings godoc
//
//	@Summary		Save Google Sheets sync settings
//	@Description	Creates or updates the resolved studio's Google Sheets outbox sync settings. `spreadsheetId` is required. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		saveSheetsSettingsReq	true	"Sheets settings"
//	@Success		200			{object}	StudioSheetsSettings
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed or missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/sheets-settings [post]
//	@Router			/api/v1/studios/{studioId}/leads/sheets-settings [post]
func (h *Handler) saveSheetsSettings(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	var req saveSheetsSettingsReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.SpreadsheetID == "" {
		httpx.WriteValidationError(w, map[string]string{"spreadsheetId": "required"})
		return
	}
	settings, err := h.svc.SaveSheetsSettings(r.Context(), studioID, req.SpreadsheetID, req.TabName, req.Active)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, settings)
}

type saveExternalLeadsSheetSettingsReq struct {
	SpreadsheetID           string `json:"spreadsheetId"`
	TabName                 string `json:"tabName"`
	NameColumn              string `json:"nameColumn"`
	FirstNameColumn         string `json:"firstNameColumn"`
	LastNameColumn          string `json:"lastNameColumn"`
	EmailColumn             string `json:"emailColumn"`
	PhoneColumn             string `json:"phoneColumn"`
	SourceColumn            string `json:"sourceColumn"`
	NotesColumn             string `json:"notesColumn"`
	DateColumn              string `json:"dateColumn"`
	HotLeadColumn           string `json:"hotLeadColumn"`
	TrialPurchasedColumn    string `json:"trialPurchasedColumn"`
	ContinueAIAfterGreeting bool   `json:"continueAiAfterGreeting"`
	AutoContactEnabled      *bool  `json:"autoContactEnabled"`
	LandingPageURL          string `json:"landingPageUrl"`
	LandingPageName         string `json:"landingPageName"`
	Active                  bool   `json:"active"`
}

// getExternalLeadsSheetSettings godoc
//
//	@Summary		Get external leads sheet import settings
//	@Description	Returns the resolved studio's settings for importing leads from an external Google Sheet (spreadsheet ID, tab name, column mappings, and import behavior flags). If none have been saved yet, returns sensible defaults. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	ExternalLeadsSheetSettings
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/external-sheet-settings [get]
//	@Router			/api/v1/studios/{studioId}/leads/external-sheet-settings [get]
func (h *Handler) getExternalLeadsSheetSettings(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	settings, err := h.svc.GetExternalLeadsSheetSettings(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	if settings == nil {
		httpx.JSON(w, http.StatusOK, map[string]any{
			"spreadsheetId": "", "tabName": "Sheet1",
			"nameColumn": "", "firstNameColumn": "A", "lastNameColumn": "B",
			"emailColumn": "C", "phoneColumn": "D", "sourceColumn": "", "notesColumn": "", "dateColumn": "",
			"hotLeadColumn": "", "trialPurchasedColumn": "",
			"continueAiAfterGreeting": true,
			"autoContactEnabled":      true,
			"landingPageUrl":          "", "landingPageName": "",
			"active": false,
		})
		return
	}
	httpx.JSON(w, http.StatusOK, settings)
}

// saveExternalLeadsSheetSettings godoc
//
//	@Summary		Save external leads sheet import settings
//	@Description	Creates or updates the resolved studio's settings for importing leads from an external Google Sheet, including column mappings and import behavior flags (`autoContactEnabled` defaults to true when omitted). `spreadsheetId` is required. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string								true	"Studio ID"
//	@Param			body		body		saveExternalLeadsSheetSettingsReq	true	"External sheet settings"
//	@Success		200			{object}	ExternalLeadsSheetSettings
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed or missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/external-sheet-settings [post]
//	@Router			/api/v1/studios/{studioId}/leads/external-sheet-settings [post]
func (h *Handler) saveExternalLeadsSheetSettings(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	var req saveExternalLeadsSheetSettingsReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.SpreadsheetID == "" {
		httpx.WriteValidationError(w, map[string]string{"spreadsheetId": "required"})
		return
	}
	autoContactEnabled := true
	if req.AutoContactEnabled != nil {
		autoContactEnabled = *req.AutoContactEnabled
	}
	settings, err := h.svc.SaveExternalLeadsSheetSettings(r.Context(), studioID, ExternalLeadsSheetSettings{
		SpreadsheetID:           req.SpreadsheetID,
		TabName:                 req.TabName,
		NameColumn:              req.NameColumn,
		FirstNameColumn:         req.FirstNameColumn,
		LastNameColumn:          req.LastNameColumn,
		EmailColumn:             req.EmailColumn,
		PhoneColumn:             req.PhoneColumn,
		SourceColumn:            req.SourceColumn,
		NotesColumn:             req.NotesColumn,
		DateColumn:              req.DateColumn,
		HotLeadColumn:           req.HotLeadColumn,
		TrialPurchasedColumn:    req.TrialPurchasedColumn,
		ContinueAIAfterGreeting: req.ContinueAIAfterGreeting,
		AutoContactEnabled:      autoContactEnabled,
		LandingPageURL:          req.LandingPageURL,
		LandingPageName:         req.LandingPageName,
		Active:                  req.Active,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, settings)
}

// externalSheetFromReq converts a request body to a sheet config (autoContactEnabled
// defaults to true when omitted, as in the single-sheet endpoint).
func externalSheetFromReq(req saveExternalLeadsSheetSettingsReq) ExternalLeadsSheetSettings {
	autoContactEnabled := true
	if req.AutoContactEnabled != nil {
		autoContactEnabled = *req.AutoContactEnabled
	}
	return ExternalLeadsSheetSettings{
		SpreadsheetID:           req.SpreadsheetID,
		TabName:                 req.TabName,
		NameColumn:              req.NameColumn,
		FirstNameColumn:         req.FirstNameColumn,
		LastNameColumn:          req.LastNameColumn,
		EmailColumn:             req.EmailColumn,
		PhoneColumn:             req.PhoneColumn,
		SourceColumn:            req.SourceColumn,
		NotesColumn:             req.NotesColumn,
		DateColumn:              req.DateColumn,
		HotLeadColumn:           req.HotLeadColumn,
		TrialPurchasedColumn:    req.TrialPurchasedColumn,
		ContinueAIAfterGreeting: req.ContinueAIAfterGreeting,
		AutoContactEnabled:      autoContactEnabled,
		LandingPageURL:          req.LandingPageURL,
		LandingPageName:         req.LandingPageName,
		Active:                  req.Active,
	}
}

// writeExternalSheetError maps the external-sheet repo errors to HTTP responses.
func writeExternalSheetError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrExternalSheetExists):
		httpx.WriteError(w, http.StatusConflict, "sheet_exists", "this spreadsheet and tab is already added")
	case errors.Is(err, ErrExternalSheetNotFound):
		httpx.WriteError(w, http.StatusNotFound, "not_found", "sheet not found")
	default:
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
	}
}

// listExternalLeadsSheets godoc
//
//	@Summary		List external leads sheets
//	@Description	Returns every external Google Sheet the studio imports leads from (several are allowed, each with its own tab, column mapping and auto-contact options), oldest first.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}	"{sheets: ExternalLeadsSheetSettings[]}"
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/leads/external-sheets [get]
func (h *Handler) listExternalLeadsSheets(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	sheets, err := h.svc.ListExternalLeadsSheets(r.Context(), studioID)
	if err != nil {
		writeExternalSheetError(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"sheets": sheets})
}

// createExternalLeadsSheet godoc
//
//	@Summary		Add an external leads sheet
//	@Description	Adds another external Google Sheet for the studio to import leads from. `spreadsheetId` (an ID or a full URL) is required. Returns 409 if the studio already imports that spreadsheet and tab.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string								true	"Studio ID"
//	@Param			body		body		saveExternalLeadsSheetSettingsReq	true	"Sheet settings"
//	@Success		201			{object}	ExternalLeadsSheetSettings
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed"
//	@Failure		409			{object}	httpx.ErrorResponse	"spreadsheet and tab already added"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/leads/external-sheets [post]
func (h *Handler) createExternalLeadsSheet(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	var req saveExternalLeadsSheetSettingsReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.SpreadsheetID) == "" {
		httpx.WriteValidationError(w, map[string]string{"spreadsheetId": "required"})
		return
	}
	sheet, err := h.svc.CreateExternalLeadsSheet(r.Context(), studioID, externalSheetFromReq(req))
	if err != nil {
		writeExternalSheetError(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, sheet)
}

// updateExternalLeadsSheet godoc
//
//	@Summary		Update an external leads sheet
//	@Description	Replaces one external sheet's settings (spreadsheet, tab, column mapping, auto-contact and import flags). Returns 404 if the sheet isn't this studio's, 409 if the new spreadsheet and tab duplicates another of its sheets.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string								true	"Studio ID"
//	@Param			sheetId		path		string								true	"Sheet ID"
//	@Param			body		body		saveExternalLeadsSheetSettingsReq	true	"Sheet settings"
//	@Success		200			{object}	ExternalLeadsSheetSettings
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed"
//	@Failure		404			{object}	httpx.ErrorResponse	"sheet not found"
//	@Failure		409			{object}	httpx.ErrorResponse	"spreadsheet and tab already added"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/leads/external-sheets/{sheetId} [put]
func (h *Handler) updateExternalLeadsSheet(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	sheetID, err := uuid.Parse(chi.URLParam(r, "sheetId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid sheet id")
		return
	}
	var req saveExternalLeadsSheetSettingsReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.SpreadsheetID) == "" {
		httpx.WriteValidationError(w, map[string]string{"spreadsheetId": "required"})
		return
	}
	sheet, err := h.svc.UpdateExternalLeadsSheet(r.Context(), studioID, sheetID, externalSheetFromReq(req))
	if err != nil {
		writeExternalSheetError(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, sheet)
}

// deleteExternalLeadsSheet godoc
//
//	@Summary		Remove an external leads sheet
//	@Description	Stops importing from one external sheet. Leads already imported from it are kept.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			sheetId		path		string	true	"Sheet ID"
//	@Success		204			"removed"
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid sheet id"
//	@Failure		404			{object}	httpx.ErrorResponse	"sheet not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/leads/external-sheets/{sheetId} [delete]
func (h *Handler) deleteExternalLeadsSheet(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	sheetID, err := uuid.Parse(chi.URLParam(r, "sheetId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid sheet id")
		return
	}
	if err := h.svc.DeleteExternalLeadsSheet(r.Context(), studioID, sheetID); err != nil {
		writeExternalSheetError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// importLeads godoc
//
//	@Summary		Import leads from a file
//	@Description	Bulk-imports leads for the resolved studio from an uploaded .csv, .xlsx, or .xls file (multipart form, 10MB max), assigning them to the given default campaign. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix. Imported leads are never handed to the AI auto-contact worker — use POST .../leads/auto-contact/enable afterwards to explicitly connect leads of a chosen status.
//	@Tags			Leads
//	@Accept			multipart/form-data
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			file		formData	file					true	"CSV or Excel (.xlsx/.xls) file of leads"
//	@Param			campaignId	formData	string					true	"Default campaign ID to assign imported leads to"
//	@Success		200			{object}	map[string]interface{}	"{imported: int, message: string}"
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId, missing/invalid campaignId, malformed multipart form, unsupported file format, or unparseable file"
//	@Failure		500			{object}	httpx.ErrorResponse	"import failed"
//	@Router			/api/v1/admin/leads/import [post]
//	@Router			/api/v1/studios/{studioId}/leads/import [post]
func (h *Handler) importLeads(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}

	// Parse multipart form
	r.Body = http.MaxBytesReader(w, r.Body, 10<<20)
	if err := r.ParseMultipartForm(10 << 20); err != nil { // #nosec G120 -- r.Body is wrapped with http.MaxBytesReader just above (10MB max), which already caps total body size; this rule can't see that
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "failed to parse multipart form")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "file field is required")
		return
	}
	defer file.Close()

	campaignIDStr := r.FormValue("campaignId")
	if campaignIDStr == "" {
		httpx.WriteValidationError(w, map[string]string{"campaignId": "default campaign is required"})
		return
	}
	campaignID, err := uuid.Parse(campaignIDStr)
	if err != nil {
		httpx.WriteValidationError(w, map[string]string{"campaignId": "invalid campaign ID"})
		return
	}

	ext := strings.ToLower(filepath.Ext(header.Filename))
	var rows [][]string

	if ext == ".csv" {
		reader := csv.NewReader(file)
		reader.FieldsPerRecord = -1
		rows, err = reader.ReadAll()
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "invalid_csv", fmt.Sprintf("failed to parse CSV: %v", err))
			return
		}
	} else if ext == ".xlsx" || ext == ".xls" {
		f, err := excelize.OpenReader(file)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "invalid_excel", fmt.Sprintf("failed to open Excel: %v", err))
			return
		}
		sheetName := f.GetSheetName(0)
		if sheetName == "" {
			sheetName = "Sheet1"
		}
		rows, err = f.GetRows(sheetName)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "invalid_excel", fmt.Sprintf("failed to read Excel sheet: %v", err))
			return
		}
	} else {
		httpx.WriteError(w, http.StatusBadRequest, "unsupported_format", "file must be a .csv or .xlsx file")
		return
	}

	count, err := h.svc.ImportLeads(r.Context(), studioID, campaignID, rows)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "import_failed", err.Error())
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"imported": count,
		"message":  fmt.Sprintf("Successfully imported %d leads", count),
	})
}

// enableAutoContactForStatus godoc
//
//	@Summary		Bulk-enable AI auto-contact by status
//	@Description	The Leads page's "Enable AI" control: connects every current lead at any of the given statuses (that hasn't already been contacted) to the AI auto-contact worker. Safe to call more than once — a lead already contacted or already queued is skipped. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string						true	"Studio ID"
//	@Param			request		body		object{statuses=[]string}	true	"Lead statuses to connect, e.g. [\"new\", \"contacted\"]"
//	@Success		200			{object}	map[string]interface{}		"{enqueued: int, message: string}"
//	@Failure		400			{object}	httpx.ErrorResponse		"missing/invalid studioId or statuses"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/auto-contact/enable [post]
//	@Router			/api/v1/studios/{studioId}/leads/auto-contact/enable [post]
func (h *Handler) enableAutoContactForStatus(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	var req struct {
		Statuses []string `json:"statuses"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if len(req.Statuses) == 0 {
		httpx.WriteValidationError(w, map[string]string{"statuses": "at least one status is required"})
		return
	}
	statuses := make([]LeadStatus, 0, len(req.Statuses))
	for _, s := range req.Statuses {
		status := LeadStatus(strings.ToLower(strings.TrimSpace(s)))
		if !status.Valid() {
			httpx.WriteValidationError(w, map[string]string{"statuses": fmt.Sprintf("invalid lead status %q", s)})
			return
		}
		statuses = append(statuses, status)
	}
	enqueued, err := h.svc.EnableAutoContactForLeadsByStatuses(r.Context(), studioID, statuses)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"enqueued": enqueued,
		"message":  fmt.Sprintf("Enabled AI for %d lead(s)", enqueued),
	})
}

// listUniqueSources godoc
//
//	@Summary		List unique lead sources
//	@Description	Returns the distinct `source` values seen across the resolved studio's leads, for populating filter dropdowns. Mounted at both the super-admin prefix and the studio-scoped prefix; see resolveStudioID note on createCampaign above regarding studioId resolution at the super-admin prefix.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{array}		string
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/sources [get]
//	@Router			/api/v1/studios/{studioId}/leads/sources [get]
func (h *Handler) listUniqueSources(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	sources, err := h.svc.GetUniqueSources(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, sources)
}

// listUniqueTags godoc
//
//	@Summary		List unique lead tags
//	@Description	Returns the distinct tags in use across the resolved studio's leads, for populating the Leads tab's tag filter dropdown. Same resolution rules as listUniqueSources above.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{array}		string
//	@Failure		400			{object}	httpx.ErrorResponse	"missing/invalid studioId"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/leads/tags [get]
//	@Router			/api/v1/studios/{studioId}/leads/tags [get]
func (h *Handler) listUniqueTags(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	tags, err := h.svc.GetUniqueTags(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, tags)
}

// listLeadBirthdaysCalendar godoc
//
//	@Summary		List every lead birthday for the calendar view
//	@Description	Returns every lead in this studio that has a date_of_birth set (month/day only, recurring yearly) — the full year-round picture for the Birthdays page's calendar view, as opposed to /birthday-approvals which only covers the next day's approval queue.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{array}		LeadBirthday
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/leads/birthdays-calendar [get]
func (h *Handler) listLeadBirthdaysCalendar(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	birthdays, err := h.svc.ListLeadBirthdays(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, birthdays)
}

// listBirthdayApprovals godoc
//
//	@Summary		List the lead-birthday approval queue
//	@Description	Lists this studio's birthday-message approvals created by BirthdayApprovalWorker, optionally filtered by status (pending/approved/rejected/sent/expired). No status filter returns every row, newest scheduled date first.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			status		query		string	false	"Filter by status"
//	@Success		200			{array}		BirthdayApproval
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid status"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/birthday-approvals [get]
func (h *Handler) listBirthdayApprovals(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	status := BirthdayApprovalStatus(r.URL.Query().Get("status"))
	approvals, err := h.svc.ListBirthdayApprovals(r.Context(), studioID, status)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, approvals)
}

type patchBirthdayApprovalReq struct {
	MessageBody *string                 `json:"messageBody"`
	ImageURL    *string                 `json:"imageUrl"`
	Status      *BirthdayApprovalStatus `json:"status"`
}

// patchBirthdayApproval godoc
//
//	@Summary		Edit or decide a pending birthday approval
//	@Description	Edits a pending approval's message/image, and/or sets status to "approved" or "rejected". Only a currently-pending row can be decided — one already sent/expired/decided is refused.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string						true	"Studio ID"
//	@Param			id			path		string						true	"Birthday approval ID"
//	@Param			body		body		patchBirthdayApprovalReq	true	"Fields to update"
//	@Success		200			{object}	BirthdayApproval
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed or invalid transition"
//	@Failure		404			{object}	httpx.ErrorResponse	"approval not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/birthday-approvals/{id} [patch]
func (h *Handler) patchBirthdayApproval(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.resolveStudioID(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req patchBirthdayApprovalReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	c := identity.MustClaims(r.Context())
	approval, err := h.svc.UpdateBirthdayApproval(r.Context(), studioID, id, UpdateBirthdayApprovalInput{
		MessageBody: req.MessageBody,
		ImageURL:    req.ImageURL,
		Status:      req.Status,
		DecidedBy:   c.UserID,
	})
	if err != nil {
		if errors.Is(err, ErrBirthdayApprovalNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "birthday approval not found")
			return
		}
		if errors.Is(err, ErrBirthdayApprovalInvalidTransition) {
			httpx.WriteError(w, http.StatusBadRequest, "invalid_transition", err.Error())
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, approval)
}
