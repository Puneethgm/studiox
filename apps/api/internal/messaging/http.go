package messaging

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/projectx/api/internal/identity"
	"github.com/projectx/api/internal/integrations/bifrost"
	"github.com/projectx/api/internal/integrations/llm"
	"github.com/projectx/api/internal/integrations/llmgateway"
	"github.com/projectx/api/internal/leads"
	"github.com/projectx/api/internal/platform/httpx"
	"github.com/projectx/api/internal/platform/malwarescan"
	"github.com/projectx/api/internal/studios"
)

type Handler struct {
	svc *Service
	bus Bus

	// Only used by aiGenerateTemplate (Social Planner / message-template AI
	// copy), to run the same Groq->Gemini->Claude waterfall the chat AI
	// worker uses instead of being hardcoded to one provider.
	studiosRepo   *studios.Repo
	llmRepo       *llm.Repo
	bifrostClient *bifrost.Client
	llmGateway    *llmgateway.Client
	// malwareScanner backs task 8.4's upload scanning for uploadMedia.
	// nil skips the scan entirely (uploads behave exactly as before),
	// same nil-is-safe convention used throughout this change.
	malwareScanner malwarescan.Scanner
}

// WithMalwareScanner wires task 8.4's upload scanner into h.
func (h *Handler) WithMalwareScanner(s malwarescan.Scanner) *Handler {
	h.malwareScanner = s
	return h
}

func NewHandler(svc *Service, bus Bus, studiosRepo *studios.Repo, llmRepo *llm.Repo, bifrostClient *bifrost.Client, llmGateway *llmgateway.Client) *Handler {
	return &Handler{
		svc:           svc,
		bus:           bus,
		studiosRepo:   studiosRepo,
		llmRepo:       llmRepo,
		bifrostClient: bifrostClient,
		llmGateway:    llmGateway,
	}
}

func (h *Handler) PublicRoutes(r chi.Router) {
	r.Get("/links/{id}", h.redirectTriggerLink)
	r.Get("/public/leads/{leadId}/trial-checkout", h.getTrialCheckoutInfo)
	r.Post("/public/leads/{leadId}/trial-checkout", h.submitTrialCheckout)
}

// getTrialCheckoutInfo godoc
//
//	@Summary		Get lead info for trial checkout
//	@Description	Public endpoint used by the trial-checkout landing page to look up a lead's basic details before collecting payment. No auth required.
//	@Tags			Messaging (Public)
//	@Produce		json
//	@Param			leadId	path		string	true	"Lead ID"
//	@Success		200		{object}	TrialCheckoutLeadInfo
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid lead id"
//	@Failure		404		{object}	httpx.ErrorResponse	"lead not found"
//	@Router			/api/v1/public/leads/{leadId}/trial-checkout [get]
func (h *Handler) getTrialCheckoutInfo(w http.ResponseWriter, r *http.Request) {
	leadID, err := uuid.Parse(chi.URLParam(r, "leadId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid lead id")
		return
	}
	forMembership := r.URL.Query().Get("mode") == "plan"
	info, err := h.svc.GetTrialCheckoutLeadInfo(r.Context(), leadID, forMembership)
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "lead not found")
		return
	}
	httpx.JSON(w, http.StatusOK, info)
}

type submitTrialCheckoutReq struct {
	FullName    string `json:"fullName"`
	Email       string `json:"email"`
	Gender      string `json:"gender"`
	DateOfBirth string `json:"dateOfBirth"` // "YYYY-MM-DD", optional
}

// submitTrialCheckout godoc
//
//	@Summary		Submit trial checkout details
//	@Description	Public endpoint for a lead to submit their name, email, gender, and date of birth while checking out for a trial. Payment itself happens on the same page via embedded Stripe Elements; this only saves the collected details. No auth required.
//	@Tags			Messaging (Public)
//	@Accept			json
//	@Produce		json
//	@Param			leadId	path		string					true	"Lead ID"
//	@Param			body	body		submitTrialCheckoutReq	true	"Checkout details"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid lead id, missing fullName, or invalid email"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/public/leads/{leadId}/trial-checkout [post]
func (h *Handler) submitTrialCheckout(w http.ResponseWriter, r *http.Request) {
	leadID, err := uuid.Parse(chi.URLParam(r, "leadId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid lead id")
		return
	}
	var req submitTrialCheckoutReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	req.FullName = strings.TrimSpace(req.FullName)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	valErrs := map[string]string{}
	if req.FullName == "" {
		valErrs["fullName"] = "required"
	}
	if len(req.Email) > 255 {
		valErrs["email"] = "must be 255 characters or less"
	} else if _, err := mail.ParseAddress(req.Email); err != nil {
		valErrs["email"] = "invalid email"
	}
	if len(valErrs) > 0 {
		httpx.WriteValidationError(w, valErrs)
		return
	}
	if err := h.svc.SaveTrialCheckoutDetails(r.Context(), leadID, req.FullName, req.Email, req.Gender, req.DateOfBirth); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	// Payment itself now happens on the same page via embedded Stripe
	// Elements (studios.publicCreateTrialPaymentIntent), not a redirect to a
	// separate Stripe-hosted Checkout Session — this endpoint just saves the
	// details collected so far.
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// AdminRoutes are mounted under /api/v1/studios/{studioId}/messaging.
// Studio scoping comes from the surrounding middleware (resolveStudioID +
// RequireActiveStudio); we just trust the path's studioId here.
func (h *Handler) AdminRoutes(r chi.Router) {
	r.Get("/channels", h.listChannels)
	r.Get("/settings/send-spacing", h.getSendSpacing)
	r.Put("/settings/send-spacing", h.setSendSpacing)
	r.Get("/settings/daily-message-limit", h.getDailyMessageLimit)
	r.Put("/settings/daily-message-limit", h.setDailyMessageLimit)
	r.Get("/settings/glofox-first-session", h.getGlofoxFirstSession)
	r.Put("/settings/glofox-first-session", h.setGlofoxFirstSession)
	r.Get("/settings/cold-lead-thresholds", h.getColdLeadThresholds)
	r.Put("/settings/cold-lead-thresholds", h.setColdLeadThresholds)
	r.Get("/settings/ai-active-hours", h.getAIActiveHours)
	r.Put("/settings/ai-active-hours", h.setAIActiveHours)
	r.Get("/leads/cold", h.listColdLeads)
	r.Get("/leads/cold/reengage-prefs", h.getReengagePrefs)
	r.Post("/leads/cold/re-engage", h.reEngageColdLeads)
	r.Post("/leads/cold/move", h.moveColdLead)
	r.Post("/channels/whatsapp", h.connectWhatsApp)
	r.Post("/channels/instagram", h.connectInstagram)
	r.Post("/channels/messenger", h.connectMessenger)
	r.Post("/channels/twilio", h.connectTwilio)
	r.Post("/channels/x", h.connectX)
	r.Post("/channels/telegram", h.connectTelegram)
	r.Post("/channels/line", h.connectLine)
	r.Post("/channels/email", h.connectEmailSMTP)
	r.Delete("/channels/{id}", h.disconnectChannel)
	r.Put("/channels/{id}", h.updateChannel)

	r.Get("/conversations", h.listConversations)
	r.Post("/conversations", h.createConversation)
	r.Post("/conversations/ai/bulk", h.setAllConversationsAI)
	r.Get("/conversations/{id}", h.getConversation)
	r.Get("/conversations/{id}/messages", h.listMessages)
	r.Post("/conversations/{id}/messages", h.sendMessage)
	r.Post("/conversations/{id}/read", h.markRead)
	r.Post("/conversations/{id}/ai", h.setConversationAI)
	r.Post("/conversations/{id}/dnd", h.setConversationDND)
	r.Post("/conversations/{id}/star", h.setConversationStarred)
	r.Post("/conversations/{id}/resolve-escalation", h.resolveConversationEscalation)
	r.Get("/escalations/stats", h.getEscalationStats)
	r.Delete("/conversations/{id}", h.deleteConversation)
	r.Delete("/conversations/{id}/messages/{messageId}", h.deleteMessage)

	// Templates
	r.Get("/templates", h.listTemplates)
	r.Post("/templates", h.createTemplate)
	r.Put("/templates/{id}", h.updateTemplate)
	r.Delete("/templates/{id}", h.deleteTemplate)

	// Trigger Links
	r.Get("/trigger-links", h.listTriggerLinks)
	r.Post("/trigger-links", h.createTriggerLink)
	r.Put("/trigger-links/{id}", h.updateTriggerLink)
	r.Delete("/trigger-links/{id}", h.deleteTriggerLink)

	// Jobs (Automated / Manual Actions)
	r.Get("/jobs", h.listPendingJobs)
	r.Post("/jobs", h.createJob)
	r.Put("/jobs/{id}", h.updateJob)
	r.Post("/jobs/retry-blocked", h.retryAllBlockedJobs)
	r.Post("/jobs/{id}/trigger", h.triggerJobNow)
	r.Delete("/jobs/{id}", h.deleteJob)

	// No-reply follow-up cadence (Decision Trees → Follow-ups tab)
	r.Get("/followup-steps", h.listFollowupSteps)
	r.Put("/followup-steps", h.replaceFollowupSteps)

	// AI Assistant
	r.Post("/ai/generate", h.aiGenerateTemplate)

	// File Upload (images / videos / docs for compose area)
	r.Post("/upload", h.uploadMedia)

	r.Get("/stream", h.stream) // SSE — live updates for the inbox UI

	h.BroadcastRoutes(r) // Manual Actions bulk-send: contact import + scheduled campaigns

	// WhatsApp Web (QR-based) — proxies to the wa-web Node service
	r.Get("/channels/whatsapp-web/qr", h.waWebQR)
	r.Post("/channels/whatsapp-web/disconnect", h.waWebDisconnect)
	r.Get("/channels/whatsapp-web/status", h.waWebStatus)
	r.Post("/channels/whatsapp-web/backfill", h.waWebBackfillTrigger)
	r.Get("/channels/whatsapp-web/backfill", h.waWebBackfillStatus)

	// Telegram (QR-based personal account) — proxies to the tg-web Node service
	r.Get("/channels/telegram-web/qr", h.tgWebQR)
	r.Post("/channels/telegram-web/password", h.tgWebPassword)
	r.Post("/channels/telegram-web/disconnect", h.tgWebDisconnect)
	r.Get("/channels/telegram-web/status", h.tgWebStatus)
	r.Post("/channels/telegram-web/backfill", h.tgWebBackfillTrigger)
	r.Get("/channels/telegram-web/backfill", h.tgWebBackfillStatus)
}

// InternalRoutes are mounted at /internal (not exposed through nginx to public).
// Called by the wa-web Node service to push session events into the Go pipeline.
func (h *Handler) InternalRoutes(r chi.Router) {
	r.Post("/wa-web/connected", h.waWebConnected)
	r.Post("/wa-web/disconnected", h.waWebDisconnected)
	r.Post("/wa-web/inbound", h.waWebInbound)
	r.Post("/wa-web/media", h.waWebMedia)
	r.Post("/wa-web/message-status", h.waWebMessageStatus)
	r.Get("/wa-web/studios", h.waWebStudios)
	r.Post("/wa-web/backfill-running", h.waWebBackfillRunning)
	r.Post("/wa-web/backfill-progress", h.waWebBackfillProgress)
	r.Post("/wa-web/backfill", h.waWebBackfill)
	r.Post("/wa-web/backfill-done", h.waWebBackfillDone)
	r.Post("/wa-web/contact-name", h.waWebContactName)

	r.Post("/tg-web/connected", h.tgWebConnected)
	r.Post("/tg-web/inbound", h.tgWebInbound)
	r.Post("/tg-web/media", h.tgWebMedia)
	r.Get("/tg-web/sessions", h.tgWebSessions)
	r.Post("/tg-web/backfill-running", h.tgWebBackfillRunning)
	r.Post("/tg-web/backfill", h.tgWebBackfill)
	r.Post("/tg-web/backfill-done", h.tgWebBackfillDone)
}

// ============================================================
// channels
// ============================================================

// listChannels godoc
//
//	@Summary		List connected messaging channels
//	@Description	Returns every messaging channel connected for the studio (WhatsApp Meta Cloud API, Instagram, Messenger, Twilio, X, Telegram bot, plus WhatsApp Web / Telegram Web sessions).
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels [get]
func (h *Handler) listChannels(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	list, err := h.svc.ListChannels(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"channels": list})
}

// getSendSpacing godoc
//
//	@Summary		Get WhatsApp send spacing setting
//	@Description	Returns the configured delay, in seconds, enforced between consecutive outbound WhatsApp messages sent by the automation engine (used to avoid provider spam/throttling).
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/send-spacing [get]
func (h *Handler) getSendSpacing(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	seconds, err := h.svc.GetWhatsAppSendSpacing(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"whatsappSendSpacingSeconds": seconds})
}

type setSendSpacingReq struct {
	WhatsAppSendSpacingSeconds int `json:"whatsappSendSpacingSeconds"`
}

// setSendSpacing godoc
//
//	@Summary		Set WhatsApp send spacing setting
//	@Description	Updates the delay, in seconds, enforced between consecutive outbound WhatsApp messages sent by the automation engine.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string				true	"Studio ID"
//	@Param			body		body		setSendSpacingReq	true	"Send spacing settings"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/send-spacing [put]
func (h *Handler) setSendSpacing(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req setSendSpacingReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if err := h.svc.SetWhatsAppSendSpacing(r.Context(), studioID, req.WhatsAppSendSpacingSeconds); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"whatsappSendSpacingSeconds": req.WhatsAppSendSpacingSeconds})
}

// getDailyMessageLimit godoc
//
//	@Summary		Get WhatsApp daily automated message limit
//	@Description	Returns the max number of automation/AI/Manual-Actions-sourced WhatsApp messages this studio may send per Singapore-time day (0 means unlimited), plus how many it has already sent today. A live reply typed directly in a conversation never counts against either number.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/daily-message-limit [get]
func (h *Handler) getDailyMessageLimit(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	limit, err := h.svc.GetWhatsAppDailyMessageLimit(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	sentToday, err := h.svc.CountAutomatedWhatsAppSentToday(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"whatsappDailyMessageLimit": limit, "whatsappSentToday": sentToday})
}

type setDailyMessageLimitReq struct {
	WhatsAppDailyMessageLimit int `json:"whatsappDailyMessageLimit"`
}

// setDailyMessageLimit godoc
//
//	@Summary		Set WhatsApp daily automated message limit
//	@Description	Updates the max number of automation/AI/Manual-Actions-sourced WhatsApp messages this studio may send per Singapore-time day. 0 means unlimited.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		setDailyMessageLimitReq	true	"Daily message limit"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/daily-message-limit [put]
func (h *Handler) setDailyMessageLimit(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req setDailyMessageLimitReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if err := h.svc.SetWhatsAppDailyMessageLimit(r.Context(), studioID, req.WhatsAppDailyMessageLimit); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"whatsappDailyMessageLimit": req.WhatsAppDailyMessageLimit})
}

// getAIActiveHours godoc
//
//	@Summary		Get AI Active Hours
//	@Description	Returns the daily window (in the studio's chosen IANA timezone) during which the AI is allowed to auto-reply. Disabled by default (enabled=false), in which case the window is ignored and AI replies aren't time-restricted. A separate setting from the business-hours availability gate.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/ai-active-hours [get]
func (h *Handler) getAIActiveHours(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	cfg, err := h.svc.GetAIActiveHours(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"aiActiveHoursEnabled":  cfg.Enabled,
		"aiActiveHoursStart":    cfg.Start,
		"aiActiveHoursEnd":      cfg.End,
		"aiActiveHoursTimezone": cfg.Timezone,
	})
}

type setAIActiveHoursReq struct {
	AIActiveHoursEnabled  bool   `json:"aiActiveHoursEnabled"`
	AIActiveHoursStart    string `json:"aiActiveHoursStart"`
	AIActiveHoursEnd      string `json:"aiActiveHoursEnd"`
	AIActiveHoursTimezone string `json:"aiActiveHoursTimezone"`
}

// setAIActiveHours godoc
//
//	@Summary		Set AI Active Hours
//	@Description	Updates the daily window during which the AI is allowed to auto-reply, and the IANA timezone it's interpreted in. An end time earlier than start is treated as an overnight window (e.g. 22:00-02:00).
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string				true	"Studio ID"
//	@Param			body		body		setAIActiveHoursReq	true	"AI active hours"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/ai-active-hours [put]
func (h *Handler) setAIActiveHours(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req setAIActiveHoursReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if _, err := time.Parse("15:04", req.AIActiveHoursStart); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_time", "start time must be HH:MM")
		return
	}
	if _, err := time.Parse("15:04", req.AIActiveHoursEnd); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_time", "end time must be HH:MM")
		return
	}
	if _, err := time.LoadLocation(req.AIActiveHoursTimezone); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_timezone", "timezone must be a valid IANA zone name")
		return
	}
	if err := h.svc.SetAIActiveHours(r.Context(), studioID, req.AIActiveHoursEnabled, req.AIActiveHoursStart, req.AIActiveHoursEnd, req.AIActiveHoursTimezone); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"aiActiveHoursEnabled":  req.AIActiveHoursEnabled,
		"aiActiveHoursStart":    req.AIActiveHoursStart,
		"aiActiveHoursEnd":      req.AIActiveHoursEnd,
		"aiActiveHoursTimezone": req.AIActiveHoursTimezone,
	})
}

// getGlofoxFirstSession godoc
//
//	@Summary		Get Glofox first-session automation switch
//	@Description	Whether the automated "congrats on your first session" WhatsApp message is switched on for this studio. Off by default; nothing is sent until an admin turns it on.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/glofox-first-session [get]
func (h *Handler) getGlofoxFirstSession(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	enabled, err := h.svc.GetGlofoxFirstSessionEnabled(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"enabled": enabled})
}

type setGlofoxFirstSessionReq struct {
	Enabled bool `json:"enabled"`
}

// setGlofoxFirstSession godoc
//
//	@Summary		Set Glofox first-session automation switch
//	@Description	Turns the automated first-session WhatsApp message on or off for this studio. Turning it on only covers sessions attended from that moment onward, never past ones.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string						true	"Studio ID"
//	@Param			body		body		setGlofoxFirstSessionReq	true	"Switch"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/glofox-first-session [put]
func (h *Handler) setGlofoxFirstSession(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req setGlofoxFirstSessionReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if err := h.svc.SetGlofoxFirstSessionEnabled(r.Context(), studioID, req.Enabled); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"enabled": req.Enabled})
}

// getColdLeadThresholds godoc
//
//	@Summary		Get Cold Leads day thresholds
//	@Description	Returns how many days of silence before a never-contacted-back lead, and a lead that replied then went quiet, are flagged Cold. Applied by the periodic Cold Leads scanner, not live per-request.
//	@Tags			Messaging - Leads
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/cold-lead-thresholds [get]
func (h *Handler) getColdLeadThresholds(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	neverReplied, stalled, err := h.svc.GetColdLeadThresholds(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"coldNeverRepliedDays": neverReplied, "coldStalledDays": stalled})
}

type setColdLeadThresholdsReq struct {
	ColdNeverRepliedDays int `json:"coldNeverRepliedDays"`
	ColdStalledDays      int `json:"coldStalledDays"`
}

// setColdLeadThresholds godoc
//
//	@Summary		Set Cold Leads day thresholds
//	@Description	Updates the never-replied and stalled day thresholds the Cold Leads scanner uses for this studio.
//	@Tags			Messaging - Leads
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string						true	"Studio ID"
//	@Param			body		body		setColdLeadThresholdsReq	true	"Cold lead thresholds"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/settings/cold-lead-thresholds [put]
func (h *Handler) setColdLeadThresholds(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req setColdLeadThresholdsReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.ColdNeverRepliedDays < 1 || req.ColdStalledDays < 1 {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_threshold", "thresholds must be at least 1 day")
		return
	}
	if err := h.svc.SetColdLeadThresholds(r.Context(), studioID, req.ColdNeverRepliedDays, req.ColdStalledDays); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"coldNeverRepliedDays": req.ColdNeverRepliedDays, "coldStalledDays": req.ColdStalledDays})
}

// listColdLeads godoc
//
//	@Summary		List cold (contacted, never replied) leads
//	@Description	Returns leads the automation has messaged at least once but who have never sent a single inbound reply, for the Pipeline's cold-lead re-engagement view.
//	@Tags			Messaging - Leads
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/leads/cold [get]
func (h *Handler) listColdLeads(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	leads, err := h.svc.ListColdLeads(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"leads": leads})
}

type reEngageColdLeadsReq struct {
	ConversationIDs []string   `json:"conversationIds"`
	Message         string     `json:"message"`
	TemplateID      *uuid.UUID `json:"templateId"`
}

// reEngageColdLeads godoc
//
//	@Summary		Re-engage selected cold conversations
//	@Description	Sends an opening message into each given conversation (resetting the lead's automation stage back to awaiting_interest when a lead is attached) and re-schedules the follow-up cascade. templateId or message overrides the studio's plain greeting_message and is remembered for next time.
//	@Tags			Messaging - Leads
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		reEngageColdLeadsReq	true	"Conversation IDs to re-engage, plus an optional message/templateId override"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid JSON or conversation id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/leads/cold/re-engage [post]
func (h *Handler) reEngageColdLeads(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req reEngageColdLeadsReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if len(req.ConversationIDs) == 0 {
		httpx.WriteError(w, http.StatusBadRequest, "validation", "conversationIds is required")
		return
	}
	convIDs := make([]uuid.UUID, 0, len(req.ConversationIDs))
	for _, s := range req.ConversationIDs {
		id, err := uuid.Parse(s)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_id", fmt.Sprintf("invalid conversation id: %s", s))
			return
		}
		convIDs = append(convIDs, id)
	}
	sent, err := h.svc.ReEngageColdLeads(r.Context(), studioID, convIDs, req.Message, req.TemplateID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"sent": sent})
}

// getReengagePrefs godoc
//
//	@Summary		Get the Re-engage modal's pre-fill
//	@Description	Returns the admin's last-used re-engage message/templateId for this studio (empty if never customized), plus the studio's plain greeting_message to fall back to.
//	@Tags			Messaging - Leads
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/leads/cold/reengage-prefs [get]
func (h *Handler) getReengagePrefs(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	prefs, err := h.svc.repo.GetReengagePrefs(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	studio, err := h.studiosRepo.GetByID(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	greeting := studio.GreetingMessage
	if greeting == "" {
		greeting = defaultGreetingTemplate
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"message":         prefs.Message,
		"templateId":      prefs.TemplateID,
		"defaultGreeting": greeting,
	})
}

type moveColdLeadReq struct {
	ConversationID string `json:"conversationId"`
	Status         string `json:"status"`
}

// moveColdLead godoc
//
//	@Summary		Move a cold conversation into a Pipeline status
//	@Description	Drag-and-drop target for the Pipeline's Cold Leads column. If the conversation has no lead yet (backfilled WhatsApp Web history), one is created first, then its status is set — same effect as the normal Pipeline drag-and-drop, just starting from a conversation instead of an existing lead.
//	@Tags			Messaging - Leads
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string				true	"Studio ID"
//	@Param			body		body		moveColdLeadReq		true	"Conversation and target status"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid JSON, conversation id, or status"
//	@Failure		404			{object}	httpx.ErrorResponse	"conversation not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/leads/cold/move [post]
func (h *Handler) moveColdLead(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req moveColdLeadReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	convID, err := uuid.Parse(req.ConversationID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid conversation id")
		return
	}
	if !leads.LeadStatus(req.Status).Valid() {
		httpx.WriteError(w, http.StatusBadRequest, "validation", "invalid status")
		return
	}
	leadID, err := h.svc.MoveColdLeadToStatus(r.Context(), studioID, convID, req.Status)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "conversation not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"leadId": leadID})
}

type connectMetaReq struct {
	ExternalID    string `json:"externalId"`    // ID or phone
	ParentID      string `json:"parentId"`      // WABA ID or App ID
	DisplayHandle string `json:"displayHandle"` // handle or name
	AccessToken   string `json:"accessToken"`
}

// connectWhatsApp godoc
//
//	@Summary		Connect a WhatsApp Business (Meta Cloud API) channel
//	@Description	Registers a WhatsApp Business Platform number for the studio using the WABA ID, phone number ID, display phone, and a long-lived access token.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"WhatsApp connection details: wabaId, phoneNumberId, displayPhone, accessToken"
//	@Success		201			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/whatsapp [post]
func (h *Handler) connectWhatsApp(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		WABAID        string `json:"wabaId"`
		PhoneNumberID string `json:"phoneNumberId"`
		DisplayPhone  string `json:"displayPhone"`
		AccessToken   string `json:"accessToken"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.ConnectMetaChannel(r.Context(), studioID, ConnectMetaInput{
		Kind:          KindWhatsAppMeta,
		ExternalID:    req.PhoneNumberID,
		ParentID:      req.WABAID,
		DisplayHandle: req.DisplayPhone,
		AccessToken:   req.AccessToken,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, ch)
}

// connectInstagram godoc
//
//	@Summary		Connect an Instagram channel
//	@Description	Registers an Instagram (Meta) messaging account for the studio using its external ID, parent (app/page) ID, display handle, and access token.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string			true	"Studio ID"
//	@Param			body		body		connectMetaReq	true	"Instagram connection details"
//	@Success		201			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/instagram [post]
func (h *Handler) connectInstagram(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req connectMetaReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.ConnectMetaChannel(r.Context(), studioID, ConnectMetaInput{
		Kind:          KindInstagramMeta,
		ExternalID:    req.ExternalID,
		ParentID:      req.ParentID,
		DisplayHandle: req.DisplayHandle,
		AccessToken:   req.AccessToken,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, ch)
}

// connectMessenger godoc
//
//	@Summary		Connect a Facebook Messenger channel
//	@Description	Registers a Facebook Messenger (Meta) account for the studio using its external ID, parent (app/page) ID, display handle, and access token.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string			true	"Studio ID"
//	@Param			body		body		connectMetaReq	true	"Messenger connection details"
//	@Success		201			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/messenger [post]
func (h *Handler) connectMessenger(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req connectMetaReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.ConnectMetaChannel(r.Context(), studioID, ConnectMetaInput{
		Kind:          KindMessengerMeta,
		ExternalID:    req.ExternalID,
		ParentID:      req.ParentID,
		DisplayHandle: req.DisplayHandle,
		AccessToken:   req.AccessToken,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, ch)
}

// connectTwilio godoc
//
//	@Summary		Connect a Twilio SMS/WhatsApp channel
//	@Description	Registers a Twilio-backed channel (SMS or WhatsApp via Twilio) for the studio using an Account SID, Auth Token, and the sending phone number.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"Twilio connection details: accountSid, authToken, phoneNumber"
//	@Success		201			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/twilio [post]
func (h *Handler) connectTwilio(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		AccountSID  string `json:"accountSid"`
		AuthToken   string `json:"authToken"`
		PhoneNumber string `json:"phoneNumber"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.ConnectTwilioChannel(r.Context(), studioID, ConnectTwilioInput{
		AccountSID:  req.AccountSID,
		AuthToken:   req.AuthToken,
		PhoneNumber: req.PhoneNumber,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, ch)
}

// connectTelegram godoc
//
//	@Summary		Connect a Telegram bot channel
//	@Description	Registers a Telegram bot channel for the studio using a bot token issued by BotFather. Distinct from the QR-based Telegram Web (personal account) integration.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"Telegram connection details: botToken"
//	@Success		201			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/telegram [post]
func (h *Handler) connectTelegram(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		BotToken string `json:"botToken"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.ConnectTelegramChannel(r.Context(), studioID, ConnectTelegramInput{
		BotToken: req.BotToken,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, ch)
}

// connectLine godoc
//
//	@Summary		Connect a LINE Messaging API channel
//	@Description	Registers a LINE channel for the studio using the channel access token and channel secret from the LINE Developers console.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"LINE connection details: channelAccessToken, channelSecret"
//	@Success		201			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/line [post]
func (h *Handler) connectLine(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		ChannelAccessToken string `json:"channelAccessToken"`
		ChannelSecret      string `json:"channelSecret"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.ConnectLineChannel(r.Context(), studioID, ConnectLineInput{
		ChannelAccessToken: req.ChannelAccessToken,
		ChannelSecret:      req.ChannelSecret,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, ch)
}

// connectEmailSMTP godoc
//
//	@Summary		Connect a studio's own outbound email account
//	@Description	Registers a studio-owned SMTP account (host/port/user/password/from) for outbound email. Outbound-only — separate from the platform's global password-reset SMTP config and not an inbox channel. Credentials are verified (AUTH handshake, no message sent) before being stored, and encrypted at rest.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"Email connection details: host, port, user, password, from"
//	@Success		201			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/email [post]
func (h *Handler) connectEmailSMTP(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		Host     string `json:"host"`
		Port     int    `json:"port"`
		User     string `json:"user"`
		Password string `json:"password"`
		From     string `json:"from"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.ConnectEmailSMTPChannel(r.Context(), studioID, ConnectEmailSMTPInput{
		Host:     req.Host,
		Port:     req.Port,
		User:     req.User,
		Password: req.Password,
		From:     req.From,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, ch)
}

// connectX godoc
//
//	@Summary		Connect an X (Twitter) DM channel
//	@Description	Registers an X (Twitter) direct-message channel for the studio using OAuth 1.0a consumer key/secret and access token/secret, plus the X handle.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"X connection details: consumer_key, consumer_secret, access_token, access_token_secret, x_handle"
//	@Success		201			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/x [post]
func (h *Handler) connectX(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		ConsumerKey       string `json:"consumer_key"`
		ConsumerSecret    string `json:"consumer_secret"`
		AccessToken       string `json:"access_token"`
		AccessTokenSecret string `json:"access_token_secret"`
		XHandle           string `json:"x_handle"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.ConnectXChannel(r.Context(), studioID, ConnectXInput{
		ConsumerKey:       req.ConsumerKey,
		ConsumerSecret:    req.ConsumerSecret,
		AccessToken:       req.AccessToken,
		AccessTokenSecret: req.AccessTokenSecret,
		XHandle:           req.XHandle,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, ch)
}

// disconnectChannel godoc
//
//	@Summary		Disconnect a messaging channel
//	@Description	Removes a connected channel (WhatsApp, Instagram, Messenger, Twilio, X, or Telegram) from the studio.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Channel ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		404	{object}	httpx.ErrorResponse	"channel not found"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/channels/{id} [delete]
func (h *Handler) disconnectChannel(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	if err := h.svc.DisconnectChannel(r.Context(), studioID, id); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "channel not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.NoContent(w)
}

// updateChannel godoc
//
//	@Summary		Update a messaging channel
//	@Description	Updates connection details (external ID, parent ID, display handle, access token) for an existing channel.
//	@Tags			Messaging - Channels
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			id			path		string					true	"Channel ID"
//	@Param			body		body		map[string]interface{}	true	"Channel fields to update: externalId, parentId, displayHandle, accessToken"
//	@Success		200			{object}	ChannelAccount
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Failure		404			{object}	httpx.ErrorResponse	"channel not found"
//	@Router			/api/v1/studios/{studioId}/messaging/channels/{id} [put]
func (h *Handler) updateChannel(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req struct {
		ExternalID    string `json:"externalId"`
		ParentID      string `json:"parentId"`
		DisplayHandle string `json:"displayHandle"`
		AccessToken   string `json:"accessToken"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ch, err := h.svc.UpdateChannel(r.Context(), studioID, id, req.ExternalID, req.ParentID, req.DisplayHandle, req.AccessToken)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "channel not found")
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, ch)
}

// ============================================================
// conversations + messages
// ============================================================

// listConversations godoc
//
//	@Summary		List conversations
//	@Description	Returns the studio's inbox conversations across all channels, with optional filtering by status, channel kind, and escalation state, and pagination via limit/offset.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			status		query		string	false	"Filter by conversation status"
//	@Param			channelKind	query		string	false	"Filter by channel kind (e.g. whatsapp, instagram, messenger, twilio, x, telegram)"
//	@Param			escalated	query		bool	false	"Filter to only escalated (or non-escalated) conversations"
//	@Param			search		query		string	false	"Case-insensitive substring match against the contact's name or number — runs in the database, so it finds matches beyond whatever page the caller has loaded so far"
//	@Param			limit		query		int		false	"Max results to return"
//	@Param			offset		query		int		false	"Result offset for pagination"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations [get]
func (h *Handler) listConversations(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	f := ListConversationsFilter{}
	if v := q.Get("status"); v != "" {
		s := ConvStatus(v)
		f.Status = &s
	}
	if v := q.Get("limit"); v != "" {
		n, _ := strconv.Atoi(v)
		f.Limit = n
	}
	if v := q.Get("channelKind"); v != "" {
		k := ChannelKind(v)
		if k.Valid() {
			f.ChannelKind = &k
		}
	}
	if v := q.Get("offset"); v != "" {
		n, _ := strconv.Atoi(v)
		f.Offset = n
	}
	if v := q.Get("escalated"); v != "" {
		b := v == "true"
		f.Escalated = &b
	}
	if v := q.Get("search"); v != "" {
		f.Search = &v
	}
	list, total, err := h.svc.ListConversations(r.Context(), studioID, f)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"conversations": list, "total": total})
}

// getConversation godoc
//
//	@Summary		Get a conversation
//	@Description	Returns a single conversation by ID, including its current status, channel, and AI/DND/escalation state.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			id			path		string	true	"Conversation ID"
//	@Success		200			{object}	Conversation
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		404			{object}	httpx.ErrorResponse	"conversation not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id} [get]
func (h *Handler) getConversation(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	c, err := h.svc.GetConversation(r.Context(), studioID, id)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "conversation not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, c)
}

type createConversationReq struct {
	ChannelKind  ChannelKind `json:"channelKind"`
	ContactValue string      `json:"contactValue"`
	DisplayName  string      `json:"displayName"`
}

// createConversation godoc
//
//	@Summary		Start a new conversation
//	@Description	Creates a new conversation with a contact on a given channel (e.g. starting a manual WhatsApp/Instagram/Messenger/Telegram/X thread). Requires that a channel of the given kind already be connected.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		createConversationReq	true	"New conversation details"
//	@Success		201			{object}	Conversation
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid input or no channel connected for that kind"
//	@Router			/api/v1/studios/{studioId}/messaging/conversations [post]
func (h *Handler) createConversation(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req createConversationReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	conv, err := h.svc.CreateConversation(r.Context(), studioID, CreateConversationInput{
		ChannelKind:  req.ChannelKind,
		ContactValue: req.ContactValue,
		DisplayName:  req.DisplayName,
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusBadRequest, "no_channel", "connect a channel before starting a conversation")
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, conv)
}

// listMessages godoc
//
//	@Summary		List messages in a conversation
//	@Description	Returns the message history for a conversation, most recent first, up to the given limit (default 100).
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			id			path		string	true	"Conversation ID"
//	@Param			limit		query		int		false	"Max messages to return (default 100)"
//	@Param			before		query		string	false	"RFC3339 timestamp — returns the `limit` messages immediately before this instead of the most recent ones, for loading older history on scroll-up"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id}/messages [get]
func (h *Handler) listMessages(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	limit := 100
	if v := r.URL.Query().Get("limit"); v != "" {
		n, _ := strconv.Atoi(v)
		if n > 0 {
			limit = n
		}
	}
	var before *time.Time
	if v := r.URL.Query().Get("before"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_before", "before must be an RFC3339 timestamp")
			return
		}
		before = &t
	}
	msgs, err := h.svc.ListMessages(r.Context(), studioID, id, limit, before)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"messages": msgs})
}

type sendMessageReq struct {
	Body        string       `json:"body"`
	Attachments []Attachment `json:"attachments"`
}

// sendMessage godoc
//
//	@Summary		Send an outbound message
//	@Description	Enqueues an outbound reply (text and/or up to 10 attachments) from a staff member on the given conversation, to be delivered via its channel's outbound worker. Body is limited to 10,000 characters.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string			true	"Studio ID"
//	@Param			id			path		string			true	"Conversation ID"
//	@Param			body		body		sendMessageReq	true	"Message body and attachments"
//	@Success		202			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id, invalid input, message too long, or too many attachments"
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id}/messages [post]
func (h *Handler) sendMessage(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req sendMessageReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if len(req.Body) > 10000 {
		httpx.WriteValidationError(w, map[string]string{"body": "message must be 10,000 characters or less"})
		return
	}
	if len(req.Attachments) > 10 {
		httpx.WriteValidationError(w, map[string]string{"attachments": "maximum 10 attachments per message"})
		return
	}
	c := identity.MustClaims(r.Context())
	jobID, err := h.svc.EnqueueReply(r.Context(), SendInput{
		StudioID:       studioID,
		ConversationID: id,
		UserID:         c.UserID,
		Body:           req.Body,
		Attachments:    req.Attachments,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusAccepted, map[string]any{"jobId": jobID})
}

// markRead godoc
//
//	@Summary		Mark a conversation as read
//	@Description	Clears the unread indicator for a conversation in the inbox.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Conversation ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id}/read [post]
func (h *Handler) markRead(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	if err := h.svc.MarkRead(r.Context(), studioID, id); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.NoContent(w)
}

// deleteMessage godoc
//
//	@Summary		Delete a message (WhatsApp "delete for everyone")
//	@Description	Requests a real WhatsApp delete-for-everyone via Baileys — only possible for an outbound message on a whatsapp_web conversation, and only within whatever time window WhatsApp's own servers currently enforce. See Service.DeleteMessage's doc comment for the full constraints; this is not a local hide.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Conversation ID"
//	@Param			messageId	path	string	true	"Message ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id, wrong channel, message already deleted/inbound, or WhatsApp rejected the delete (likely outside its time window)"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id}/messages/{messageId} [delete]
func (h *Handler) deleteMessage(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	convID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid conversation id")
		return
	}
	msgID, err := uuid.Parse(chi.URLParam(r, "messageId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid message id")
		return
	}
	if err := h.svc.DeleteMessage(r.Context(), studioID, convID, msgID); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.NoContent(w)
}

// deleteConversation archives (closes) a conversation. The inbox UI presents
// this as "delete" but message history is preserved rather than hard-deleted.

// setConversationAI godoc
//
//	@Summary		Toggle AI auto-reply for a conversation
//	@Description	Enables or disables the AI auto-reply automation for a single conversation, overriding the studio-wide default for that conversation.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			id			path		string					true	"Conversation ID"
//	@Param			body		body		map[string]interface{}	true	"AI enabled flag: enabled"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id}/ai [post]
func (h *Handler) setConversationAI(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if !httpx.DecodeJSON(w, r, &body) {
		return
	}
	if err := h.svc.repo.SetConversationAIEnabled(r.Context(), studioID, id, body.Enabled); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	// Turning AI off should also stop anything already queued moments before
	// the toggle — otherwise a reply queued just before this request still
	// goes out. Best-effort: the toggle itself already succeeded above.
	if !body.Enabled {
		if _, err := h.svc.repo.CancelPendingAIJobsForConversation(r.Context(), studioID, id); err != nil {
			slog.Error("cancel pending ai jobs after ai disabled", "conversation", id, "err", err)
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"enabled": body.Enabled})
}

// setConversationDND godoc
//
//	@Summary		Toggle Do Not Disturb for a conversation
//	@Description	Sets Do Not Disturb directly on a conversation, silencing outbound automation to it. This is the counterpart to the lead-scoped DND endpoint, used for conversations with no linked lead (e.g. imported WhatsApp Web contacts).
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			id			path		string					true	"Conversation ID"
//	@Param			body		body		map[string]interface{}	true	"DND enabled flag: enabled"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id}/dnd [post]
func (h *Handler) setConversationDND(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if !httpx.DecodeJSON(w, r, &body) {
		return
	}
	if err := h.svc.repo.SetConversationDNDEnabled(r.Context(), studioID, id, body.Enabled); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"enabled": body.Enabled})
}

// setConversationStarred godoc
//
//	@Summary		Toggle starred on a conversation
//	@Description	Sets the shared, studio-wide starred flag on a conversation. Starring is visible to every staff member on the studio, not just the person who starred it.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			id			path		string					true	"Conversation ID"
//	@Param			body		body		map[string]interface{}	true	"Starred flag: starred"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id}/star [post]
func (h *Handler) setConversationStarred(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var body struct {
		Starred bool `json:"starred"`
	}
	if !httpx.DecodeJSON(w, r, &body) {
		return
	}
	if err := h.svc.SetStarred(r.Context(), studioID, id, body.Starred); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"starred": body.Starred})
}

// resolveConversationEscalation clears a decision-tree escalation, restoring
// AI auto-reply and moving the conversation back into the regular Inbox list.
//
// resolveConversationEscalation godoc
//
//	@Summary		Resolve a conversation escalation
//	@Description	Clears a decision-tree escalation on a conversation, restoring AI auto-reply and moving the conversation back into the regular inbox list.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Conversation ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id}/resolve-escalation [post]
func (h *Handler) resolveConversationEscalation(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	// Also clears the Leads-page "needs follow up" badge, if this
	// escalation came from SendTrialPaymentLink's disabled-payment path —
	// resolving here is the one deliberate action that should close out
	// both signals together. Best-effort: a lookup failure shouldn't block
	// resolving the escalation itself.
	if conv, err := h.svc.repo.GetConversation(r.Context(), studioID, id); err == nil && conv.LeadID != nil {
		_ = h.svc.repo.SetLeadNeedsManualFollowup(r.Context(), *conv.LeadID, false)
	}
	if err := h.svc.repo.ResolveConversationEscalation(r.Context(), studioID, id); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.NoContent(w)
}

// getEscalationStats godoc
//
//	@Summary		Get escalation Dashboard KPI snapshot
//	@Description	Returns how many conversations are currently escalated and how many are currently resolved (escalated at some point, then resolved, and not escalated again since).
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	EscalationStats
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/escalations/stats [get]
func (h *Handler) getEscalationStats(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	stats, err := h.svc.GetEscalationStats(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, stats)
}

// ============================================================
// no-reply follow-up cadence
// ============================================================

// listFollowupSteps godoc
//
//	@Summary		List no-reply follow-up steps
//	@Description	Returns the configured cadence of automated follow-up messages sent when a lead does not reply (Decision Trees → Follow-ups tab), each with a delay in minutes and a message template.
//	@Tags			Messaging - Follow-ups
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/followup-steps [get]
func (h *Handler) listFollowupSteps(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	steps, err := h.svc.repo.ListFollowupSteps(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"steps": steps})
}

type replaceFollowupStepsReq struct {
	Steps []struct {
		DelayMinutes    int        `json:"delayMinutes"`
		MessageTemplate string     `json:"messageTemplate"`
		TemplateID      *uuid.UUID `json:"templateId"`
	} `json:"steps"`
}

// replaceFollowupSteps godoc
//
//	@Summary		Replace no-reply follow-up steps
//	@Description	Replaces the entire cadence of automated follow-up messages sent when a lead does not reply. Each step requires a positive delay in minutes, and either a templateId (linking to a saved message_templates row) or a non-empty messageTemplate fallback text.
//	@Tags			Messaging - Follow-ups
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		replaceFollowupStepsReq	true	"Full list of follow-up steps"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"validation failed"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/followup-steps [put]
func (h *Handler) replaceFollowupSteps(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req replaceFollowupStepsReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	errs := map[string]string{}
	steps := make([]FollowupStep, 0, len(req.Steps))
	for i, s := range req.Steps {
		if s.DelayMinutes <= 0 {
			errs[fmt.Sprintf("steps[%d].delayMinutes", i)] = "must be greater than 0"
		}
		if s.TemplateID == nil && strings.TrimSpace(s.MessageTemplate) == "" {
			errs[fmt.Sprintf("steps[%d].messageTemplate", i)] = "required when no template is selected"
		}
		steps = append(steps, FollowupStep{DelayMinutes: s.DelayMinutes, MessageTemplate: s.MessageTemplate, TemplateID: s.TemplateID})
	}
	if len(errs) > 0 {
		httpx.WriteValidationError(w, errs)
		return
	}
	if err := h.svc.repo.ReplaceFollowupSteps(r.Context(), studioID, steps); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	updated, err := h.svc.repo.ListFollowupSteps(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"steps": updated})
}

// setAllConversationsAI godoc
//
//	@Summary		Bulk toggle AI auto-reply for all conversations
//	@Description	Enables or disables the AI auto-reply automation across every conversation in the studio in one call.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"AI enabled flag: enabled"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/ai/bulk [post]
func (h *Handler) setAllConversationsAI(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if !httpx.DecodeJSON(w, r, &body) {
		return
	}
	if err := h.svc.repo.SetAllConversationsAIEnabled(r.Context(), studioID, body.Enabled); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"enabled": body.Enabled})
}

// deleteConversation godoc
//
//	@Summary		Delete (archive) a conversation
//	@Description	Closes/archives a conversation. Presented as "delete" in the inbox UI, but message history is preserved rather than hard-deleted.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Conversation ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/conversations/{id} [delete]
func (h *Handler) deleteConversation(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	if err := h.svc.CloseConversation(r.Context(), studioID, id); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.NoContent(w)
}

// ============================================================
// SSE — live updates for the inbox UI
// ============================================================

// stream sends an event-stream over chunked HTTP. Each event is a
// JSON-serialised messaging.Event. The browser EventSource API auto-reconnects
// with `Last-Event-ID`, but we don't replay history server-side at L1 — clients
// re-fetch on reconnect.

// stream godoc
//
//	@Summary		Live inbox event stream (SSE)
//	@Description	Long-lived Server-Sent Events connection that pushes real-time messaging.Event updates (new messages, status changes, etc.) for the studio's inbox. The client should treat this as a persistent stream, not a single JSON response; it auto-reconnects via the browser EventSource API and receives periodic heartbeat comments to keep proxies from closing the connection.
//	@Tags			Messaging - Conversations
//	@Security		CookieAuth
//	@Produce		text/event-stream
//	@Param			studioId	path	string	true	"Studio ID"
//	@Success		200
//	@Router			/api/v1/studios/{studioId}/messaging/stream [get]
func (h *Handler) stream(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no") // disable nginx buffering
	w.WriteHeader(http.StatusOK)

	// Initial hello so the client knows the stream is live.
	fmt.Fprintf(w, ": connected\n\n")
	flusher.Flush()

	ch, unsub := h.bus.Subscribe(studioID)
	defer unsub()

	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-heartbeat.C:
			// Comment line keeps proxies from killing the connection.
			fmt.Fprintf(w, ": ping\n\n")
			flusher.Flush()
		case evt, ok := <-ch:
			if !ok {
				return
			}
			fmt.Fprintf(w, "event: %s\n", evt.Kind)
			fmt.Fprintf(w, "data: %s\n\n", evt.JSON())
			flusher.Flush()
		}
	}
}

// ============================================================
// helpers
// ============================================================

// studioIDFromPath extracts the studioId path param. Always present because
// the routes mount under /studios/{studioId}/messaging.
func studioIDFromPath(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	c := identity.MustClaims(r.Context())

	// Super admins can access any studio via URL param
	if c.IsSuper() {
		studioIDStr := chi.URLParam(r, "studioId")
		if studioIDStr == "" {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "studioId parameter required")
			return uuid.Nil, false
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

// ============================================================
// templates handlers
// ============================================================

// listTemplates godoc
//
//	@Summary		List message templates
//	@Description	Returns the reusable message templates (with body, channel kinds, and attachments) configured for the studio's compose area and automation jobs.
//	@Tags			Messaging - Templates
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/templates [get]
func (h *Handler) listTemplates(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	list, err := h.svc.ListTemplates(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"templates": list})
}

// createTemplate godoc
//
//	@Summary		Create a message template
//	@Description	Creates a reusable message template with a name, body, the channel kinds it applies to, and optional attachments.
//	@Tags			Messaging - Templates
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"Template fields: name, body, channelKinds, attachments"
//	@Success		201			{object}	MessageTemplate
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/templates [post]
func (h *Handler) createTemplate(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		Name         string       `json:"name"`
		Body         string       `json:"body"`
		ChannelKinds []string     `json:"channelKinds"`
		Attachments  []Attachment `json:"attachments"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	mt, err := h.svc.CreateTemplate(r.Context(), studioID, req.Name, req.Body, req.ChannelKinds, req.Attachments)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, mt)
}

// updateTemplate godoc
//
//	@Summary		Update a message template
//	@Description	Updates an existing message template's name, body, channel kinds, and attachments.
//	@Tags			Messaging - Templates
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			id			path		string					true	"Template ID"
//	@Param			body		body		map[string]interface{}	true	"Template fields: name, body, channelKinds, attachments"
//	@Success		200			{object}	MessageTemplate
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Failure		404			{object}	httpx.ErrorResponse	"template not found"
//	@Router			/api/v1/studios/{studioId}/messaging/templates/{id} [put]
func (h *Handler) updateTemplate(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req struct {
		Name         string       `json:"name"`
		Body         string       `json:"body"`
		ChannelKinds []string     `json:"channelKinds"`
		Attachments  []Attachment `json:"attachments"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	mt, err := h.svc.UpdateTemplate(r.Context(), studioID, id, req.Name, req.Body, req.ChannelKinds, req.Attachments)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "template not found")
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, mt)
}

// deleteTemplate godoc
//
//	@Summary		Delete a message template
//	@Description	Permanently deletes a message template.
//	@Tags			Messaging - Templates
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Template ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		404	{object}	httpx.ErrorResponse	"template not found"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/templates/{id} [delete]
func (h *Handler) deleteTemplate(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	if err := h.svc.DeleteTemplate(r.Context(), studioID, id); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "template not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.NoContent(w)
}

// ============================================================
// trigger links handlers
// ============================================================

// listTriggerLinks godoc
//
//	@Summary		List trigger links
//	@Description	Returns the studio's trigger links — short links (e.g. shared with leads in messages) that redirect to a configured destination URL and record click analytics.
//	@Tags			Messaging - Trigger Links
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/trigger-links [get]
func (h *Handler) listTriggerLinks(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	list, err := h.svc.ListTriggerLinks(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"triggerLinks": list})
}

// createTriggerLink godoc
//
//	@Summary		Create a trigger link
//	@Description	Creates a new trigger link with a name and a destination URL, which can be sent to leads and later resolved via the public redirect endpoint.
//	@Tags			Messaging - Trigger Links
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"Trigger link fields: name, url"
//	@Success		201			{object}	TriggerLink
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/trigger-links [post]
func (h *Handler) createTriggerLink(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		Name string `json:"name"`
		URL  string `json:"url"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	tl, err := h.svc.CreateTriggerLink(r.Context(), studioID, req.Name, req.URL)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, tl)
}

// updateTriggerLink godoc
//
//	@Summary		Update a trigger link
//	@Description	Updates an existing trigger link's name and/or destination URL.
//	@Tags			Messaging - Trigger Links
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			id			path		string					true	"Trigger Link ID"
//	@Param			body		body		map[string]interface{}	true	"Trigger link fields: name, url"
//	@Success		200			{object}	TriggerLink
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Failure		404			{object}	httpx.ErrorResponse	"trigger link not found"
//	@Router			/api/v1/studios/{studioId}/messaging/trigger-links/{id} [put]
func (h *Handler) updateTriggerLink(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req struct {
		Name string `json:"name"`
		URL  string `json:"url"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	tl, err := h.svc.UpdateTriggerLink(r.Context(), studioID, id, req.Name, req.URL)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "trigger link not found")
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, tl)
}

// deleteTriggerLink godoc
//
//	@Summary		Delete a trigger link
//	@Description	Permanently deletes a trigger link.
//	@Tags			Messaging - Trigger Links
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Trigger Link ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		404	{object}	httpx.ErrorResponse	"trigger link not found"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/trigger-links/{id} [delete]
func (h *Handler) deleteTriggerLink(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	if err := h.svc.DeleteTriggerLink(r.Context(), studioID, id); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "trigger link not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.NoContent(w)
}

// redirectTriggerLink godoc
//
//	@Summary		Resolve and redirect a trigger link
//	@Description	Public short-link redirect endpoint (e.g. for trigger links shared with leads in messages). Records a click (optionally attributed to a lead via the leadId query param) and issues an HTTP redirect to the link's configured destination URL. No auth required.
//	@Tags			Messaging (Public)
//	@Param			id		path	string	true	"Trigger Link ID"
//	@Param			leadId	query	string	false	"Lead ID to attribute the click to"
//	@Success		302
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id or invalid destination URL"
//	@Failure		404	{object}	httpx.ErrorResponse	"link not found"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/links/{id} [get]
func (h *Handler) redirectTriggerLink(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	tl, err := h.svc.GetTriggerLinkByID(r.Context(), id)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "link not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	var leadIDPtr *uuid.UUID
	if qLeadID := r.URL.Query().Get("leadId"); qLeadID != "" {
		if lid, err := uuid.Parse(qLeadID); err == nil {
			leadIDPtr = &lid
		}
	}
	_ = h.svc.RecordTriggerLinkClick(r.Context(), id, leadIDPtr)
	parsed, err := url.Parse(tl.URL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_url", "trigger link has an invalid destination URL")
		return
	}
	http.Redirect(w, r, tl.URL, http.StatusFound)
}

// ============================================================
// outbound jobs / manual actions handlers
// ============================================================

// listPendingJobs godoc
//
//	@Summary		List pending outbound jobs
//	@Description	Returns manually scheduled or automated outbound message jobs that have not yet been sent for the studio (e.g. scheduled follow-ups from the compose area).
//	@Tags			Messaging - Automation Jobs
//	@Security		CookieAuth
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/jobs [get]
func (h *Handler) listPendingJobs(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	list, err := h.svc.ListPendingJobs(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"jobs": list})
}

// triggerJobNow godoc
//
//	@Summary		Trigger a pending job immediately
//	@Description	Forces a scheduled/pending outbound job to run immediately instead of waiting for its scheduled time.
//	@Tags			Messaging - Automation Jobs
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Job ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		404	{object}	httpx.ErrorResponse	"pending job not found"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/jobs/{id}/trigger [post]
func (h *Handler) triggerJobNow(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	if err := h.svc.TriggerJobNow(r.Context(), studioID, id); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "pending job not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.NoContent(w)
}

// retryAllBlockedJobs godoc
//
//	@Summary		Retry every blocked job for a studio
//	@Description	Re-queues every job currently blocked (status='dead', e.g. by the WhatsApp daily message limit) so it's attempted again. A job still over the studio's daily cap will simply go blocked again on its next attempt.
//	@Tags			Messaging - Automation Jobs
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Success		200	{object}	map[string]int	"retried count"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/jobs/retry-blocked [post]
func (h *Handler) retryAllBlockedJobs(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	n, err := h.svc.RetryAllBlockedJobs(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"retried": n})
}

// deleteJob godoc
//
//	@Summary		Delete a pending job
//	@Description	Cancels and deletes a pending/scheduled outbound job before it runs.
//	@Tags			Messaging - Automation Jobs
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			id			path	string	true	"Job ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		404	{object}	httpx.ErrorResponse	"pending job not found"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/jobs/{id} [delete]
func (h *Handler) deleteJob(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	if err := h.svc.DeleteJob(r.Context(), studioID, id); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "pending job not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.NoContent(w)
}

// createJob godoc
//
//	@Summary		Schedule an outbound job
//	@Description	Creates a manually scheduled outbound message job for a conversation, to be sent at the given time (defaults to now if omitted). Accepts RFC3339 or "2006-01-02T15:04" formatted timestamps.
//	@Tags			Messaging - Automation Jobs
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"Job fields: conversationId, body, scheduledFor, attachments"
//	@Success		201			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid conversation id, invalid time, or invalid input"
//	@Router			/api/v1/studios/{studioId}/messaging/jobs [post]
func (h *Handler) createJob(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	var req struct {
		ConversationID string       `json:"conversationId"`
		Body           string       `json:"body"`
		ScheduledFor   string       `json:"scheduledFor"`
		Attachments    []Attachment `json:"attachments"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	convID, err := uuid.Parse(req.ConversationID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_conversation_id", "invalid conversation id")
		return
	}
	var sched time.Time
	if req.ScheduledFor != "" {
		sched, err = time.Parse(time.RFC3339, req.ScheduledFor)
		if err != nil {
			sched, err = time.Parse("2006-01-02T15:04", req.ScheduledFor)
			if err != nil {
				httpx.WriteError(w, http.StatusBadRequest, "invalid_time", "invalid scheduled time format")
				return
			}
		}
	} else {
		sched = time.Now().UTC()
	}

	id, err := h.svc.CreateJob(r.Context(), studioID, convID, req.Body, sched, req.Attachments)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"id": id})
}

// updateJob godoc
//
//	@Summary		Update a pending job
//	@Description	Updates the body, scheduled time, and/or attachments of a pending outbound job. Accepts RFC3339 or "2006-01-02T15:04" formatted timestamps for scheduledFor.
//	@Tags			Messaging - Automation Jobs
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path	string					true	"Studio ID"
//	@Param			id			path	string					true	"Job ID"
//	@Param			body		body	map[string]interface{}	true	"Job fields: body, scheduledFor, attachments"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id, invalid time, or invalid input"
//	@Failure		404	{object}	httpx.ErrorResponse	"pending job not found"
//	@Router			/api/v1/studios/{studioId}/messaging/jobs/{id} [put]
func (h *Handler) updateJob(w http.ResponseWriter, r *http.Request) {
	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req struct {
		Body         string       `json:"body"`
		ScheduledFor string       `json:"scheduledFor"`
		Attachments  []Attachment `json:"attachments"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	var sched time.Time
	if req.ScheduledFor != "" {
		sched, err = time.Parse(time.RFC3339, req.ScheduledFor)
		if err != nil {
			sched, err = time.Parse("2006-01-02T15:04", req.ScheduledFor)
			if err != nil {
				httpx.WriteError(w, http.StatusBadRequest, "invalid_time", "invalid scheduled time format")
				return
			}
		}
	} else {
		sched = time.Now().UTC()
	}

	if err := h.svc.UpdateJob(r.Context(), studioID, id, req.Body, sched, req.Attachments); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "pending job not found")
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	httpx.NoContent(w)
}

// ============================================================
// AI assistant handlers
// ============================================================

// parseHashtagResponse splits the CAPTION:/HASHTAGS: format requested in the
// social-post prompt below. Falls back to treating the whole response as the
// caption (no hashtags) if a provider doesn't follow the format exactly,
// rather than failing the request outright.
func parseHashtagResponse(raw string) (caption string, hashtags []string) {
	const captionMarker = "CAPTION:"
	const hashtagsMarker = "HASHTAGS:"

	hIdx := strings.LastIndex(raw, hashtagsMarker)
	if hIdx == -1 {
		return strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(raw), captionMarker)), nil
	}

	captionPart := raw[:hIdx]
	hashtagsPart := raw[hIdx+len(hashtagsMarker):]

	captionPart = strings.TrimSpace(captionPart)
	captionPart = strings.TrimPrefix(captionPart, captionMarker)
	caption = strings.TrimSpace(captionPart)

	for _, tag := range strings.Fields(hashtagsPart) {
		tag = strings.TrimSpace(tag)
		if tag == "" {
			continue
		}
		if !strings.HasPrefix(tag, "#") {
			tag = "#" + tag
		}
		hashtags = append(hashtags, tag)
	}
	return caption, hashtags
}

// platformHashtagGuidance nudges the model toward each platform's actual
// hashtag convention instead of generating the same generic set regardless
// of where the post is going.
func platformHashtagGuidance(platform string) string {
	switch strings.ToLower(platform) {
	case "instagram":
		return "8-12 relevant hashtags, mixing broad and niche fitness tags (Instagram rewards a dense tag block)."
	case "x (twitter)", "x", "twitter":
		return "1-2 short, high-signal hashtags only (X posts get buried by tag spam)."
	case "facebook":
		return "2-4 hashtags (Facebook engagement doesn't scale with tag count the way Instagram's does)."
	default:
		return "3-5 relevant hashtags."
	}
}

// aiGenerateTemplate godoc
//
//	@Summary		Generate message/social copy with AI
//	@Description	Generates a customer message template ("type" omitted/other), social media post copy + hashtags ("type":"social"), or a broadcast subject+body ("type":"broadcast") from a free-text prompt, using whichever AI provider (Groq/Gemini/Claude) this studio has configured — the same provider waterfall the chat AI uses, not one hardcoded provider.
//	@Tags			Messaging - AI
//	@Security		CookieAuth
//	@Accept			json
//	@Produce		json
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		map[string]interface{}	true	"Generation request: prompt, type (\"social\", \"broadcast\", or omitted), platform (for \"social\")"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"no AI provider configured"
//	@Failure		500			{object}	httpx.ErrorResponse	"failed to load studio config"
//	@Failure		502			{object}	httpx.ErrorResponse	"AI generation failed"
//	@Router			/api/v1/studios/{studioId}/messaging/ai/generate [post]
func (h *Handler) aiGenerateTemplate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Prompt   string `json:"prompt"`
		Type     string `json:"type"`
		Platform string `json:"platform"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}

	studioID, ok := studioIDFromPath(w, r)
	if !ok {
		return
	}

	studio, err := h.studiosRepo.GetByID(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to load studio config")
		return
	}

	var systemInstruction string
	isSocial := req.Type == "social"
	isBroadcast := req.Type == "broadcast"
	if isBroadcast {
		systemInstruction = `You are writing a broadcast message a fitness studio will send to a list of its leads/customers at once (over WhatsApp or email — the same copy serves either).
Important:
1. Start with a greeting that uses the placeholder {{contact.first_name}} exactly as written (e.g. "Hi {{contact.first_name}},") — do not invent a name.
2. End with a brief, warm sign-off that thanks the recipient and names the studio using the placeholder {{studio.name}} exactly as written (e.g. "Thank you,\n{{studio.name}}").
3. If the instruction calls for a phone number or asks people to call in, use the placeholder {{studio.phone}} exactly as written instead of inventing a number.
4. Keep the body brief and conversational — a few short sentences, not an essay.
5. Also write a short, compelling subject line (used only if sent by email; ignored for WhatsApp).
6. Do not invent any other placeholder — only {{contact.first_name}}, {{studio.name}}, and {{studio.phone}} are real.

Write the message based on this instruction: ` + req.Prompt + `

Respond in EXACTLY this format, nothing else, no markdown:
SUBJECT: <short email subject line>
BODY: <the full message, greeting through sign-off>`
	} else if isSocial {
		platform := req.Platform
		if platform == "" {
			platform = "social media"
		}
		systemInstruction = fmt.Sprintf(`You are a social media manager for a fitness studio, writing a post for %s.
Important:
1. Do not use generic greetings or sign-offs.
2. Keep it energetic, modern, and perfectly formatted for a %s post.
3. Use emojis where appropriate.
4. Do not use template brackets or variables.

Generate the social media copy based on this instruction: %s

Then generate hashtags: %s

Respond in EXACTLY this format, nothing else, no markdown:
CAPTION: <the post caption>
HASHTAGS: <space-separated hashtags, each starting with #>`, platform, platform, req.Prompt, platformHashtagGuidance(platform))
	} else {
		systemInstruction = `Generate a professional, friendly customer message template for a fitness studio.
Important:
1. The message must NOT contain any salutation or greeting (e.g. do not start with "Hi" or "Dear" or "Hello").
2. The message must NOT contain any sign-off or signature (e.g. do not end with "Best" or "Regards" or "Studio Team").
3. Make it brief, conversational, and direct.
4. If the instruction references a plan, campaign, or link, write the copy naturally.

Generate the message content based on this instruction: ` + req.Prompt
	}

	generatedText, source := llmWaterfall(r.Context(), h.llmGateway, studioID, studio, systemInstruction, llmgateway.FeatureTemplateGen)
	if generatedText == "" {
		httpx.WriteError(w, http.StatusBadRequest, "no_provider", "No AI provider is configured for this studio — set up Groq, Gemini, or Claude in Settings → AI Assistant.")
		return
	}
	slog.Info("social planner ai generate", "studio_id", studioID, "source", source, "type", req.Type)

	var body, subject string
	var hashtags []string
	switch {
	case isSocial:
		caption, tags := parseHashtagResponse(generatedText)
		body = caption
		hashtags = tags
	case isBroadcast:
		subject, body = parseSubjectBodyResponse(generatedText)
	default:
		body = fmt.Sprintf("Hi {{contact.first_name}},\n\n%s\n\nBest,\n{{studio.name}} Team", strings.TrimSpace(generatedText))
	}

	httpx.JSON(w, http.StatusOK, map[string]any{"body": body, "text": body, "subject": subject, "hashtags": hashtags})
}

// parseSubjectBodyResponse splits a "SUBJECT: ...\nBODY: ..." response (the
// format aiGenerateTemplate's broadcast prompt asks for) into its two
// parts. If the model didn't follow the format (no BODY marker), the whole
// reply is treated as the body and subject is left blank rather than
// dropping content the studio asked for.
func parseSubjectBodyResponse(raw string) (subject, body string) {
	const subjectMarker = "SUBJECT:"
	const bodyMarker = "BODY:"

	bIdx := strings.Index(raw, bodyMarker)
	if bIdx == -1 {
		return "", strings.TrimSpace(raw)
	}

	subjectPart := strings.TrimSpace(raw[:bIdx])
	subjectPart = strings.TrimPrefix(subjectPart, subjectMarker)
	subject = strings.TrimSpace(subjectPart)

	body = strings.TrimSpace(raw[bIdx+len(bodyMarker):])
	return subject, body
}

// uploadMedia accepts a multipart/form-data upload (field "file"), saves it
// to apps/api/uploads/<uuid>.<ext>, and returns {"url":"/uploads/<file>"}.
// The caller then includes that URL as an attachment when sending the message.
//
// uploadMedia godoc
//
//	@Summary		Upload media for a message
//	@Description	Uploads a file (image, video, or document, up to 20MB) for use as a message attachment. Allowed extensions: jpg, jpeg, png, gif, webp, mp4, mov, pdf, doc, docx, txt, csv, json, md. Returns a URL to include as an attachment when sending a message.
//	@Tags			Messaging - Media
//	@Security		CookieAuth
//	@Accept			multipart/form-data
//	@Produce		json
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			file		formData	file	true	"File to upload"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"file too large, bad multipart form, missing file, or unsupported file type"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/messaging/upload [post]
func (h *Handler) uploadMedia(w http.ResponseWriter, r *http.Request) {
	const maxSize = 200 << 20 // 200 MB
	r.Body = http.MaxBytesReader(w, r.Body, maxSize)
	if err := r.ParseMultipartForm(maxSize); err != nil { // #nosec G120 -- r.Body is wrapped with http.MaxBytesReader just above, which already caps total body size; this rule can't see that
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "file too large or bad multipart form")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "missing file field")
		return
	}
	defer file.Close()

	// Derive extension from Content-Type header or filename.
	ext := filepath.Ext(header.Filename)
	if ext == "" {
		ct := header.Header.Get("Content-Type")
		exts, _ := mime.ExtensionsByType(ct)
		if len(exts) > 0 {
			ext = exts[0]
		}
	}

	// Only allow safe media types.
	allowed := map[string]bool{
		".jpg": true, ".jpeg": true, ".png": true, ".gif": true,
		".webp": true, ".mp4": true, ".mov": true, ".pdf": true,
		".doc": true, ".docx": true, ".txt": true, ".csv": true,
		".json": true, ".md": true,
	}
	if !allowed[strings.ToLower(ext)] {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "unsupported file type")
		return
	}

	// Read fully into memory before writing anything to disk, so a
	// malware scan (task 8.4) can run against the complete content —
	// matches this handler's existing 200MB cap, so this isn't a new
	// memory-usage concern.
	data, err := io.ReadAll(file)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not read uploaded file")
		return
	}
	if h.malwareScanner != nil {
		clean, err := h.malwareScanner.Scan(r.Context(), data)
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
			return
		}
		if !clean {
			httpx.WriteError(w, http.StatusBadRequest, "malware_detected", "this file was rejected by malware scanning")
			return
		}
	}

	// Ensure uploads directory exists (relative to server CWD = apps/api).
	uploadDir := "uploads"
	if err := os.MkdirAll(uploadDir, 0o750); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not create uploads directory")
		return
	}

	filename := uuid.New().String() + ext
	dst, err := os.Create(filepath.Join(uploadDir, filename)) // #nosec G304 G703 -- ext is already checked against the fixed `allowed` extension allowlist above, so it can't be a traversal payload
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not save file")
		return
	}
	defer dst.Close()

	if _, err := dst.Write(data); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not write file")
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]string{
		"url":      "/uploads/" + filename,
		"filename": header.Filename,
	})
}
