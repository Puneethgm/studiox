package studios

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/projectx/api/internal/evals"
	"github.com/projectx/api/internal/identity"
	"github.com/projectx/api/internal/integrations/bifrost"
	"github.com/projectx/api/internal/integrations/llm"
	"github.com/projectx/api/internal/integrations/localocr"
	"github.com/projectx/api/internal/platform/billing"
	"github.com/projectx/api/internal/platform/httpx"
	"github.com/projectx/api/internal/platform/mail"
	"github.com/projectx/api/internal/platform/s3"
	"github.com/projectx/api/internal/platform/secaudit"

	"github.com/stripe/stripe-go/v78"
	"github.com/stripe/stripe-go/v78/client"
	stripeoauth "github.com/stripe/stripe-go/v78/oauth"
)

type Handler struct {
	svc             *Service
	credentialsPath string
	s3Uploader      *s3.Uploader
	llmRepo         *llm.Repo
	bifrostClient   *bifrost.Client
	// secAudit is platform-security-hardening task 3.3's event log for
	// this package's sensitive actions (secret/integration changes,
	// payment-link changes, exports). nil is safe — see secaudit.Logger's
	// own nil-safety doc comment.
	secAudit *secaudit.Logger
	// mailer/platformAlertEmail back task 3.7's risk alerts for this
	// package's secret-change/export actions — mirrors identity.Handler's
	// fields of the same purpose/name.
	mailer             *mail.Sender
	platformAlertEmail string
	// ocrClient is the local self-hosted OCR backend (see
	// internal/integrations/localocr) — Knowledge Base image OCR used to
	// call Mistral's cloud API; this keeps it on our own server instead.
	ocrClient *localocr.Client
	// llmGateway runs a cleanup pass over ocrClient's raw output (see
	// llmOCRCleanupFeature) — a dense layout (schedule grid, table) often
	// comes back from OCR with misread words and lost structure. Declared
	// as a local interface rather than *llmgateway.Client directly —
	// llmgateway already imports this package (for *studios.Repo), so a
	// direct import back here would be a cycle; main.go supplies an
	// adapter that satisfies this with the real client.
	llmGateway llmCompleter
}

// llmCompleter is the subset of llmgateway.Client.Complete this package
// needs. feature is a plain string (not llmgateway.Feature) specifically to
// avoid importing llmgateway — see llmGateway's doc comment above.
type llmCompleter interface {
	Complete(ctx context.Context, feature string, studioID uuid.UUID, prompt string) (text, sourceRef string, err error)
}

// WithRiskAlerting wires task 3.7's alert sender + recipient into h.
func (h *Handler) WithRiskAlerting(mailer *mail.Sender, platformAlertEmail string) *Handler {
	h.mailer = mailer
	h.platformAlertEmail = platformAlertEmail
	return h
}

func (h *Handler) sendRiskAlert(title, detail string) {
	if h.platformAlertEmail == "" || h.mailer == nil || !h.mailer.Enabled() {
		return
	}
	if err := h.mailer.SendSecurityAlert(h.platformAlertEmail, title, detail); err != nil {
		slog.Error("send risk alert failed", "err", err, "title", title)
	}
}

func NewHandler(svc *Service, credentialsPath string, s3Uploader *s3.Uploader, llmRepo *llm.Repo, bifrostClient *bifrost.Client) *Handler {
	return &Handler{svc: svc, credentialsPath: credentialsPath, s3Uploader: s3Uploader, llmRepo: llmRepo, bifrostClient: bifrostClient}
}

// WithSecAudit wires the security-audit-log writer into h (task 3.3).
func (h *Handler) WithSecAudit(l *secaudit.Logger) *Handler {
	h.secAudit = l
	return h
}

// WithOCRClient wires the local OCR backend into h — see ocrClient.
func (h *Handler) WithOCRClient(c *localocr.Client) *Handler {
	h.ocrClient = c
	return h
}

// WithLLMGateway wires the OCR-cleanup LLM pass into h — see llmGateway.
func (h *Handler) WithLLMGateway(g llmCompleter) *Handler {
	h.llmGateway = g
	return h
}

// logSecurityEvent mirrors identity.Handler's helper of the same name —
// duplicated rather than shared to avoid a new cross-package dependency
// just for this, matching how this codebase already keeps
// studios/identity loosely coupled elsewhere.
func (h *Handler) logSecurityEvent(ctx context.Context, r *http.Request, actorUserID *uuid.UUID, actorRole string, studioID *uuid.UUID, action, outcome string, metadata map[string]any) {
	if h.secAudit == nil {
		return
	}
	var ip, ua string
	if r != nil {
		ip, ua = r.RemoteAddr, r.UserAgent()
	}
	_ = h.secAudit.Log(ctx, secaudit.Entry{
		ActorUserID: actorUserID, ActorRole: actorRole, StudioID: studioID,
		Action: action, Metadata: metadata, IP: ip, UserAgent: ua, Outcome: outcome,
	})
}

// studioResponse is the safe API shape for Studio — never returns raw secret values.
type studioResponse struct {
	ID                            uuid.UUID           `json:"id"`
	Slug                          string              `json:"slug"`
	Name                          string              `json:"name"`
	BrandColor                    string              `json:"brandColor"`
	LogoURL                       string              `json:"logoUrl"`
	ContactEmail                  string              `json:"contactEmail"`
	ContactPhone                  string              `json:"contactPhone"`
	Active                        bool                `json:"active"`
	ManagedBy1Hero                bool                `json:"managedBy1Hero"`
	CreatedAt                     time.Time           `json:"createdAt"`
	UpdatedAt                     time.Time           `json:"updatedAt"`
	AvailabilitySlots             []AvailabilitySlot  `json:"availabilitySlots"`
	AvailabilityTimezone          string              `json:"availabilityTimezone"`
	MetaAppID                     string              `json:"metaAppId"`
	GoogleClientID                string              `json:"googleClientId"`
	StripeAccountID               string              `json:"stripeAccountId"`
	StripePublishableKey          string              `json:"stripePublishableKey"`
	SubscriptionTier              string              `json:"subscriptionTier"`
	SocialPlannerEnabled          bool                `json:"socialPlannerEnabled"`
	KnowledgeBase                 string              `json:"knowledgeBase"`
	KnowledgeBaseFiles            []KnowledgeBaseFile `json:"knowledgeBaseFiles"`
	GreetingMessage               string              `json:"greetingMessage"`
	TrialAmountSGD                int                 `json:"trialAmountSgd"`
	Currency                      string              `json:"currency"`
	BookingHeroImageURL           string              `json:"bookingHeroImageUrl"`
	BookingHeroVideoURL           string              `json:"bookingHeroVideoUrl"`
	TrialConfirmationMessage      string              `json:"trialConfirmationMessage"`
	MembershipConfirmationMessage string              `json:"membershipConfirmationMessage"`
	TrialGlofoxMembershipID       string              `json:"trialGlofoxMembershipId"`
	TrialGlofoxPlanCode           string              `json:"trialGlofoxPlanCode"`
	MembershipGlofoxMembershipID  string              `json:"membershipGlofoxMembershipId"`
	MembershipGlofoxPlanCode      string              `json:"membershipGlofoxPlanCode"`
	CommunicationStyleProfile     string              `json:"communicationStyleProfile"`
	StyleProfileUpdatedAt         *time.Time          `json:"styleProfileUpdatedAt,omitempty"`
	StyleRefreshIntervalMinutes   int                 `json:"styleRefreshIntervalMinutes"`
	ProgramStartDate              *time.Time          `json:"programStartDate,omitempty"`
	CampaignCount                 int                 `json:"campaignCount,omitempty"`
	LeadCount                     int                 `json:"leadCount,omitempty"`
	// AIAccessEnabled is read-only here — only a superadmin can change it,
	// via PATCH /admin/studios/{id}/ai-access, never through this
	// response's own update path.
	AIAccessEnabled bool `json:"aiAccessEnabled"`
	// Presence indicators — actual secret values are never returned.
	// Groq/Gemini/Claude keys are centralized now (/admin/ai-providers),
	// not per-studio, so there's no per-studio flag for them any more.
	HasMetaAppSecret        bool `json:"hasMetaAppSecret"`
	HasGoogleClientSecret   bool `json:"hasGoogleClientSecret"`
	HasGoogleDeveloperToken bool `json:"hasGoogleDeveloperToken"`
	HasStripeSecretKey      bool `json:"hasStripeSecretKey"`
	HasStripeWebhookSecret  bool `json:"hasStripeWebhookSecret"`
}

func toStudioResponse(s *Studio) studioResponse {
	return studioResponse{
		ID:                            s.ID,
		Slug:                          s.Slug,
		Name:                          s.Name,
		BrandColor:                    s.BrandColor,
		LogoURL:                       s.LogoURL,
		ContactEmail:                  s.ContactEmail,
		ContactPhone:                  s.ContactPhone,
		Active:                        s.Active,
		ManagedBy1Hero:                s.ManagedBy1Hero,
		CreatedAt:                     s.CreatedAt,
		UpdatedAt:                     s.UpdatedAt,
		AvailabilitySlots:             s.AvailabilitySlots,
		AvailabilityTimezone:          s.AvailabilityTimezone,
		MetaAppID:                     s.MetaAppID,
		GoogleClientID:                s.GoogleClientID,
		StripeAccountID:               s.StripeAccountID,
		StripePublishableKey:          s.StripePublishableKey,
		SubscriptionTier:              s.SubscriptionTier,
		SocialPlannerEnabled:          s.SocialPlannerEnabled,
		KnowledgeBase:                 s.KnowledgeBase,
		KnowledgeBaseFiles:            s.KnowledgeBaseFiles,
		GreetingMessage:               s.GreetingMessage,
		TrialAmountSGD:                s.TrialAmountSGD,
		Currency:                      s.Currency,
		BookingHeroImageURL:           s.BookingHeroImageURL,
		BookingHeroVideoURL:           s.BookingHeroVideoURL,
		TrialConfirmationMessage:      s.TrialConfirmationMessage,
		MembershipConfirmationMessage: s.MembershipConfirmationMessage,
		TrialGlofoxMembershipID:       s.TrialGlofoxMembershipID,
		TrialGlofoxPlanCode:           s.TrialGlofoxPlanCode,
		MembershipGlofoxMembershipID:  s.MembershipGlofoxMembershipID,
		MembershipGlofoxPlanCode:      s.MembershipGlofoxPlanCode,
		CommunicationStyleProfile:     s.CommunicationStyleProfile,
		StyleProfileUpdatedAt:         s.StyleProfileUpdatedAt,
		StyleRefreshIntervalMinutes:   s.StyleRefreshIntervalMinutes,
		ProgramStartDate:              s.ProgramStartDate,
		CampaignCount:                 s.CampaignCount,
		LeadCount:                     s.LeadCount,
		AIAccessEnabled:               s.AIAccessEnabled,
		HasMetaAppSecret:              s.MetaAppSecret != "",
		HasGoogleClientSecret:         s.GoogleClientSecret != "",
		HasGoogleDeveloperToken:       s.GoogleDeveloperToken != "",
		HasStripeSecretKey:            s.StripeSecretKey != "",
		HasStripeWebhookSecret:        s.StripeWebhookSecret != "",
	}
}

// AdminRoutes are super-admin only — only the platform owner manages studios.
func (h *Handler) AdminRoutes(r chi.Router) {
	r.Use(identity.RequireRole(identity.RoleSuperAdmin))
	r.Get("/studios", h.list)
	r.Post("/studios", h.create)
	r.Get("/studios/{id}", h.get)
	r.Patch("/studios/{id}", h.update)
	r.Patch("/studios/{id}/ai-access", h.PatchAIAccessEnabled)

	r.Get("/google-credentials", h.getGoogleCredentials)
	r.Post("/google-credentials", h.uploadGoogleCredentials)

	r.Post("/encrypt-legacy-ai-keys", h.encryptLegacyAIKeys)

	// Centralized Groq/Gemini/Claude key + model management — superadmin
	// only (see ai_models_http.go). Mistral (OCR) stays per-studio, under
	// /me/studios/{id}/mistral-key.
	r.Route("/ai-providers", func(r chi.Router) {
		r.Get("/", h.GetPlatformAIModels)
		r.Put("/{provider}/key", h.PutPlatformAIProviderKey)
		r.Post("/{provider}/key/rotate", h.PostPlatformAIProviderKeyRotate)
		r.Patch("/{provider}/key/status", h.PatchPlatformAIProviderKeyStatus)
		r.Post("/{provider}/test-key", h.PostPlatformAITestKey)
		r.Post("/{provider}/models", h.PostPlatformAIModel)
		r.Patch("/{provider}/order", h.PatchPlatformAIModelOrder)
		r.Patch("/models/{modelId}", h.PatchPlatformAIModel)
		r.Delete("/models/{modelId}", h.DeletePlatformAIModel)
		r.Get("/alert-thresholds", h.GetAIAlertThresholds)
		r.Put("/alert-thresholds", h.PutAIAlertThresholds)
		r.Get("/alerts", h.GetAIAlerts)
	})

	r.Get("/eval-report", h.getEvalReport)
}

// evalReportPath is where `go run ./cmd/eval-replies` writes its report
// by default (its own `-out` flag's default, "eval-report.json",
// relative to apps/api — the same working directory `make api`/air runs
// this server from) — overridable via EVAL_REPORT_PATH if a run used a
// different `-out` path. This page is deliberately read-only: it shows
// whatever the CLI already wrote rather than spawning the CLI itself
// from an HTTP handler (see design note in
// openspec/changes/ai-reply-flow-llm-design's admin-UI follow-up —
// running an eval takes real LLM calls and real time, not something to
// fire-and-forget from a request handler).
func evalReportPath() string {
	if p := os.Getenv("EVAL_REPORT_PATH"); p != "" {
		return p
	}
	return "eval-report.json"
}

// sanitizeUploadExt defends the logo/social-media upload filenames (built
// as studioID + ext under "./uploads/") against a crafted file extension
// escaping that directory. filepath.Ext already can't return a value
// containing "/" (it only looks within the final slash-separated path
// element), so this is defense in depth rather than a known-exploitable
// gap — it makes that guarantee explicit and enforced here.
func sanitizeUploadExt(ext string) string {
	if ext == "" || len(ext) > 16 || strings.ContainsAny(ext, "/\\") || strings.Contains(ext, "..") {
		return ".bin"
	}
	return ext
}

// getEvalReport godoc
//
//	@Summary		Last eval-replies run (super_admin)
//	@Description	Reads back whatever report `go run ./cmd/eval-replies` most recently wrote on this host — this endpoint never runs an eval itself, only reads the last result.
//	@Tags			AI
//	@Produce		json
//	@Security		CookieAuth
//	@Success		200	{object}	evals.Report
//	@Failure		404	{object}	httpx.ErrorResponse	"no eval report found on this host yet"
//	@Router			/api/v1/admin/eval-report [get]
func (h *Handler) getEvalReport(w http.ResponseWriter, r *http.Request) {
	report, err := evals.ReadJSON(evalReportPath())
	if err != nil {
		if os.IsNotExist(err) {
			httpx.WriteError(w, http.StatusNotFound, "not_found",
				"no eval report found yet — run `go run ./cmd/eval-replies` on the API host first")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to read eval report")
		return
	}
	httpx.JSON(w, http.StatusOK, report)
}

// encryptLegacyAIKeys is a one-time, idempotent maintenance action: any
// per-studio Mistral API key (the one remaining per-studio AI provider —
// Gemini/Groq/Claude are centralized now, see GetPlatformAIProviderKey)
// saved before encryption was added to UpdateAIProviderKey/Update/Create is
// still sitting as plaintext in the DB and won't self-heal until that
// studio happens to re-save a key. This re-encrypts every such row in
// place. Safe to call more than once — already-encrypted values are left
// untouched.
func (h *Handler) encryptLegacyAIKeys(w http.ResponseWriter, r *http.Request) {
	fixed, err := h.svc.repo.EncryptLegacyAIProviderKeys(r.Context())
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "keysEncrypted": fixed})
}

func (h *Handler) SelfRoutes(r chi.Router) {
	r.Get("/studios/{id}", h.getScoped)
	r.Patch("/studios/{id}", h.updateScoped)
	r.Post("/studios/{id}/logo", h.uploadLogo)

	// Offers routes (ai-reply-flow-llm-design task 2.3)
	r.Get("/studios/{id}/offers", h.listOffers)
	r.Post("/studios/{id}/offers", h.createOffer)
	r.Put("/studios/{id}/offers/{offerId}", h.updateOffer)
	r.Delete("/studios/{id}/offers/{offerId}", h.deleteOffer)

	// Plans routes
	r.Get("/studios/{id}/plans", h.listPlans)
	r.Post("/studios/{id}/plans", h.createPlan)
	r.Put("/studios/{id}/plans/{planId}", h.updatePlan)
	r.Delete("/studios/{id}/plans/{planId}", h.deletePlan)
	r.Get("/studios/{id}/payments", h.getPayments)
	r.Post("/studios/{id}/payments/stripe", h.linkStripe)
	r.Get("/studios/{id}/member-subscriptions", h.listMemberSubscriptions)
	r.Get("/studios/{id}/leads/{leadId}/member-subscriptions", h.listLeadMemberSubscriptions)
	// Platform Plans route
	r.Put("/studios/global/plans", h.UpdatePlatformPlans)

	r.Get("/studios/{id}/billing/history", h.getBillingHistory)
	r.Post("/studios/{id}/billing/upgrade", h.UpgradeStudioPlan)
	r.Post("/studios/{id}/billing/portal", h.CreatePortalSession)
	r.Post("/studios/{id}/billing/sync", h.SyncBillingStatus)
	r.Post("/studios/{id}/trial-checkout", h.createTrialCheckout)
	r.Get("/studios/{id}/trial-page-layout", h.getTrialPageLayout)
	r.Put("/studios/{id}/trial-page-layout", h.putTrialPageLayout)

	r.Get("/studios/{id}/birthday-template", h.getBirthdayTemplate)
	r.Put("/studios/{id}/birthday-template", h.putBirthdayTemplate)

	// Account deletion — request step only. The confirm and recover steps
	// are reached via emailed links where the owner may not have an active
	// browser session, so they're PUBLIC routes registered in PublicRoutes
	// below (mirroring how identity's /auth/reset-password is public too).
	r.Post("/studios/{id}/delete-account/request", h.requestAccountDeletion)
}

// PublicRoutes expose the studio's brand info for the public form to render.
func (h *Handler) PublicRoutes(r chi.Router) {
	r.Get("/public/studios/{slug}", h.publicGet)
	r.Get("/public/studios/{slug}/plans", h.publicGetPlans)
	r.Post("/public/studios/{slug}/checkout", h.publicCreateCheckout)
	r.Post("/public/studios/{slug}/payment-intent", h.publicCreatePaymentIntent)
	r.Get("/public/studios/{slug}/payment-receipt/{piId}", h.publicGetPaymentReceipt)
	r.Get("/public/platform/plans", h.GetPlatformPlans)
	r.Get("/public/studios/{slug}/trial-page-layout", h.publicGetTrialPageLayout)
	r.Post("/public/leads/{leadId}/trial-payment-intent", h.publicCreateTrialPaymentIntent)
	r.Post("/public/leads/{leadId}/plan-payment-intent", h.publicCreatePlanPaymentIntent)

	// Account deletion confirm + recovery — reached via emailed links, no
	// session cookie available. Rate-limited the same way identity's
	// password-reset endpoints are (httpx.AuthRateLimiter).
	r.With(httpx.AuthRateLimiter).Post("/account/delete/confirm", h.confirmAccountDeletion)
	r.With(httpx.AuthRateLimiter).Post("/recover", h.recoverArchive)
}

// isGlobalScope reports whether the request targets the "global" pseudo-studio,
// either through a route param or a literal /studios/global/... path segment.
// The path check matters: middleware on a parent router runs before the child
// route's {id} param is resolved, and some global routes are literal paths
// (e.g. PUT /me/studios/global/plans).
func isGlobalScope(r *http.Request) bool {
	if chi.URLParam(r, "studioId") == "global" || chi.URLParam(r, "id") == "global" {
		return true
	}
	segs := strings.Split(r.URL.Path, "/")
	for i := 0; i+1 < len(segs); i++ {
		if segs[i] == "studios" && segs[i+1] == "global" {
			return true
		}
	}
	return false
}

func (h *Handler) RequireActiveStudio(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c := identity.MustClaims(r.Context())
		if c.IsSuper() {
			next.ServeHTTP(w, r)
			return
		}
		if c.StudioID == nil {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "no studio bound to this user")
			return
		}

		// "global" is the platform-wide pseudo-studio (platform Stripe keys, platform
		// plans, global billing history, cross-studio social posts). It is only ever
		// meant for the super-admin pages, so a studio-bound user must never reach it.
		if isGlobalScope(r) {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "platform-level settings are restricted to platform admins")
			return
		}

		// Prevent IDOR: Ensure the user is only accessing their own studio
		requestedStudioID := chi.URLParam(r, "studioId")
		if requestedStudioID != "" && requestedStudioID != "global" && requestedStudioID != c.StudioID.String() {
			// Also check "id" just in case the param is named "id" in some routes
			if chi.URLParam(r, "id") == "" || chi.URLParam(r, "id") != c.StudioID.String() {
				httpx.WriteError(w, http.StatusForbidden, "forbidden", "you do not have permission to access this studio")
				return
			}
		}

		s, err := h.svc.GetByID(r.Context(), *c.StudioID)
		if err != nil {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "studio not accessible")
			return
		}
		if !s.Active {
			httpx.WriteError(w, http.StatusForbidden, "studio_inactive",
				"this studio has been deactivated by the platform admin")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ----- super-admin handlers -----

type createReq struct {
	Slug                 string `json:"slug"`
	Name                 string `json:"name"`
	BrandColor           string `json:"brandColor"`
	LogoURL              string `json:"logoUrl"`
	ContactEmail         string `json:"contactEmail"`
	ContactPhone         string `json:"contactPhone"`
	AdminEmail           string `json:"adminEmail"`
	SocialPlannerEnabled bool   `json:"socialPlannerEnabled"`
}

// create godoc
//
//	@Summary		Create a new studio
//	@Description	Creates a new studio along with its initial studio-admin account. Super-admin only.
//	@Tags			Studios
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			body	body		createReq	true	"New studio and admin account details"
//	@Success		201		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"validation failed"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/studios [post]
func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var req createReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.BrandColor == "" {
		req.BrandColor = "#7c3aed"
	}
	c := identity.MustClaims(r.Context())
	res, errs, err := h.svc.CreateStudioWithAdmin(r.Context(), CreateStudioInput{
		Slug:                 req.Slug,
		Name:                 req.Name,
		BrandColor:           req.BrandColor,
		LogoURL:              req.LogoURL,
		ContactEmail:         req.ContactEmail,
		ContactPhone:         req.ContactPhone,
		AdminEmail:           req.AdminEmail,
		SocialPlannerEnabled: req.SocialPlannerEnabled,
	}, &c.UserID)
	if errs != nil {
		httpx.WriteValidationError(w, errs)
		return
	}
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{
		"studio":  toStudioResponse(res.Studio),
		"adminId": res.AdminID,
	})
}

// list godoc
//
//	@Summary		List all studios
//	@Description	Returns every studio on the platform. Super-admin only.
//	@Tags			Studios
//	@Produce		json
//	@Security		CookieAuth
//	@Success		200	{object}	map[string]interface{}
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/studios [get]
func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	list, err := h.svc.List(r.Context())
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	resp := make([]studioResponse, len(list))
	for i := range list {
		resp[i] = toStudioResponse(&list[i])
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"studios": resp})
}

// get godoc
//
//	@Summary		Get a studio by ID
//	@Description	Returns full studio details by ID. Super-admin only.
//	@Tags			Studios
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id	path		string	true	"Studio ID"
//	@Success		200	{object}	studioResponse
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		404	{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/studios/{id} [get]
func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	s, err := h.svc.GetByID(r.Context(), id)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, toStudioResponse(s))
}

type patchAIAccessEnabledReq struct {
	Enabled bool `json:"enabled"`
}

// PatchAIAccessEnabled godoc
//
//	@Summary		Enable or disable AI replies for a studio (superadmin only)
//	@Description	Master switch, separate from a conversation's own ai_enabled — a studio with this off never gets AI-generated replies, test-chat responses, or follow-ups, regardless of what keys/models are centrally configured. Defaults true for every studio.
//	@Tags			Studios (Admin)
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path	string						true	"Studio ID"
//	@Param			body	body	patchAIAccessEnabledReq	true	"Enabled state"
//	@Success		200		{object}	map[string]any
//	@Failure		400		{object}	httpx.ErrorResponse
//	@Failure		404		{object}	httpx.ErrorResponse
//	@Router			/admin/studios/{id}/ai-access [patch]
func (h *Handler) PatchAIAccessEnabled(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req patchAIAccessEnabledReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	c := identity.MustClaims(r.Context())
	if err := h.svc.repo.SetAIAccessEnabled(r.Context(), id, req.Enabled, &c.UserID); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

type updateReq struct {
	Name                          *string              `json:"name"`
	BrandColor                    *string              `json:"brandColor"`
	LogoURL                       *string              `json:"logoUrl"`
	ContactEmail                  *string              `json:"contactEmail"`
	ContactPhone                  *string              `json:"contactPhone"`
	Active                        *bool                `json:"active"`
	ManagedBy1Hero                *bool                `json:"managedBy1Hero"`
	AvailabilitySlots             *[]AvailabilitySlot  `json:"availabilitySlots"`
	AvailabilityTimezone          *string              `json:"availabilityTimezone"`
	MetaAppID                     *string              `json:"metaAppId"`
	MetaAppSecret                 *string              `json:"metaAppSecret"`
	GoogleClientID                *string              `json:"googleClientId"`
	GoogleClientSecret            *string              `json:"googleClientSecret"`
	GoogleDeveloperToken          *string              `json:"googleDeveloperToken"`
	SocialPlannerEnabled          *bool                `json:"socialPlannerEnabled"`
	KnowledgeBase                 *string              `json:"knowledgeBase"`
	KnowledgeBaseFiles            *[]KnowledgeBaseFile `json:"knowledgeBaseFiles"`
	GreetingMessage               *string              `json:"greetingMessage"`
	TrialAmountSGD                *int                 `json:"trialAmountSgd"`
	TrialAmountINR                *int                 `json:"trialAmountInr"`
	TrialAmountUSD                *int                 `json:"trialAmountUsd"`
	Currency                      *string              `json:"currency"`
	BookingHeroImageURL           *string              `json:"bookingHeroImageUrl"`
	BookingHeroVideoURL           *string              `json:"bookingHeroVideoUrl"`
	TrialConfirmationMessage      *string              `json:"trialConfirmationMessage"`
	MembershipConfirmationMessage *string              `json:"membershipConfirmationMessage"`
	TrialGlofoxMembershipID       *string              `json:"trialGlofoxMembershipId"`
	TrialGlofoxPlanCode           *string              `json:"trialGlofoxPlanCode"`
	MembershipGlofoxMembershipID  *string              `json:"membershipGlofoxMembershipId"`
	MembershipGlofoxPlanCode      *string              `json:"membershipGlofoxPlanCode"`
}

// update godoc
//
//	@Summary		Update a studio
//	@Description	Partially updates a studio's settings, including integration secrets (Gemini, Groq, Meta, Google, Stripe). Secret fields are only overwritten when a non-empty value is supplied. Super-admin only.
//	@Tags			Studios
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string		true	"Studio ID"
//	@Param			body	body		updateReq	true	"Fields to update"
//	@Success		200		{object}	studioResponse
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid id or validation failed"
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/studios/{id} [patch]
func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req updateReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	existing, err := h.svc.GetByID(r.Context(), id)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	input := UpdateStudioInput{
		Name:                          existing.Name,
		BrandColor:                    existing.BrandColor,
		LogoURL:                       existing.LogoURL,
		ContactEmail:                  existing.ContactEmail,
		ContactPhone:                  existing.ContactPhone,
		Active:                        existing.Active,
		ManagedBy1Hero:                existing.ManagedBy1Hero,
		AvailabilitySlots:             existing.AvailabilitySlots,
		AvailabilityTimezone:          existing.AvailabilityTimezone,
		MetaAppID:                     existing.MetaAppID,
		MetaAppSecret:                 existing.MetaAppSecret,
		GoogleClientID:                existing.GoogleClientID,
		GoogleClientSecret:            existing.GoogleClientSecret,
		GoogleDeveloperToken:          existing.GoogleDeveloperToken,
		SocialPlannerEnabled:          existing.SocialPlannerEnabled,
		KnowledgeBase:                 existing.KnowledgeBase,
		KnowledgeBaseFiles:            existing.KnowledgeBaseFiles,
		GreetingMessage:               existing.GreetingMessage,
		TrialAmountSGD:                existing.TrialAmountSGD,
		Currency:                      existing.Currency,
		BookingHeroImageURL:           existing.BookingHeroImageURL,
		BookingHeroVideoURL:           existing.BookingHeroVideoURL,
		TrialConfirmationMessage:      existing.TrialConfirmationMessage,
		MembershipConfirmationMessage: existing.MembershipConfirmationMessage,
		TrialGlofoxMembershipID:       existing.TrialGlofoxMembershipID,
		TrialGlofoxPlanCode:           existing.TrialGlofoxPlanCode,
		MembershipGlofoxMembershipID:  existing.MembershipGlofoxMembershipID,
		MembershipGlofoxPlanCode:      existing.MembershipGlofoxPlanCode,
	}
	if req.Name != nil {
		input.Name = *req.Name
	}
	if req.BrandColor != nil {
		input.BrandColor = *req.BrandColor
	}
	if req.LogoURL != nil {
		input.LogoURL = *req.LogoURL
	}
	if req.ContactEmail != nil {
		input.ContactEmail = *req.ContactEmail
	}
	if req.ContactPhone != nil {
		input.ContactPhone = *req.ContactPhone
	}
	if req.Active != nil {
		input.Active = *req.Active
	}
	if req.ManagedBy1Hero != nil {
		input.ManagedBy1Hero = *req.ManagedBy1Hero
	}
	if req.AvailabilitySlots != nil {
		input.AvailabilitySlots = *req.AvailabilitySlots
	}
	if req.AvailabilityTimezone != nil {
		input.AvailabilityTimezone = *req.AvailabilityTimezone
	}
	// Only overwrite secrets when a non-empty value is provided; empty means "keep existing".
	if req.MetaAppID != nil {
		input.MetaAppID = *req.MetaAppID
	}
	if req.MetaAppSecret != nil && *req.MetaAppSecret != "" {
		input.MetaAppSecret = *req.MetaAppSecret
	}
	if req.GoogleClientID != nil {
		input.GoogleClientID = *req.GoogleClientID
	}
	if req.GoogleClientSecret != nil && *req.GoogleClientSecret != "" {
		input.GoogleClientSecret = *req.GoogleClientSecret
	}
	if req.GoogleDeveloperToken != nil && *req.GoogleDeveloperToken != "" {
		input.GoogleDeveloperToken = *req.GoogleDeveloperToken
	}
	if req.SocialPlannerEnabled != nil {
		input.SocialPlannerEnabled = *req.SocialPlannerEnabled
	}
	if req.KnowledgeBase != nil {
		input.KnowledgeBase = *req.KnowledgeBase
	}
	if req.KnowledgeBaseFiles != nil {
		input.KnowledgeBaseFiles = *req.KnowledgeBaseFiles
	}
	if req.GreetingMessage != nil {
		input.GreetingMessage = *req.GreetingMessage
	}
	if req.TrialAmountSGD != nil {
		input.TrialAmountSGD = *req.TrialAmountSGD
	}
	if req.Currency != nil {
		input.Currency = *req.Currency
	}
	if req.BookingHeroImageURL != nil {
		input.BookingHeroImageURL = *req.BookingHeroImageURL
	}
	if req.BookingHeroVideoURL != nil {
		input.BookingHeroVideoURL = *req.BookingHeroVideoURL
	}
	if req.TrialConfirmationMessage != nil {
		input.TrialConfirmationMessage = *req.TrialConfirmationMessage
	}
	if req.MembershipConfirmationMessage != nil {
		input.MembershipConfirmationMessage = *req.MembershipConfirmationMessage
	}
	if req.TrialGlofoxMembershipID != nil {
		input.TrialGlofoxMembershipID = *req.TrialGlofoxMembershipID
	}
	if req.TrialGlofoxPlanCode != nil {
		input.TrialGlofoxPlanCode = *req.TrialGlofoxPlanCode
	}
	if req.MembershipGlofoxMembershipID != nil {
		input.MembershipGlofoxMembershipID = *req.MembershipGlofoxMembershipID
	}
	if req.MembershipGlofoxPlanCode != nil {
		input.MembershipGlofoxPlanCode = *req.MembershipGlofoxPlanCode
	}

	c := identity.MustClaims(r.Context())
	errs, err := h.svc.Update(r.Context(), id, input, &c.UserID)
	if errs != nil {
		httpx.WriteValidationError(w, errs)
		return
	}
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	updated, err := h.svc.GetByID(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, toStudioResponse(updated))
}

// ----- studio-admin scoped handlers -----
//
// A studio_admin can read/update only their own studio. Super_admins can use
// the AdminRoutes endpoints above for any studio. We fail closed: if the path
// id doesn't match the caller's claim, return 403.

// getScoped godoc
//
//	@Summary		Get own studio
//	@Description	Returns the caller's own studio details. Super-admins may pass any studio ID; studio-admins are always scoped to their own studio regardless of the path value.
//	@Tags			Studios
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id	path		string	true	"Studio ID"
//	@Success		200	{object}	studioResponse
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		403	{object}	httpx.ErrorResponse	"no studio bound to this user"
//	@Failure		404	{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id} [get]
func (h *Handler) getScoped(w http.ResponseWriter, r *http.Request) {
	c := identity.MustClaims(r.Context())
	// Super admins use the URL param; studio_admins always get their own studio.
	var studioID uuid.UUID
	if c.IsSuper() {
		id, err := uuid.Parse(chi.URLParam(r, "id"))
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
			return
		}
		studioID = id
	} else {
		if c.StudioID == nil {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "no studio bound to this user")
			return
		}
		studioID = *c.StudioID
	}
	s, err := h.svc.GetByID(r.Context(), studioID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, toStudioResponse(s))
}

// updateScoped godoc
//
//	@Summary		Update own studio
//	@Description	Partially updates the caller's own studio settings, including integration secrets. Secret fields are only overwritten when a non-empty value is supplied. Super-admins may target any studio ID; studio-admins are always scoped to their own studio.
//	@Tags			Studios
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string		true	"Studio ID"
//	@Param			body	body		updateReq	true	"Fields to update"
//	@Success		200		{object}	studioResponse
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid id or validation failed"
//	@Failure		403		{object}	httpx.ErrorResponse	"no studio bound to this user"
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id} [patch]
func (h *Handler) updateScoped(w http.ResponseWriter, r *http.Request) {
	c := identity.MustClaims(r.Context())
	// Super admins use the URL param; studio_admins always update their own studio.
	var studioID uuid.UUID
	if c.IsSuper() {
		id, err := uuid.Parse(chi.URLParam(r, "id"))
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
			return
		}
		studioID = id
	} else {
		if c.StudioID == nil {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "no studio bound to this user")
			return
		}
		studioID = *c.StudioID
	}
	var req updateReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	existing, err := h.svc.GetByID(r.Context(), studioID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	input := UpdateStudioInput{
		Name:                          existing.Name,
		BrandColor:                    existing.BrandColor,
		LogoURL:                       existing.LogoURL,
		ContactEmail:                  existing.ContactEmail,
		ContactPhone:                  existing.ContactPhone,
		Active:                        existing.Active,
		ManagedBy1Hero:                existing.ManagedBy1Hero,
		AvailabilitySlots:             existing.AvailabilitySlots,
		AvailabilityTimezone:          existing.AvailabilityTimezone,
		MetaAppID:                     existing.MetaAppID,
		MetaAppSecret:                 existing.MetaAppSecret,
		GoogleClientID:                existing.GoogleClientID,
		GoogleClientSecret:            existing.GoogleClientSecret,
		GoogleDeveloperToken:          existing.GoogleDeveloperToken,
		SocialPlannerEnabled:          existing.SocialPlannerEnabled,
		KnowledgeBase:                 existing.KnowledgeBase,
		KnowledgeBaseFiles:            existing.KnowledgeBaseFiles,
		GreetingMessage:               existing.GreetingMessage,
		TrialAmountSGD:                existing.TrialAmountSGD,
		Currency:                      existing.Currency,
		BookingHeroImageURL:           existing.BookingHeroImageURL,
		BookingHeroVideoURL:           existing.BookingHeroVideoURL,
		TrialConfirmationMessage:      existing.TrialConfirmationMessage,
		MembershipConfirmationMessage: existing.MembershipConfirmationMessage,
		TrialGlofoxMembershipID:       existing.TrialGlofoxMembershipID,
		TrialGlofoxPlanCode:           existing.TrialGlofoxPlanCode,
		MembershipGlofoxMembershipID:  existing.MembershipGlofoxMembershipID,
		MembershipGlofoxPlanCode:      existing.MembershipGlofoxPlanCode,
	}
	if req.Name != nil {
		input.Name = *req.Name
	}
	if req.BrandColor != nil {
		input.BrandColor = *req.BrandColor
	}
	if req.LogoURL != nil {
		input.LogoURL = *req.LogoURL
	}
	if req.ContactEmail != nil {
		input.ContactEmail = *req.ContactEmail
	}
	if req.ContactPhone != nil {
		input.ContactPhone = *req.ContactPhone
	}
	if req.Active != nil {
		input.Active = *req.Active
	}
	if req.ManagedBy1Hero != nil {
		input.ManagedBy1Hero = *req.ManagedBy1Hero
	}
	if req.AvailabilitySlots != nil {
		input.AvailabilitySlots = *req.AvailabilitySlots
	}
	if req.AvailabilityTimezone != nil {
		input.AvailabilityTimezone = *req.AvailabilityTimezone
	}
	// Only overwrite secrets when a non-empty value is provided; empty means "keep existing".
	if req.MetaAppID != nil {
		input.MetaAppID = *req.MetaAppID
	}
	if req.MetaAppSecret != nil && *req.MetaAppSecret != "" {
		input.MetaAppSecret = *req.MetaAppSecret
	}
	if req.GoogleClientID != nil {
		input.GoogleClientID = *req.GoogleClientID
	}
	if req.GoogleClientSecret != nil && *req.GoogleClientSecret != "" {
		input.GoogleClientSecret = *req.GoogleClientSecret
	}
	if req.GoogleDeveloperToken != nil && *req.GoogleDeveloperToken != "" {
		input.GoogleDeveloperToken = *req.GoogleDeveloperToken
	}
	if req.SocialPlannerEnabled != nil {
		input.SocialPlannerEnabled = *req.SocialPlannerEnabled
	}
	if req.KnowledgeBase != nil {
		input.KnowledgeBase = *req.KnowledgeBase
	}
	if req.KnowledgeBaseFiles != nil {
		input.KnowledgeBaseFiles = *req.KnowledgeBaseFiles
	}
	if req.GreetingMessage != nil {
		input.GreetingMessage = *req.GreetingMessage
	}
	if req.TrialAmountSGD != nil {
		input.TrialAmountSGD = *req.TrialAmountSGD
	}
	if req.Currency != nil {
		input.Currency = *req.Currency
	}

	if req.BookingHeroImageURL != nil {
		input.BookingHeroImageURL = *req.BookingHeroImageURL
	}
	if req.BookingHeroVideoURL != nil {
		input.BookingHeroVideoURL = *req.BookingHeroVideoURL
	}
	if req.TrialConfirmationMessage != nil {
		input.TrialConfirmationMessage = *req.TrialConfirmationMessage
	}
	if req.MembershipConfirmationMessage != nil {
		input.MembershipConfirmationMessage = *req.MembershipConfirmationMessage
	}
	if req.TrialGlofoxMembershipID != nil {
		input.TrialGlofoxMembershipID = *req.TrialGlofoxMembershipID
	}
	if req.TrialGlofoxPlanCode != nil {
		input.TrialGlofoxPlanCode = *req.TrialGlofoxPlanCode
	}
	if req.MembershipGlofoxMembershipID != nil {
		input.MembershipGlofoxMembershipID = *req.MembershipGlofoxMembershipID
	}
	if req.MembershipGlofoxPlanCode != nil {
		input.MembershipGlofoxPlanCode = *req.MembershipGlofoxPlanCode
	}
	errs, err := h.svc.Update(r.Context(), studioID, input, &c.UserID)
	if errs != nil {
		httpx.WriteValidationError(w, errs)
		return
	}
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		slog.Error("updateScoped failed", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	updated, err := h.svc.GetByID(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, toStudioResponse(updated))
}

// uploadLogo godoc
//
//	@Summary		Upload studio logo
//	@Description	Uploads a studio logo image (max 5MB, JPEG/PNG/WebP/GIF). Stores the image in S3 when configured, otherwise falls back to local disk storage, and returns the resulting logo URL.
//	@Tags			Studios
//	@Accept			multipart/form-data
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string	true	"Studio ID"
//	@Param			file	formData	file	true	"Logo image file (JPEG, PNG, WebP, or GIF)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid id, missing file, or unsupported file type"
//	@Failure		403		{object}	httpx.ErrorResponse	"no studio bound to this user"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/logo [post]
func (h *Handler) uploadLogo(w http.ResponseWriter, r *http.Request) {
	c := identity.MustClaims(r.Context())
	// Super admins use the URL param; studio_admins always update their own studio.
	var studioID uuid.UUID
	if c.IsSuper() {
		id, err := uuid.Parse(chi.URLParam(r, "id"))
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
			return
		}
		studioID = id
	} else {
		if c.StudioID == nil {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "no studio bound to this user")
			return
		}
		studioID = *c.StudioID
	}

	// 5MB max for logo image
	r.Body = http.MaxBytesReader(w, r.Body, 5<<20)
	if err := r.ParseMultipartForm(5 << 20); err != nil { // #nosec G120 -- r.Body is wrapped with http.MaxBytesReader just above, which already caps total body size; this rule can't see that
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "failed to parse multipart form")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "file field is required")
		return
	}
	defer file.Close()

	// Validate file type (only images)
	contentType := header.Header.Get("Content-Type")
	validTypes := map[string]bool{
		"image/jpeg": true,
		"image/png":  true,
		"image/webp": true,
		"image/gif":  true,
	}
	if !validTypes[contentType] {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_type", "only image files (JPEG, PNG, WebP, GIF) are allowed")
		return
	}

	// Create a unique filename using studio ID
	ext := filepath.Ext(header.Filename)
	if ext == "" {
		// Infer extension from content type
		switch contentType {
		case "image/jpeg":
			ext = ".jpg"
		case "image/png":
			ext = ".png"
		case "image/webp":
			ext = ".webp"
		case "image/gif":
			ext = ".gif"
		}
	}
	ext = sanitizeUploadExt(ext)

	// Read file data
	bytes, err := io.ReadAll(file)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "failed to read file")
		return
	}

	// Upload to S3 if configured, otherwise fall back to disk
	var logoURL string
	if h.s3Uploader != nil {
		key := fmt.Sprintf("logos/%s%s", studioID.String(), ext)
		url, err := h.s3Uploader.UploadImage(r.Context(), key, bytes, contentType)
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "s3_upload", "failed to upload logo")
			return
		}
		logoURL = url
	} else {
		// Fallback to disk storage if S3 not configured
		filename := fmt.Sprintf("logo_%s%s", studioID.String(), ext)
		filepath := filepath.Join("./uploads", filename)
		if err := os.MkdirAll("./uploads", 0750); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to create uploads directory")
			return
		}
		if err := os.WriteFile(filepath, bytes, 0600); err != nil { // #nosec G304 G703 -- filename is studioID.String() (a UUID) + sanitizeUploadExt(ext), stripped of path separators/".." above
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to save file")
			return
		}
		logoURL = fmt.Sprintf("/uploads/%s", filename)
	}

	httpx.JSON(w, http.StatusOK, map[string]string{
		"logoUrl": logoURL,
	})
}

// UploadSocialPostImage godoc
//
//	@Summary		Upload a social post image or video
//	@Description	Uploads an image or video (max 100MB — JPEG/PNG/WebP/GIF, or MP4/MOV for Instagram Reels) for use in the studio's social planner. Stores the file in S3 when configured, otherwise falls back to local disk storage, and returns the resulting media URL. Studio-admins may only upload for their own studio; super-admins may upload on behalf of any studio.
//	@Tags			Social Planner
//	@Accept			multipart/form-data
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			file		formData	file	true	"Social post image or video file (JPEG, PNG, WebP, GIF, MP4, or MOV)"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid studio id, missing file, or unsupported file type"
//	@Failure		403			{object}	httpx.ErrorResponse	"cannot access this studio"
//	@Failure		500			{object}	httpx.ErrorResponse	"upload failed"
//	@Router			/api/v1/studios/{studioId}/social-posts/upload-image [post]
func (h *Handler) UploadSocialPostImage(w http.ResponseWriter, r *http.Request) {
	c := identity.MustClaims(r.Context())

	studioIDStr := chi.URLParam(r, "studioId")
	studioID, err := uuid.Parse(studioIDStr)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}

	// Super-admins may upload on behalf of any studio; studio-admins may only
	// upload for their own — same pattern as ListSocialPosts/UpdateSocialPost/
	// DeleteSocialPost's "global" studioId handling in this same file, and the
	// platform's general RequireActiveStudio convention (super-admins act on
	// the studio in the URL, studio-admins must match their own).
	if !c.IsSuper() && (c.StudioID == nil || c.StudioID.String() != studioID.String()) {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "cannot access this studio")
		return
	}

	// 100MB max — covers both images and the video/reel uploads
	// SocialWorker.sendToInstagram supports (.mp4/.mov), which run far larger
	// than the old 10MB image-only cap.
	r.Body = http.MaxBytesReader(w, r.Body, 100<<20)
	if err := r.ParseMultipartForm(100 << 20); err != nil { // #nosec G120 -- r.Body is wrapped with http.MaxBytesReader just above, which already caps total body size; this rule can't see that
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "failed to parse multipart form")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "file field is required")
		return
	}
	defer file.Close()

	// Validate media type — images plus the two video formats
	// SocialWorker.sendToInstagram recognizes for Reels (.mp4/.mov).
	contentType := header.Header.Get("Content-Type")
	validTypes := map[string]bool{
		"image/jpeg":      true,
		"image/png":       true,
		"image/webp":      true,
		"image/gif":       true,
		"video/mp4":       true,
		"video/quicktime": true, // .mov
	}
	if !validTypes[contentType] {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_type", "only JPEG, PNG, WebP, GIF, MP4, or MOV allowed")
		return
	}

	// Read file data
	bytes, err := io.ReadAll(file)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "failed to read file")
		return
	}

	// Get file extension
	ext := filepath.Ext(header.Filename)
	if ext == "" {
		ext = map[string]string{
			"image/jpeg":      ".jpg",
			"image/png":       ".png",
			"image/webp":      ".webp",
			"image/gif":       ".gif",
			"video/mp4":       ".mp4",
			"video/quicktime": ".mov",
		}[contentType]
	}
	ext = sanitizeUploadExt(ext)

	var mediaURL string

	// Try S3 first if configured, otherwise fall back to disk
	if h.s3Uploader != nil {
		key := fmt.Sprintf(
			"social-posts/%s/%d_%s%s",
			studioID.String(),
			time.Now().Unix(),
			uuid.New().String()[:8],
			ext,
		)
		url, err := h.s3Uploader.UploadImage(r.Context(), key, bytes, contentType)
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "s3_upload", fmt.Sprintf("S3 upload failed: %v", err))
			return
		}
		mediaURL = url
	} else {
		// Fallback to disk storage if S3 not configured
		filename := fmt.Sprintf("social_%s_%d_%s%s", studioID.String(), time.Now().Unix(), uuid.New().String()[:8], ext)
		filepath := filepath.Join("./uploads", filename)
		if err := os.MkdirAll("./uploads", 0750); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", fmt.Sprintf("failed to create uploads directory: %v", err))
			return
		}
		if err := os.WriteFile(filepath, bytes, 0600); err != nil { // #nosec G304 G703 -- filename is studioID.String() (a UUID) + sanitizeUploadExt(ext), stripped of path separators/".." above
			httpx.WriteError(w, http.StatusInternalServerError, "internal", fmt.Sprintf("failed to save file: %v", err))
			return
		}
		mediaURL = fmt.Sprintf("/uploads/%s", filename)
	}

	httpx.JSON(w, http.StatusOK, map[string]string{"mediaUrl": mediaURL})
}

// ----- public -----

type publicRes struct {
	Slug                 string `json:"slug"`
	Name                 string `json:"name"`
	BrandColor           string `json:"brandColor"`
	LogoURL              string `json:"logoUrl"`
	TrialAmountSGD       int    `json:"trialAmountSgd"`
	Currency             string `json:"currency"`
	AvailabilitySlots    any    `json:"availabilitySlots,omitempty"`
	AvailabilityTimezone string `json:"availabilityTimezone,omitempty"`
	StripePublishableKey string `json:"stripePublishableKey,omitempty"`
	BookingHeroImageURL  string `json:"bookingHeroImageUrl,omitempty"`
	BookingHeroVideoURL  string `json:"bookingHeroVideoUrl,omitempty"`
}

type publicPlanRes struct {
	ID           string   `json:"id"`
	PlanName     string   `json:"planName"`
	PriceSGD     int      `json:"priceSgd"`
	BillingCycle string   `json:"billingCycle"`
	Features     []string `json:"features"`
	IsActive     bool     `json:"isActive"`
}

// publicGet godoc
//
//	@Summary		Get public studio brand info
//	@Description	Public endpoint returning a studio's public branding info (name, logo, colors, availability, hero media) by slug, for rendering the public booking form. No auth required.
//	@Tags			Studios (Public)
//	@Produce		json
//	@Param			slug	path		string	true	"Studio slug"
//	@Success		200		{object}	publicRes
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Router			/api/v1/public/studios/{slug} [get]
func (h *Handler) publicGet(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	s, err := h.svc.GetBySlug(r.Context(), slug)
	if err != nil || !s.Active {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}
	httpx.JSON(w, http.StatusOK, publicRes{
		Slug:                 s.Slug,
		Name:                 s.Name,
		BrandColor:           s.BrandColor,
		LogoURL:              s.LogoURL,
		TrialAmountSGD:       int(h.svc.ResolveTrialAmountSGD(r.Context(), s.ID, s.TrialAmountSGD)),
		Currency:             s.Currency,
		AvailabilitySlots:    s.AvailabilitySlots,
		AvailabilityTimezone: s.AvailabilityTimezone,
		StripePublishableKey: s.StripePublishableKey,
		BookingHeroImageURL:  s.BookingHeroImageURL,
		BookingHeroVideoURL:  s.BookingHeroVideoURL,
	})
}

// publicGetPlans godoc
//
//	@Summary		List a studio's public membership plans
//	@Description	Public endpoint returning the studio's active, paid membership plans for display on the public booking page. Free/trial plans and inactive plans are excluded. No auth required.
//	@Tags			Studios (Public)
//	@Produce		json
//	@Param			slug	path		string	true	"Studio slug"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/public/studios/{slug}/plans [get]
func (h *Handler) publicGetPlans(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	s, err := h.svc.GetBySlug(r.Context(), slug)
	if err != nil || !s.Active {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}
	plans, err := h.svc.ListPlans(r.Context(), s.ID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load plans")
		return
	}
	out := make([]publicPlanRes, 0, len(plans))
	for _, p := range plans {
		// Skip inactive and free/trial plans — booking page shows membership plans only
		if !p.IsActive || p.PriceSGD == 0 {
			continue
		}
		out = append(out, publicPlanRes{
			ID:           p.ID.String(),
			PlanName:     p.PlanName,
			PriceSGD:     p.PriceSGD,
			BillingCycle: p.BillingCycle,
			Features:     p.Features,
			IsActive:     p.IsActive,
		})
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"plans": out})
}

// publicCreateCheckout godoc
//
//	@Summary		Create a public Stripe Checkout session for a membership plan
//	@Description	Public endpoint that creates a Stripe Checkout Session (hosted payment page) for a lead to pay for a selected membership plan. Requires the studio to have a connected Stripe secret key and the plan to be active and non-free. No auth required.
//	@Tags			Studios (Public)
//	@Accept			json
//	@Produce		json
//	@Param			slug	path		string					true	"Studio slug"
//	@Param			body	body		map[string]interface{}	true	"Checkout details (planId, leadId, leadName)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid JSON, Stripe not configured, plan not found, or free plan"
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500		{object}	httpx.ErrorResponse	"Stripe error"
//	@Router			/api/v1/public/studios/{slug}/checkout [post]
func (h *Handler) publicCreateCheckout(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	s, err := h.svc.GetBySlug(r.Context(), slug)
	if err != nil || !s.Active {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}

	var req struct {
		PlanID   string `json:"planId"`
		LeadID   string `json:"leadId"`
		LeadName string `json:"leadName"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}

	if s.StripeSecretKey == "" {
		httpx.WriteError(w, http.StatusBadRequest, "stripe_not_configured", "Stripe not connected for this studio")
		return
	}

	// Load the selected plan
	plans, err := h.svc.ListPlans(r.Context(), s.ID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load plans")
		return
	}
	var selected *Plan
	for i := range plans {
		if plans[i].ID.String() == req.PlanID && plans[i].IsActive {
			selected = &plans[i]
			break
		}
	}
	if selected == nil {
		httpx.WriteError(w, http.StatusBadRequest, "plan_not_found", "plan not found or inactive")
		return
	}
	if selected.PriceSGD == 0 {
		httpx.WriteError(w, http.StatusBadRequest, "free_plan", "plan is free, no checkout needed")
		return
	}

	sc := &client.API{}
	sc.Init(s.StripeSecretKey, nil)

	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:3000"
	}

	// Build success URL that returns lead back to booking calendar
	successURL := fmt.Sprintf(
		"%s/l/%s/%s/book?leadId=%s&paid=1",
		frontendURL, s.Slug, slug, req.LeadID,
	)
	// Find the campaign slug for the cancel URL via plans is not needed — use a generic return
	cancelURL := fmt.Sprintf("%s/payment-cancelled?studio=%s", frontendURL, s.Slug)

	interval, intervalCount, recurring := billing.Resolve(selected.BillingCycle, selected.BillingInterval, int64(selected.BillingIntervalCount))
	mode := "payment"
	lineItemPriceData := &stripe.CheckoutSessionLineItemPriceDataParams{
		Currency:   stripe.String(s.StripeCurrency()),
		UnitAmount: stripe.Int64(int64(selected.PriceSGD)),
		ProductData: &stripe.CheckoutSessionLineItemPriceDataProductDataParams{
			Name:        stripe.String(fmt.Sprintf("%s — %s", s.Name, selected.PlanName)),
			Description: stripe.String(fmt.Sprintf("Billing: %s", selected.BillingCycle)),
		},
	}

	// The webhook's membership branch (handleCheckoutComplete) resolves the
	// paying lead by phone number via session.Metadata["customer_phone"] —
	// without it, a completed payment through this endpoint silently does
	// nothing (no lead update, no user_subscriptions row). Look the lead's
	// phone/name up so this path updates state the same way the WhatsApp
	// checkout flow (buildPlanCheckoutBody) already does.
	var leadPhone, leadNameFromDB string
	_ = h.svc.repo.Pool().QueryRow(r.Context(), "SELECT phone, name FROM leads WHERE id = $1", req.LeadID).Scan(&leadPhone, &leadNameFromDB)
	leadName := req.LeadName
	if leadName == "" {
		leadName = leadNameFromDB
	}

	checkoutMetadata := map[string]string{
		"studio_id":      s.ID.String(),
		"lead_id":        req.LeadID,
		"plan_id":        req.PlanID,
		"lead_name":      leadName,
		"plan_name":      selected.PlanName,
		"studio_slug":    s.Slug,
		"customer_phone": leadPhone,
		"customer_name":  leadName,
	}
	params := &stripe.CheckoutSessionParams{
		PaymentMethodTypes: stripe.StringSlice([]string{"card"}),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				PriceData: lineItemPriceData,
				Quantity:  stripe.Int64(1),
			},
		},
		SuccessURL: stripe.String(successURL),
		CancelURL:  stripe.String(cancelURL),
		Metadata:   checkoutMetadata,
	}
	if recurring {
		mode = "subscription"
		lineItemPriceData.Recurring = &stripe.CheckoutSessionLineItemPriceDataRecurringParams{
			Interval:      stripe.String(interval),
			IntervalCount: stripe.Int64(intervalCount),
		}
		params.SubscriptionData = &stripe.CheckoutSessionSubscriptionDataParams{
			Metadata: checkoutMetadata,
		}
	}
	params.Mode = stripe.String(mode)

	session, err := sc.CheckoutSessions.New(params)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("failed to create checkout: %v", err))
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"url": session.URL})
}

// publicCreatePaymentIntent godoc
//
//	@Summary		Create a public Stripe PaymentIntent for a membership plan
//	@Description	Public endpoint that creates a Stripe PaymentIntent for embedded-Elements checkout of a selected, active, non-free membership plan. Attaches campaign metadata resolved from the lead when available. Requires the studio to have a connected Stripe secret key. No auth required.
//	@Tags			Studios (Public)
//	@Accept			json
//	@Produce		json
//	@Param			slug	path		string					true	"Studio slug"
//	@Param			body	body		map[string]interface{}	true	"Payment details (planId, leadId)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid JSON, Stripe not configured, or plan not found/inactive/free"
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500		{object}	httpx.ErrorResponse	"Stripe error"
//	@Router			/api/v1/public/studios/{slug}/payment-intent [post]
func (h *Handler) publicCreatePaymentIntent(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	s, err := h.svc.GetBySlug(r.Context(), slug)
	if err != nil || !s.Active {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}

	var req struct {
		PlanID string `json:"planId"`
		LeadID string `json:"leadId"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}

	if s.StripeSecretKey == "" {
		httpx.WriteError(w, http.StatusBadRequest, "stripe_not_configured", "Stripe not connected for this studio")
		return
	}

	plans, err := h.svc.ListPlans(r.Context(), s.ID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load plans")
		return
	}
	var selected *Plan
	for i := range plans {
		if plans[i].ID.String() == req.PlanID && plans[i].IsActive {
			selected = &plans[i]
			break
		}
	}
	if selected == nil || selected.PriceSGD == 0 {
		httpx.WriteError(w, http.StatusBadRequest, "plan_not_found", "plan not found, inactive, or free")
		return
	}
	if _, _, recurring := billing.Resolve(selected.BillingCycle, selected.BillingInterval, int64(selected.BillingIntervalCount)); recurring {
		httpx.WriteError(w, http.StatusBadRequest, "recurring_plan_requires_checkout", "this plan bills on a recurring schedule — use the hosted checkout flow instead")
		return
	}

	sc := &client.API{}
	sc.Init(s.StripeSecretKey, nil)

	// Look up campaign name+slug from the lead so we can store it in PI metadata.
	var campaignName, campaignSlug string
	_ = h.svc.repo.Pool().QueryRow(r.Context(),
		`SELECT c.name, c.slug FROM leads l JOIN campaigns c ON c.id = l.campaign_id WHERE l.id = $1`,
		req.LeadID,
	).Scan(&campaignName, &campaignSlug)

	params := &stripe.PaymentIntentParams{
		Amount:      stripe.Int64(int64(selected.PriceSGD)),
		Currency:    stripe.String(s.StripeCurrency()),
		Description: stripe.String(selected.PlanName),
		Metadata: map[string]string{
			"studio_id":     s.ID.String(),
			"lead_id":       req.LeadID,
			"plan_id":       req.PlanID,
			"plan_name":     selected.PlanName,
			"studio_slug":   s.Slug,
			"campaign_name": campaignName,
			"campaign_slug": campaignSlug,
		},
	}
	pi, err := sc.PaymentIntents.New(params)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("failed to create payment intent: %v", err))
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"clientSecret": pi.ClientSecret,
		"amount":       selected.PriceSGD,
		"planName":     selected.PlanName,
		"billingCycle": selected.BillingCycle,
	})
}

// publicGetPaymentReceipt godoc
//
//	@Summary		Get a public Stripe payment receipt URL
//	@Description	Public endpoint that looks up a Stripe PaymentIntent by ID on the studio's connected Stripe account and returns the hosted receipt URL from its latest charge, if any. No auth required.
//	@Tags			Studios (Public)
//	@Produce		json
//	@Param			slug	path		string	true	"Studio slug"
//	@Param			piId	path		string	true	"Stripe PaymentIntent ID"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found or payment not found"
//	@Router			/api/v1/public/studios/{slug}/payment-receipt/{piId} [get]
func (h *Handler) publicGetPaymentReceipt(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	piID := chi.URLParam(r, "piId")

	s, err := h.svc.GetBySlug(r.Context(), slug)
	if err != nil || !s.Active || s.StripeSecretKey == "" {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}

	sc := &client.API{}
	sc.Init(s.StripeSecretKey, nil)

	params := &stripe.PaymentIntentParams{}
	params.AddExpand("latest_charge")
	pi, err := sc.PaymentIntents.Get(piID, params)
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "payment not found")
		return
	}

	receiptURL := ""
	if pi.LatestCharge != nil {
		receiptURL = pi.LatestCharge.ReceiptURL
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"receiptUrl": receiptURL,
	})
}

// getGoogleCredentials godoc
//
//	@Summary		Get platform Google service-account credential status
//	@Description	Returns whether platform-level Google Sheets service-account credentials are configured, along with the associated client email and project ID (never the private key). Super-admin only.
//	@Tags			Studios
//	@Produce		json
//	@Security		CookieAuth
//	@Success		200	{object}	map[string]interface{}
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/google-credentials [get]
func (h *Handler) getGoogleCredentials(w http.ResponseWriter, r *http.Request) {
	if h.credentialsPath == "" {
		httpx.JSON(w, http.StatusOK, map[string]any{"configured": false})
		return
	}

	data, err := os.ReadFile(h.credentialsPath)
	if err != nil {
		if os.IsNotExist(err) {
			httpx.JSON(w, http.StatusOK, map[string]any{"configured": false})
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}

	var creds struct {
		Type        string `json:"type"`
		ProjectID   string `json:"project_id"`
		ClientEmail string `json:"client_email"`
	}
	if err := json.Unmarshal(data, &creds); err != nil {
		httpx.JSON(w, http.StatusOK, map[string]any{"configured": false, "error": "invalid json format"})
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"configured":  creds.Type == "service_account" && creds.ClientEmail != "",
		"clientEmail": creds.ClientEmail,
		"projectId":   creds.ProjectID,
	})
}

// uploadGoogleCredentials godoc
//
//	@Summary		Upload platform Google service-account credentials
//	@Description	Uploads a Google service-account JSON key file (max 1MB) used platform-wide for Google Sheets integration. Validates the file is a service_account credential before saving it to disk. Super-admin only.
//	@Tags			Studios
//	@Accept			multipart/form-data
//	@Produce		json
//	@Security		CookieAuth
//	@Param			file	formData	file	true	"Google service-account JSON key file"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"missing file, invalid JSON, or not a service account key"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/admin/google-credentials [post]
func (h *Handler) uploadGoogleCredentials(w http.ResponseWriter, r *http.Request) {
	if h.credentialsPath == "" {
		httpx.WriteError(w, http.StatusBadRequest, "disabled", "Google Sheets credentials path not configured in env")
		return
	}

	// 1MB max for service account JSON
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if err := r.ParseMultipartForm(1 << 20); err != nil { // #nosec G120 -- r.Body is wrapped with http.MaxBytesReader just above, which already caps total body size; this rule can't see that
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "failed to parse multipart form")
		return
	}

	file, _, err := r.FormFile("file")
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "file field is required")
		return
	}
	defer file.Close()

	bytes, err := io.ReadAll(file)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "failed to read file")
		return
	}

	var creds struct {
		Type        string `json:"type"`
		ProjectID   string `json:"project_id"`
		ClientEmail string `json:"client_email"`
	}
	if err := json.Unmarshal(bytes, &creds); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_json", "file is not valid JSON")
		return
	}

	if creds.Type != "service_account" || creds.ClientEmail == "" {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_credentials", "file is not a valid Google service account JSON key file")
		return
	}

	// Ensure the parent directory of h.credentialsPath exists
	dir := filepath.Dir(h.credentialsPath)
	if err := os.MkdirAll(dir, 0750); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to create secrets directory")
		return
	}

	// Write file
	if err := os.WriteFile(h.credentialsPath, bytes, 0600); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", fmt.Sprintf("failed to save file: %v", err))
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"configured":  true,
		"clientEmail": creds.ClientEmail,
		"projectId":   creds.ProjectID,
	})
}

// getPayments godoc
//
//	@Summary		Get Stripe payment configuration status
//	@Description	Returns the studio's connected Stripe account ID, publishable key, subscription tier, trial amount, and whether secret/webhook keys are configured (never the secret values themselves). Pass "global" as the id to read the platform-level Stripe configuration instead of a specific studio.
//	@Tags			Billing
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id	path		string	true	"Studio ID, or \"global\" for platform-level settings"
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid studio id"
//	@Failure		404	{object}	httpx.ErrorResponse	"studio not found"
//	@Router			/api/v1/me/studios/{id}/payments [get]
func (h *Handler) getPayments(w http.ResponseWriter, r *http.Request) {
	idStr := chi.URLParam(r, "id")
	// If id is 'global', return platform settings
	if idStr == "global" {
		accountId, _ := h.svc.GetPlatformSetting(r.Context(), "stripe_account_id")
		publishableKey, _ := h.svc.GetPlatformSetting(r.Context(), "stripe_publishable_key")
		secretKey, _ := h.svc.GetPlatformSetting(r.Context(), "stripe_secret_key")
		webhookSecret, _ := h.svc.GetPlatformSetting(r.Context(), "stripe_webhook_secret")

		httpx.JSON(w, http.StatusOK, map[string]any{
			"stripeAccountId":        accountId,
			"stripePublishableKey":   publishableKey,
			"hasStripeSecretKey":     secretKey != "",
			"hasStripeWebhookSecret": webhookSecret != "",
			"subscriptionTier":       "platform",
			"trialAmountSgd":         0,
		})
		return
	}
	id, err := uuid.Parse(idStr)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_id", "invalid studio ID")
		return
	}

	s, err := h.svc.GetByID(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}

	hasSecretKey := s.StripeSecretKey != ""
	hasWebhookSecret := s.StripeWebhookSecret != ""

	httpx.JSON(w, http.StatusOK, map[string]any{
		"stripeAccountId":        s.StripeAccountID,
		"stripePublishableKey":   s.StripePublishableKey,
		"hasStripeSecretKey":     hasSecretKey,
		"hasStripeWebhookSecret": hasWebhookSecret,
		"subscriptionTier":       s.SubscriptionTier,
		"trialAmountSgd":         s.TrialAmountSGD,
	})
}

// createTrialCheckout godoc
//
//	@Summary		Create a Stripe Checkout session for a trial session
//	@Description	Creates a Stripe Checkout Session (hosted payment page) for a customer to pay for a trial session at the studio, using the studio's configured trial amount (or a 25.00 SGD default). Requires the studio to have a connected Stripe secret key.
//	@Tags			Billing
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string					true	"Studio ID"
//	@Param			body	body		map[string]interface{}	true	"Customer details (customerPhone in E.164 format, customerName)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio id, invalid JSON, or Stripe not configured"
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500		{object}	httpx.ErrorResponse	"Stripe error"
//	@Router			/api/v1/me/studios/{id}/trial-checkout [post]
func (h *Handler) createTrialCheckout(w http.ResponseWriter, r *http.Request) {
	idStr := chi.URLParam(r, "id")
	if idStr == "global" {
		httpx.WriteError(w, http.StatusBadRequest, "forbidden", "cannot create checkout on global scope")
		return
	}
	id, err := uuid.Parse(idStr)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_id", "invalid studio ID")
		return
	}

	var req struct {
		CustomerPhone string `json:"customerPhone"` // E.164 format e.g. 6591234567
		CustomerName  string `json:"customerName"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_json", "failed to decode request body")
		return
	}

	s, err := h.svc.GetByID(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}

	if s.StripeSecretKey == "" {
		httpx.WriteError(w, http.StatusBadRequest, "stripe_not_configured", "Stripe is not connected for this studio")
		return
	}

	// Determine amount and currency
	amount := h.svc.ResolveTrialAmountSGD(r.Context(), id, s.TrialAmountSGD)
	cur := "sgd"

	sc := &client.API{}
	sc.Init(s.StripeSecretKey, nil)

	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:3000"
	}

	// Use Checkout Session with inline price_data (no pre-created product needed)
	params := &stripe.CheckoutSessionParams{
		PaymentMethodTypes: stripe.StringSlice([]string{"card"}),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				PriceData: &stripe.CheckoutSessionLineItemPriceDataParams{
					Currency:   stripe.String(cur),
					UnitAmount: stripe.Int64(amount),
					ProductData: &stripe.CheckoutSessionLineItemPriceDataProductDataParams{
						Name:        stripe.String(fmt.Sprintf("%s Trial Session", s.Name)),
						Description: stripe.String("Secure your trial workout session at " + s.Name),
					},
				},
				Quantity: stripe.Int64(1),
			},
		},
		Mode:       stripe.String("payment"),
		SuccessURL: stripe.String(fmt.Sprintf("%s/payment-success?studio=%s&session_id={CHECKOUT_SESSION_ID}", frontendURL, s.Slug)),
		CancelURL:  stripe.String(fmt.Sprintf("%s/payment-cancelled?studio=%s", frontendURL, s.Slug)),
	}
	if req.CustomerPhone != "" {
		params.Metadata = map[string]string{
			"customer_phone": req.CustomerPhone,
			"customer_name":  req.CustomerName,
			"studio_id":      id.String(),
		}
	}

	session, err := sc.CheckoutSessions.New(params)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("Failed to create checkout session: %v", err))
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"url":      session.URL,
		"amount":   amount,
		"currency": cur,
	})
}

// ----- trial payment page builder -----

// trialPageBlockCheck is deliberately minimal — just enough to validate the
// block-type invariants below. The full block JSON (position, size, content,
// styling) round-trips through storage as raw bytes; this handler doesn't
// need to understand any of it beyond "type".
type trialPageBlockCheck struct {
	Type string `json:"type"`
}

// validateTrialPageBlocks enforces the one invariant that keeps a customized
// page actually usable: exactly one card_fields block (the Stripe card
// inputs) and exactly one pay_button block. Everything else is free-form.
func validateTrialPageBlocks(raw []byte) error {
	var blocks []trialPageBlockCheck
	if err := json.Unmarshal(raw, &blocks); err != nil {
		return fmt.Errorf("invalid layout: %w", err)
	}
	cardFields, payButtons := 0, 0
	for _, b := range blocks {
		switch b.Type {
		case "card_fields":
			cardFields++
		case "pay_button":
			payButtons++
		}
	}
	if cardFields != 1 {
		return fmt.Errorf("layout must have exactly one card_fields block (found %d)", cardFields)
	}
	if payButtons != 1 {
		return fmt.Errorf("layout must have exactly one pay_button block (found %d)", payButtons)
	}
	return nil
}

// emptyTrialPageLayout is returned when a studio has never saved a custom
// layout — the frontend falls back to its own built-in default in that case.
var emptyTrialPageLayout = map[string]any{"blocks": nil, "background": nil}

// getTrialPageLayout godoc
//
//	@Summary		Get the studio's custom trial payment page layout
//	@Description	Returns the studio's saved custom block-based layout for its trial payment page. Returns an empty layout (null blocks/background) if the studio has never saved one, so the frontend can fall back to its built-in default.
//	@Tags			Booking Page
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id	path		string	true	"Studio ID"
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/trial-page-layout [get]
func (h *Handler) getTrialPageLayout(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	layout, err := h.svc.repo.GetTrialPageLayout(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	if layout == nil {
		httpx.JSON(w, http.StatusOK, emptyTrialPageLayout)
		return
	}
	httpx.JSON(w, http.StatusOK, json.RawMessage(layout))
}

// putTrialPageLayout godoc
//
//	@Summary		Save the studio's custom trial payment page layout
//	@Description	Saves a custom block-based layout for the studio's trial payment page. The layout must contain exactly one card_fields block (Stripe card inputs) and exactly one pay_button block; all other block types are free-form.
//	@Tags			Booking Page
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string					true	"Studio ID"
//	@Param			body	body		map[string]interface{}	true	"Layout blocks and background (blocks, background)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid id or invalid block layout"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/trial-page-layout [put]
func (h *Handler) putTrialPageLayout(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req struct {
		Blocks     json.RawMessage `json:"blocks"`
		Background json.RawMessage `json:"background"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if err := validateTrialPageBlocks(req.Blocks); err != nil {
		httpx.WriteValidationError(w, map[string]string{"blocks": err.Error()})
		return
	}
	combined, err := json.Marshal(map[string]json.RawMessage{"blocks": req.Blocks, "background": req.Background})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	if err := h.svc.repo.SetTrialPageLayout(r.Context(), id, combined); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, json.RawMessage(combined))
}

// getBirthdayTemplate godoc
//
//	@Summary		Get the studio's lead-birthday message template
//	@Description	Returns the studio's customizable WhatsApp message (and optional image) sent to a lead on their birthday, once an owner approves that day's batch. Empty fields mean the studio hasn't set one up yet.
//	@Tags			Leads
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id	path		string	true	"Studio ID"
//	@Success		200	{object}	BirthdayTemplate
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/birthday-template [get]
func (h *Handler) getBirthdayTemplate(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	t, err := h.svc.repo.GetBirthdayTemplate(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, t)
}

// putBirthdayTemplate godoc
//
//	@Summary		Save the studio's lead-birthday message template
//	@Description	Saves the studio's customizable WhatsApp message (and optional image URL) sent to a lead on their birthday, plus the local time-of-day (sendHour/sendMinute, 24h) messaging.BirthdaySendWorker waits for before dispatching — evaluated in the studio's existing availability_timezone (read-only here; set it via the availability settings, not this endpoint). Supports {{lead_first_name}} and {{studio_name}} placeholders, substituted when the daily approval batch is created.
//	@Tags			Leads
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string				true	"Studio ID"
//	@Param			body	body		BirthdayTemplate	true	"Message template, optional image URL, and sendHour/sendMinute"
//	@Success		200		{object}	BirthdayTemplate
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid id, or sendHour/sendMinute out of range"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/birthday-template [put]
func (h *Handler) putBirthdayTemplate(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req BirthdayTemplate
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.SendHour < 0 || req.SendHour > 23 {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_send_hour", "sendHour must be between 0 and 23")
		return
	}
	if req.SendMinute < 0 || req.SendMinute > 59 {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_send_minute", "sendMinute must be between 0 and 59")
		return
	}
	if err := h.svc.repo.SetBirthdayTemplate(r.Context(), id, req.MessageTemplate, req.ImageURL, req.SendHour, req.SendMinute); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	t, err := h.svc.repo.GetBirthdayTemplate(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, t)
}

// GetInitialContactDelay / PutInitialContactDelay are exported (unlike most
// handlers here) because they're mounted directly under the studio-scoped
// "/studios/{studioId}" route group in main.go, not via AdminRoutes (which is
// super-admin-only) — any active studio-admin needs to edit this setting.
//
// GetInitialContactDelay godoc
//
//	@Summary		Get initial contact delay
//	@Description	Returns how many minutes the system waits before sending the first outreach message to a new lead for this studio.
//	@Tags			Messaging Settings
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/initial-contact-delay [get]
//
// GetKnowledgeSyncStatus godoc
//
//	@Summary		Get knowledge-base embedding sync status
//	@Description	Returns whether the background job that chunks and embeds this studio's knowledge base (text + uploaded files) is idle, syncing, complete, or errored — polled by the admin UI to know when a just-uploaded document is actually searchable.
//	@Tags			Knowledge Base
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/knowledge-base/sync-status [get]
func (h *Handler) GetKnowledgeSyncStatus(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	status, updatedAt, err := h.svc.repo.GetKnowledgeSyncStatus(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"status": status, "updatedAt": updatedAt})
}

// listKnowledgeGaps godoc
//
//	@Summary		List questions the AI couldn't answer from the knowledge base
//	@Description	Returns the studio's knowledge gaps — customer questions the AI escalated to a human instead of guessing, because the knowledge base had no solid match. Optional ?status=open|resolved|dismissed filter; omitted returns all.
//	@Tags			Knowledge Base
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Param			status		query		string	false	"open | resolved | dismissed"
//	@Success		200			{object}	map[string]interface{}	"{gaps: KnowledgeGap[]}"
//	@Failure		400			{object}	httpx.ErrorResponse
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/knowledge-base/gaps [get]
func (h *Handler) ListKnowledgeGapsRoute(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	gaps, err := h.svc.ListKnowledgeGaps(r.Context(), id, r.URL.Query().Get("status"))
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"gaps": gaps})
}

type resolveKnowledgeGapReq struct {
	Answer string `json:"answer"`
}

// resolveKnowledgeGap godoc
//
//	@Summary		Answer a knowledge gap and add it to the knowledge base
//	@Description	Records the answer and appends it as a Q/A pair to the studio's "Learned Answers" knowledge-base document, then re-embeds — the AI can use it starting with the next message. `answer` is required.
//	@Tags			Knowledge Base
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			gapId		path		string					true	"Knowledge gap ID"
//	@Param			body		body		resolveKnowledgeGapReq	true	"The answer to add to the knowledge base"
//	@Success		200			{object}	KnowledgeGap
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id or empty answer"
//	@Failure		404			{object}	httpx.ErrorResponse	"not found, or already resolved/dismissed"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/knowledge-base/gaps/{gapId}/resolve [post]
func (h *Handler) ResolveKnowledgeGapRoute(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	gapID, err := uuid.Parse(chi.URLParam(r, "gapId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid gap id")
		return
	}
	var req resolveKnowledgeGapReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	c := identity.MustClaims(r.Context())
	gap, err := h.svc.ResolveKnowledgeGap(r.Context(), studioID, gapID, req.Answer, &c.UserID)
	if err != nil {
		switch {
		case errors.Is(err, ErrValidation):
			httpx.WriteValidationError(w, map[string]string{"answer": "required"})
		case errors.Is(err, ErrNotFound):
			httpx.WriteError(w, http.StatusNotFound, "not_found", "gap not found, or already handled")
		default:
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		}
		return
	}
	httpx.JSON(w, http.StatusOK, gap)
}

// dismissKnowledgeGap godoc
//
//	@Summary		Dismiss a knowledge gap
//	@Description	Closes a knowledge gap without adding anything to the knowledge base (e.g. it was off-topic or a near-duplicate of another question).
//	@Tags			Knowledge Base
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path	string	true	"Studio ID"
//	@Param			gapId		path	string	true	"Knowledge gap ID"
//	@Success		204
//	@Failure		400	{object}	httpx.ErrorResponse
//	@Failure		404	{object}	httpx.ErrorResponse
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/knowledge-base/gaps/{gapId}/dismiss [post]
func (h *Handler) DismissKnowledgeGapRoute(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	gapID, err := uuid.Parse(chi.URLParam(r, "gapId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid gap id")
		return
	}
	if err := h.svc.DismissKnowledgeGap(r.Context(), studioID, gapID); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "gap not found, or already handled")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) GetInitialContactDelay(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	minutes, err := h.svc.repo.GetInitialContactDelayMinutes(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"initialContactDelayMinutes": minutes})
}

type putInitialContactDelayReq struct {
	InitialContactDelayMinutes int `json:"initialContactDelayMinutes"`
}

// PutInitialContactDelay godoc
//
//	@Summary		Set initial contact delay
//	@Description	Sets how many minutes the system waits before sending the first outreach message to a new lead for this studio. Value is clamped between 0 and 1440 minutes.
//	@Tags			Messaging Settings
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string						true	"Studio ID"
//	@Param			body		body		putInitialContactDelayReq	true	"Delay in minutes"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/initial-contact-delay [put]
func (h *Handler) PutInitialContactDelay(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req putInitialContactDelayReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	minutes := req.InitialContactDelayMinutes
	if minutes < 0 {
		minutes = 0
	}
	if minutes > 1440 {
		minutes = 1440
	}
	if err := h.svc.repo.SetInitialContactDelayMinutes(r.Context(), id, minutes); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"initialContactDelayMinutes": minutes})
}

// GetAIReplyDelay / PutAIReplyDelay control how long the AI worker waits
// before sending its auto-reply to an inbound conversation message (not the
// first outreach to a new lead — see GetInitialContactDelay for that).
// Exported and mounted the same way as GetInitialContactDelay.
//
// GetAIReplyDelay godoc
//
//	@Summary		Get AI reply delay
//	@Description	Returns how many seconds the AI worker waits before sending its automated reply to an inbound conversation message for this studio.
//	@Tags			Messaging Settings
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/ai-reply-delay [get]
func (h *Handler) GetAIReplyDelay(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	seconds, err := h.svc.repo.GetAIReplyDelaySeconds(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"aiReplyDelaySeconds": seconds})
}

type putAIReplyDelayReq struct {
	AIReplyDelaySeconds int `json:"aiReplyDelaySeconds"`
}

// PutAIReplyDelay godoc
//
//	@Summary		Set AI reply delay
//	@Description	Sets how many seconds the AI worker waits before sending its automated reply to an inbound conversation message for this studio. Value is clamped between 0 and 300 seconds.
//	@Tags			Messaging Settings
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string				true	"Studio ID"
//	@Param			body		body		putAIReplyDelayReq	true	"Delay in seconds"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/ai-reply-delay [put]
func (h *Handler) PutAIReplyDelay(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req putAIReplyDelayReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	seconds := req.AIReplyDelaySeconds
	if seconds < 0 {
		seconds = 0
	}
	if seconds > 300 {
		seconds = 300
	}
	if err := h.svc.repo.SetAIReplyDelaySeconds(r.Context(), id, seconds); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"aiReplyDelaySeconds": seconds})
}

// GetStaffActiveWindow / PutStaffActiveWindow control how long (in minutes)
// the AI worker stays silent in a conversation after a staff member sends a
// message there — the "staff active" reply gate (messaging.checkReplyGates).
// Previously a hardcoded 10-minute constant shared by every studio.
//
// GetStaffActiveWindow godoc
//
//	@Summary		Get staff-active window
//	@Description	Returns how many minutes after a staff reply the AI worker stays silent in that conversation for this studio.
//	@Tags			Messaging Settings
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/staff-active-window [get]
func (h *Handler) GetStaffActiveWindow(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	minutes, err := h.svc.repo.GetStaffActiveWindowMinutes(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"staffActiveWindowMinutes": minutes})
}

type putStaffActiveWindowReq struct {
	StaffActiveWindowMinutes int `json:"staffActiveWindowMinutes"`
}

// PutStaffActiveWindow godoc
//
//	@Summary		Set staff-active window
//	@Description	Sets how many minutes after a staff reply the AI worker stays silent in that conversation for this studio. Value is clamped between 0 (gate disabled) and 60 minutes.
//	@Tags			Messaging Settings
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		putStaffActiveWindowReq	true	"Window in minutes"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/staff-active-window [put]
func (h *Handler) PutStaffActiveWindow(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req putStaffActiveWindowReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	minutes := req.StaffActiveWindowMinutes
	if minutes < 0 {
		minutes = 0
	}
	if minutes > 60 {
		minutes = 60
	}
	if err := h.svc.repo.SetStaffActiveWindowMinutes(r.Context(), id, minutes); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"staffActiveWindowMinutes": minutes})
}

type putCommunicationStyleReq struct {
	CommunicationStyleProfile string `json:"communicationStyleProfile"`
}

// PutCommunicationStyle lets a studio admin manually edit the "communication
// style" profile the style worker periodically distills from their own past
// staff replies (see messaging.StyleWorker). A manual save here also resets
// the worker's drift counter, same as an automatic rebuild — so the edit
// sticks until enough new staff replies accumulate to justify a fresh build.
func (h *Handler) PutCommunicationStyle(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req putCommunicationStyleReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if len(req.CommunicationStyleProfile) > 4000 {
		httpx.WriteValidationError(w, map[string]string{"communicationStyleProfile": "must be 4,000 characters or less"})
		return
	}
	if err := h.svc.repo.SetCommunicationStyleProfile(r.Context(), id, req.CommunicationStyleProfile); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"communicationStyleProfile": req.CommunicationStyleProfile})
}

type putReplyToneReq struct {
	ReplyTone string `json:"replyTone"`
}

// PutReplyTone lets a studio admin pick a coarse AI-reply tone
// ("professional" | "casual" | "friendly"), mapped to a preset
// instruction snippet in system_rules.tmpl (see internal/messaging/
// prompts and ai_worker.go's buildPrompt). Distinct from
// PutCommunicationStyle's free-text field above.
func (h *Handler) PutReplyTone(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req putReplyToneReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if !ValidReplyTones[req.ReplyTone] {
		httpx.WriteValidationError(w, map[string]string{"replyTone": "must be one of: professional, casual, friendly"})
		return
	}
	if err := h.svc.repo.SetReplyTone(r.Context(), id, req.ReplyTone); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"replyTone": req.ReplyTone})
}

type putStyleRefreshIntervalReq struct {
	StyleRefreshIntervalMinutes int `json:"styleRefreshIntervalMinutes"`
}

// PutStyleRefreshInterval lets a studio admin control how often (at
// minimum) the style worker re-learns their communication style profile —
// see messaging.StyleWorker and studios.Repo.ListStudiosNeedingStyleRefresh
// for how this combines with the new-staff-replies threshold. Clamped
// between 30 minutes and 30 days so a mistyped value can't spin the worker
// or silently disable learning for a year.
func (h *Handler) PutStyleRefreshInterval(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req putStyleRefreshIntervalReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	minutes := req.StyleRefreshIntervalMinutes
	if minutes < 30 {
		minutes = 30
	}
	if minutes > 43200 {
		minutes = 43200
	}
	if err := h.svc.repo.SetStyleRefreshIntervalMinutes(r.Context(), id, minutes); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"styleRefreshIntervalMinutes": minutes})
}

type putProgramStartDateReq struct {
	// ProgramStartDate is "YYYY-MM-DD" — Week 1's first day of a week-by-week
	// program document (see ParseProgramSchedule). Should be the same weekday
	// as the document's own "Monday"/first-listed day so week/day-of-week
	// arithmetic lines up; the AI worker assumes this without re-validating it.
	ProgramStartDate string `json:"programStartDate"`
}

// PutProgramStartDate godoc
//
//	@Summary		Set the program schedule's start date
//	@Description	Anchors a parsed week-by-week program document (see the Knowledge Base's Uploaded Documents) to a real calendar date, so the AI can compute exactly which week/day today falls on instead of guessing via semantic search. Pass an empty string to clear it.
//	@Tags			Knowledge Base
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			studioId	path		string					true	"Studio ID"
//	@Param			body		body		putProgramStartDateReq	true	"Start date, YYYY-MM-DD, or empty to clear"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid id or date"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/studios/{studioId}/program-start-date [put]
func (h *Handler) PutProgramStartDate(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "studioId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid id")
		return
	}
	var req putProgramStartDateReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	raw := strings.TrimSpace(req.ProgramStartDate)
	if raw == "" {
		if err := h.svc.repo.ClearProgramStartDate(r.Context(), id); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]any{"programStartDate": nil})
		return
	}
	date, err := time.Parse("2006-01-02", raw)
	if err != nil {
		httpx.WriteValidationError(w, map[string]string{"programStartDate": "must be YYYY-MM-DD"})
		return
	}
	if err := h.svc.repo.SetProgramStartDate(r.Context(), id, date); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	// Parse whatever knowledge base content already exists right now — an
	// admin's natural flow is "upload the document, then later set the
	// date," and without this they'd also have to re-save/re-upload the
	// document just to get studio_program_sessions populated.
	if studio, err := h.svc.repo.GetByID(r.Context(), id); err == nil && studio != nil {
		var entries []ProgramSessionEntry
		entries = append(entries, ParseProgramSchedule(studio.KnowledgeBase)...)
		for _, f := range studio.KnowledgeBaseFiles {
			entries = append(entries, ParseProgramSchedule(f.Text)...)
		}
		if err := h.svc.repo.SaveProgramSessions(r.Context(), id, entries); err != nil {
			slog.Warn("save program sessions after start-date set failed", "studio_id", id, "err", err)
		}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"programStartDate": raw})
}

// publicGetTrialPageLayout is the customer-facing read — no auth, just the
// studio slug from the link. Returns null blocks/background if the studio
// never opened the builder, so the frontend renders its own built-in default.
//
// publicGetTrialPageLayout godoc
//
//	@Summary		Get the public trial payment page layout
//	@Description	Public, customer-facing endpoint that returns the studio's saved custom trial payment page layout by slug. Returns an empty layout (null blocks/background) if the studio never customized it, so the frontend falls back to its built-in default. No auth required.
//	@Tags			Studios (Public)
//	@Produce		json
//	@Param			slug	path		string	true	"Studio slug"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Router			/api/v1/public/studios/{slug}/trial-page-layout [get]
func (h *Handler) publicGetTrialPageLayout(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	layout, err := h.svc.repo.GetTrialPageLayoutBySlug(r.Context(), slug)
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}
	if layout == nil {
		httpx.JSON(w, http.StatusOK, emptyTrialPageLayout)
		return
	}
	httpx.JSON(w, http.StatusOK, json.RawMessage(layout))
}

// publicCreateTrialPaymentIntent mirrors publicCreatePaymentIntent's
// embedded-Stripe-Elements pattern, but for the trial-link flow: amount
// resolution matches messaging.Service.createTrialCheckoutSession (studio
// trial_amount_sgd → lowest active plan → 2500 fallback), and metadata
// carries lead_id/studio_id/kind="trial" for the payment_intent.succeeded
// webhook handler to pick up (see webhook_stripe.go).
//
// publicCreateTrialPaymentIntent godoc
//
//	@Summary		Create a public Stripe PaymentIntent for a trial session
//	@Description	Public endpoint that creates a Stripe PaymentIntent for a lead's trial session, using the studio's configured trial amount, falling back to the lowest-priced active plan, then a 2500 (cents) default. Attaches kind="trial" metadata for the payment_intent.succeeded webhook to pick up. No auth required.
//	@Tags			Studios (Public)
//	@Produce		json
//	@Param			leadId	path		string	true	"Lead ID"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid lead id or Stripe not configured"
//	@Failure		404		{object}	httpx.ErrorResponse	"lead not found"
//	@Failure		500		{object}	httpx.ErrorResponse	"Stripe error"
//	@Router			/api/v1/public/leads/{leadId}/trial-payment-intent [post]
func (h *Handler) publicCreateTrialPaymentIntent(w http.ResponseWriter, r *http.Request) {
	leadID, err := uuid.Parse(chi.URLParam(r, "leadId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid lead id")
		return
	}

	var studioID uuid.UUID
	var trialPurchased bool
	if err := h.svc.repo.Pool().QueryRow(r.Context(),
		"SELECT studio_id, trial_purchased FROM leads WHERE id = $1", leadID,
	).Scan(&studioID, &trialPurchased); err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "lead not found")
		return
	}
	if trialPurchased {
		httpx.WriteError(w, http.StatusConflict, "already_purchased", "this trial has already been paid for")
		return
	}

	s, err := h.svc.GetByID(r.Context(), studioID)
	if err != nil || s.StripeSecretKey == "" {
		httpx.WriteError(w, http.StatusBadRequest, "stripe_not_configured", "Stripe not connected for this studio")
		return
	}

	amount := h.svc.ResolveTrialAmountSGD(r.Context(), studioID, s.TrialAmountSGD)

	sc := &client.API{}
	sc.Init(s.StripeSecretKey, nil)
	pi, err := sc.PaymentIntents.New(&stripe.PaymentIntentParams{
		Amount:      stripe.Int64(amount),
		Currency:    stripe.String(s.StripeCurrency()),
		Description: stripe.String(fmt.Sprintf("%s Trial Session", s.Name)),
		Metadata: map[string]string{
			"studio_id": studioID.String(),
			"lead_id":   leadID.String(),
			"kind":      "trial",
		},
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("failed to create payment intent: %v", err))
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"clientSecret": pi.ClientSecret,
		"amount":       amount,
	})
}

// publicCreatePlanPaymentIntent godoc
//
//	@Summary		Create a public Stripe PaymentIntent (or subscription) for a membership plan
//	@Description	Public endpoint that sets up payment for a lead's selected membership plan on the studio's own branded page (the same design as the trial page), mirroring publicCreateTrialPaymentIntent's embedded-Elements flow instead of a hosted Checkout Session redirect. Recurring plans create a Stripe Subscription (payment_behavior=default_incomplete) and return its first invoice's PaymentIntent client secret; a one_time plan creates a plain PaymentIntent. No auth required.
//	@Tags			Studios (Public)
//	@Accept			json
//	@Produce		json
//	@Param			leadId	path		string					true	"Lead ID"
//	@Param			body	body		map[string]interface{}	true	"{planId}"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid lead id, invalid JSON, plan not found, or Stripe not configured"
//	@Failure		404		{object}	httpx.ErrorResponse	"lead not found"
//	@Failure		500		{object}	httpx.ErrorResponse	"Stripe error"
//	@Router			/api/v1/public/leads/{leadId}/plan-payment-intent [post]
func (h *Handler) publicCreatePlanPaymentIntent(w http.ResponseWriter, r *http.Request) {
	leadID, err := uuid.Parse(chi.URLParam(r, "leadId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid lead id")
		return
	}

	var req struct {
		PlanID string `json:"planId"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}

	var studioID uuid.UUID
	var leadPhone, leadName, leadEmail, existingCustID string
	if err := h.svc.repo.Pool().QueryRow(r.Context(),
		"SELECT studio_id, phone, name, email, stripe_customer_id FROM leads WHERE id = $1", leadID,
	).Scan(&studioID, &leadPhone, &leadName, &leadEmail, &existingCustID); err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "lead not found")
		return
	}

	s, err := h.svc.GetByID(r.Context(), studioID)
	if err != nil || s.StripeSecretKey == "" {
		httpx.WriteError(w, http.StatusBadRequest, "stripe_not_configured", "Stripe not connected for this studio")
		return
	}

	plans, err := h.svc.ListPlans(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load plans")
		return
	}
	var selected *Plan
	for i := range plans {
		if plans[i].ID.String() == req.PlanID && plans[i].IsActive {
			selected = &plans[i]
			break
		}
	}
	if selected == nil || selected.PriceSGD == 0 {
		httpx.WriteError(w, http.StatusBadRequest, "plan_not_found", "plan not found, inactive, or free")
		return
	}

	// Same lead + same plan, already paid and not since canceled/superseded —
	// block a second checkout for it. Scoped to this exact plan (not a
	// blanket "already a member" check) so switching to a different plan, or
	// resubscribing to this one after a genuine cancellation, still works.
	var alreadyPurchased bool
	if err := h.svc.repo.Pool().QueryRow(r.Context(), `
		SELECT EXISTS (
			SELECT 1 FROM user_subscriptions
			WHERE lead_id = $1 AND plan_id = $2
			  AND payment_status = 'paid'
			  AND subscription_status NOT IN ('canceled', 'superseded')
		)
	`, leadID, selected.ID).Scan(&alreadyPurchased); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	if alreadyPurchased {
		httpx.WriteError(w, http.StatusConflict, "already_purchased", "this plan has already been paid for")
		return
	}

	sc := &client.API{}
	sc.Init(s.StripeSecretKey, nil)

	interval, intervalCount, recurring := billing.Resolve(selected.BillingCycle, selected.BillingInterval, int64(selected.BillingIntervalCount))

	if !recurring {
		pi, err := sc.PaymentIntents.New(&stripe.PaymentIntentParams{
			Amount:      stripe.Int64(int64(selected.PriceSGD)),
			Currency:    stripe.String(s.StripeCurrency()),
			Description: stripe.String(fmt.Sprintf("%s — %s", s.Name, selected.PlanName)),
			Metadata: map[string]string{
				"studio_id": studioID.String(),
				"lead_id":   leadID.String(),
				"plan_id":   selected.ID.String(),
				"kind":      "membership_onetime",
			},
		})
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("failed to create payment intent: %v", err))
			return
		}
		httpx.JSON(w, http.StatusOK, map[string]any{
			"clientSecret": pi.ClientSecret,
			"amount":       selected.PriceSGD,
			"planName":     selected.PlanName,
			"billingCycle": selected.BillingCycle,
		})
		return
	}

	// Recurring plan — needs a real Customer + Subscription (Checkout
	// Sessions handle customer creation implicitly; the Subscriptions API
	// doesn't, since we're driving payment inline via Elements instead of a
	// hosted redirect).
	custID := existingCustID
	if custID == "" {
		cust, errCust := sc.Customers.New(&stripe.CustomerParams{
			Name:  stripe.String(leadName),
			Email: stripe.String(leadEmail),
			Phone: stripe.String(leadPhone),
			Metadata: map[string]string{
				"studio_id": studioID.String(),
				"lead_id":   leadID.String(),
			},
		})
		if errCust != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("failed to create customer: %v", errCust))
			return
		}
		custID = cust.ID
	}

	product, errProd := sc.Products.New(&stripe.ProductParams{
		Name: stripe.String(fmt.Sprintf("%s — %s", s.Name, selected.PlanName)),
	})
	if errProd != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("failed to create product: %v", errProd))
		return
	}

	sub, errSub := sc.Subscriptions.New(&stripe.SubscriptionParams{
		Params: stripe.Params{
			Expand: stripe.StringSlice([]string{"latest_invoice.payment_intent"}),
		},
		Customer: stripe.String(custID),
		Items: []*stripe.SubscriptionItemsParams{
			{
				PriceData: &stripe.SubscriptionItemPriceDataParams{
					Currency:   stripe.String(s.StripeCurrency()),
					Product:    stripe.String(product.ID),
					UnitAmount: stripe.Int64(int64(selected.PriceSGD)),
					Recurring: &stripe.SubscriptionItemPriceDataRecurringParams{
						Interval:      stripe.String(interval),
						IntervalCount: stripe.Int64(intervalCount),
					},
				},
			},
		},
		PaymentBehavior: stripe.String("default_incomplete"),
		PaymentSettings: &stripe.SubscriptionPaymentSettingsParams{
			SaveDefaultPaymentMethod: stripe.String("on_subscription"),
		},
		Metadata: map[string]string{
			"studio_id": studioID.String(),
			"lead_id":   leadID.String(),
			"plan_id":   selected.ID.String(),
			"kind":      "membership",
		},
	})
	if errSub != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("failed to create subscription: %v", errSub))
		return
	}
	if sub.LatestInvoice == nil || sub.LatestInvoice.PaymentIntent == nil {
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", "subscription created without a payable invoice")
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"clientSecret": sub.LatestInvoice.PaymentIntent.ClientSecret,
		"amount":       selected.PriceSGD,
		"planName":     selected.PlanName,
		"billingCycle": selected.BillingCycle,
	})
}

// CreatePlatformCheckout godoc
//
//	@Summary		Create a checkout session for a new studio signing up to the platform
//	@Description	Creates a Stripe Checkout Session for a prospective new studio purchasing a platform subscription tier (not an existing studio's own checkout). "Trial Pass" is billed as a one-time payment; other tiers are monthly subscriptions. No auth required.
//	@Tags			Platform Signup
//	@Accept			json
//	@Produce		json
//	@Param			body	body		map[string]interface{}	true	"Selected tier (tier)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid JSON, platform Stripe not configured, or invalid tier"
//	@Failure		500		{object}	httpx.ErrorResponse	"Stripe error"
//	@Router			/api/v1/public/platform/checkout [post]
func (h *Handler) CreatePlatformCheckout(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Tier string `json:"tier"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_json", "failed to decode request body")
		return
	}

	secretKey, _ := h.svc.GetPlatformSetting(r.Context(), "stripe_secret_key")
	if secretKey == "" {
		httpx.WriteError(w, http.StatusBadRequest, "platform_not_configured", "Platform Stripe account is not configured")
		return
	}

	// Fetch dynamic platform plans
	val, err := h.svc.GetPlatformSetting(r.Context(), "platform_plans")
	if err != nil || val == "" {
		val = `[{"name":"Trial Pass","price":300,"cycle":"One-time","description":"Entry-level setup to validate AI integration and lead generation.","features":["1 Connected Channel","Basic AI Auto-Replies (200/mo)","1-day automated follow-up","Google Sheets contact sync"]},{"name":"Growth Tier","price":999,"cycle":"Monthly","description":"Automate workflows, payments, and client acquisition.","features":["3 Connected Channels","Full AI Auto-Replies (2,000/mo)","Dedicated Knowledge Base","Visual drag-and-drop Pipeline","Stripe account integration"]},{"name":"Pro Tier","price":1299,"cycle":"Monthly","description":"For active studios looking to scale reach via social media and paid advertising.","features":["8 Connected Channels","Extended AI Auto-Replies (10,000/mo)","Dual model routing (Gemini + Claude)","Advanced Social Planner","Google Ads Channel Integration","Studio Plan Option (Scheduling)"],"highlight":true},{"name":"Enterprise Tier","price":1599,"cycle":"Monthly","description":"Maximum scale, custom branding, and multi-location management.","features":["Unlimited Connected Channels","Unlimited AI Auto-Replies","Multi-Location Hub","Whitelabel Dashboard","Enterprise Studio Plan Option","Priority Support SLA"]}]`
	}
	var plans []map[string]any
	json.Unmarshal([]byte(val), &plans)

	var amount int64 = -1
	for _, p := range plans {
		if p["name"] == req.Tier {
			amount = int64(p["price"].(float64)) * 100 // Convert to cents
			break
		}
	}

	if amount == -1 {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_tier", "Invalid subscription tier")
		return
	}

	sc := &client.API{}
	sc.Init(secretKey, nil)

	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:3000"
	}

	params := &stripe.CheckoutSessionParams{
		PaymentMethodTypes: stripe.StringSlice([]string{"card"}),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				PriceData: &stripe.CheckoutSessionLineItemPriceDataParams{
					// This is 1herosocial.ai's own platform-level subscription
					// billing (the platform Stripe account, not a studio's
					// connected one) — always SGD regardless of which studio
					// the admin happens to be looking at, unlike every other
					// Currency param in this file which charges a specific
					// studio's customer in that studio's configured currency.
					Currency:   stripe.String("sgd"),
					UnitAmount: stripe.Int64(amount),
					ProductData: &stripe.CheckoutSessionLineItemPriceDataProductDataParams{
						Name: stripe.String(fmt.Sprintf("1herosocial.ai - %s", req.Tier)),
					},
					Recurring: &stripe.CheckoutSessionLineItemPriceDataRecurringParams{
						Interval: stripe.String("month"),
					},
				},
				Quantity: stripe.Int64(1),
			},
		},
		Mode:       stripe.String("subscription"),
		SuccessURL: stripe.String(fmt.Sprintf("%s/onboarding?session_id={CHECKOUT_SESSION_ID}", frontendURL)),
		CancelURL:  stripe.String(fmt.Sprintf("%s/pricing", frontendURL)),
		Metadata: map[string]string{
			"plan_tier": req.Tier,
		},
	}

	// For Trial Pass, it's one-time
	if req.Tier == "Trial Pass" {
		params.Mode = stripe.String("payment")
		params.LineItems[0].PriceData.Recurring = nil
	}

	session, err := sc.CheckoutSessions.New(params)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", fmt.Sprintf("Failed to create checkout session: %v", err))
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"url": session.URL,
	})
}

// ProvisionPlatformStudio godoc
//
//	@Summary		Provision a new studio after platform signup payment
//	@Description	Verifies a completed Stripe Checkout Session for a platform signup, then creates the new studio and its admin account using the email captured at checkout, assigning the subscription tier recorded in the session metadata. No auth required.
//	@Tags			Platform Signup
//	@Accept			json
//	@Produce		json
//	@Param			body	body		map[string]interface{}	true	"Provisioning details (sessionId, studioName, contactPhone, adminPassword)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid session, unpaid session, missing email, or email already in use"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/public/platform/provision [post]
func (h *Handler) ProvisionPlatformStudio(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionId     string `json:"sessionId"`
		StudioName    string `json:"studioName"`
		ContactPhone  string `json:"contactPhone"`
		AdminPassword string `json:"adminPassword"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}

	secretKey, err := h.svc.GetPlatformSetting(r.Context(), "stripe_secret_key")
	if err != nil || secretKey == "" {
		httpx.WriteError(w, http.StatusInternalServerError, "not_configured", "Platform Stripe is not configured")
		return
	}

	sc := &client.API{}
	sc.Init(secretKey, nil)

	session, err := sc.CheckoutSessions.Get(req.SessionId, nil)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_session", "Failed to retrieve checkout session")
		return
	}

	if session.PaymentStatus != "paid" {
		httpx.WriteError(w, http.StatusBadRequest, "unpaid_session", "Checkout session is not paid")
		return
	}

	customerEmail := ""
	if session.CustomerDetails != nil && session.CustomerDetails.Email != "" {
		customerEmail = session.CustomerDetails.Email
	} else if session.CustomerEmail != "" {
		customerEmail = session.CustomerEmail
	}

	if customerEmail == "" {
		httpx.WriteError(w, http.StatusBadRequest, "missing_email", "Checkout session does not have an associated email")
		return
	}

	tier := ""
	if session.Metadata != nil {
		tier = session.Metadata["plan_tier"]
	}
	if tier == "" {
		tier = "Growth Tier" // fallback
	}

	// Try to create the studio
	res, errs, err := h.svc.CreateStudioWithAdmin(r.Context(), CreateStudioInput{
		Slug:                 "", // will auto-generate from Name
		Name:                 req.StudioName,
		BrandColor:           "#7c3aed",
		LogoURL:              "",
		ContactEmail:         customerEmail,
		ContactPhone:         req.ContactPhone,
		AdminEmail:           customerEmail,
		AdminPassword:        req.AdminPassword,
		SocialPlannerEnabled: true,
	}, nil) // public, no-auth endpoint — no actor to attribute

	if errs != nil {
		// If the admin email is already in use, or slug taken
		if _, ok := errs["adminEmail"]; ok {
			// This email is already registered. They should probably just link it, but for now we error.
			httpx.WriteError(w, http.StatusBadRequest, "email_taken", "An account with this email already exists.")
			return
		}
		httpx.WriteValidationError(w, errs)
		return
	}
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}

	// Assign the subscription tier based on the payment
	if res != nil && res.Studio != nil {
		// Just update the tier via direct DB update or service wrapper
		_ = h.svc.UpdatePayments(r.Context(), res.Studio.ID, "", "", "", "", tier, nil) // public, no-auth endpoint
	}

	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true, "studioId": res.Studio.ID})
}

// linkStripe godoc
//
//	@Summary		Link or update a Stripe account
//	@Description	Saves the studio's Stripe account ID, publishable key, secret key, and webhook secret so the studio can accept payments. Pass "global" as the id to update the platform-level Stripe configuration instead of a specific studio.
//	@Tags			Billing
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string					true	"Studio ID, or \"global\" for platform-level settings"
//	@Param			body	body		map[string]interface{}	true	"Stripe account credentials (stripeAccountId, stripePublishableKey, stripeSecretKey, stripeWebhookSecret)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid JSON or invalid studio id"
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/payments/stripe [post]
func (h *Handler) linkStripe(w http.ResponseWriter, r *http.Request) {
	c := identity.MustClaims(r.Context())
	idStr := chi.URLParam(r, "id")

	var req struct {
		StripeAccountId      string `json:"stripeAccountId"`
		StripePublishableKey string `json:"stripePublishableKey"`
		StripeSecretKey      string `json:"stripeSecretKey"`
		StripeWebhookSecret  string `json:"stripeWebhookSecret"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_json", "failed to decode request body")
		return
	}

	if idStr == "global" {
		if err := h.svc.UpdatePlatformSetting(r.Context(), "stripe_account_id", req.StripeAccountId, &c.UserID); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to update stripe_account_id")
			return
		}
		if err := h.svc.UpdatePlatformSetting(r.Context(), "stripe_publishable_key", req.StripePublishableKey, &c.UserID); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to update stripe_publishable_key")
			return
		}
		if err := h.svc.UpdatePlatformSetting(r.Context(), "stripe_secret_key", req.StripeSecretKey, &c.UserID); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to update stripe_secret_key")
			return
		}
		if req.StripeWebhookSecret != "" {
			if err := h.svc.UpdatePlatformSetting(r.Context(), "stripe_webhook_secret", req.StripeWebhookSecret, &c.UserID); err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to update stripe_webhook_secret")
				return
			}
		}
		httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}

	id, err := uuid.Parse(idStr)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_id", "invalid studio ID")
		return
	}

	s, err := h.svc.GetByID(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		return
	}

	err = h.svc.UpdatePayments(r.Context(), id, req.StripeAccountId, req.StripeSecretKey, req.StripePublishableKey, req.StripeWebhookSecret, s.SubscriptionTier, &c.UserID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", err.Error())
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]any{"ok": true})
}

// getBillingHistory godoc
//
//	@Summary		Get Stripe billing/payment history
//	@Description	Queries Stripe for succeeded PaymentIntents (trial and plan payments) for the studio's connected Stripe account and returns them as invoice-like line items along with lifetime-paid totals. Supports optional startDate/endDate Unix-timestamp filters. Pass "global" as the id to read platform-level Stripe history instead of a specific studio.
//	@Tags			Billing
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id			path		string	true	"Studio ID, or \"global\" for platform-level settings"
//	@Param			startDate	query		string	false	"Unix timestamp (seconds) to filter payments created on or after"
//	@Param			endDate		query		string	false	"Unix timestamp (seconds) to filter payments created on or before"
//	@Success		200			{object}	map[string]interface{}
//	@Failure		400			{object}	httpx.ErrorResponse	"invalid studio id"
//	@Failure		404			{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500			{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/billing/history [get]
func (h *Handler) getBillingHistory(w http.ResponseWriter, r *http.Request) {
	var stripeSecretKey string

	idStr := chi.URLParam(r, "id")
	if idStr == "global" {
		var err error
		stripeSecretKey, err = h.svc.GetPlatformSetting(r.Context(), "stripe_secret_key")
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
		if stripeSecretKey == "" {
			httpx.WriteError(w, http.StatusInternalServerError, "wtf", "key is empty for global")
			return
		}
	} else {
		id, err := uuid.Parse(idStr)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "invalid_id", "invalid studio ID")
			return
		}

		s, err := h.svc.GetByID(r.Context(), id)
		if err != nil {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
			return
		}
		stripeSecretKey = s.StripeSecretKey
	}

	if stripeSecretKey == "" {
		httpx.JSON(w, http.StatusOK, map[string]any{"invoices": []any{}, "stats": map[string]any{}})
		return
	}

	sc := &client.API{}
	sc.Init(stripeSecretKey, nil)

	// Checkout Sessions create PaymentIntents (not Invoices).
	// Query PaymentIntents to show all trial booking payments.
	piParams := &stripe.PaymentIntentListParams{}

	// Read optional date filters
	startDateStr := r.URL.Query().Get("startDate")
	endDateStr := r.URL.Query().Get("endDate")

	if startDateStr != "" || endDateStr != "" {
		createdParams := &stripe.RangeQueryParams{}
		if startDateStr != "" {
			if startUnix, err := strconv.ParseInt(startDateStr, 10, 64); err == nil {
				createdParams.GreaterThanOrEqual = startUnix
			}
		}
		if endDateStr != "" {
			if endUnix, err := strconv.ParseInt(endDateStr, 10, 64); err == nil {
				createdParams.LesserThanOrEqual = endUnix
			}
		}
		piParams.CreatedRange = createdParams
		piParams.Limit = stripe.Int64(100) // Increase limit when filtering
	} else {
		piParams.Limit = stripe.Int64(20) // Default limit
	}

	piParams.AddExpand("data.latest_charge")
	piParams.AddExpand("data.invoice")
	piIter := sc.PaymentIntents.List(piParams)

	invoices := make([]map[string]any, 0)
	var lifetimePaid int64
	var lifetimePaidByCurrency = map[string]int64{}

	for piIter.Next() {
		pi := piIter.PaymentIntent()
		if pi.Status != stripe.PaymentIntentStatusSucceeded {
			continue
		}

		receiptURL := ""
		buyerName := "Guest"
		description := pi.Description

		if pi.Invoice != nil {
			if pi.Invoice.Lines != nil && len(pi.Invoice.Lines.Data) > 0 {
				description = pi.Invoice.Lines.Data[0].Description
			}
			if pi.Invoice.CustomerName != "" {
				buyerName = pi.Invoice.CustomerName
			} else if pi.Invoice.CustomerEmail != "" {
				buyerName = pi.Invoice.CustomerEmail
			}
		}

		// Prefer plan_name from metadata for description.
		if planName := pi.Metadata["plan_name"]; planName != "" {
			description = planName
		}
		if description == "" || description == "Subscription creation" {
			description = "Payment"
		}

		campaignName := pi.Metadata["campaign_name"]
		campaignSlug := pi.Metadata["campaign_slug"]

		// Try to get receipt and buyer from latest charge
		if pi.LatestCharge != nil {
			receiptURL = pi.LatestCharge.ReceiptURL
			if pi.LatestCharge.BillingDetails != nil && pi.LatestCharge.BillingDetails.Name != "" {
				buyerName = pi.LatestCharge.BillingDetails.Name
			} else if pi.LatestCharge.BillingDetails != nil && pi.LatestCharge.BillingDetails.Email != "" {
				buyerName = pi.LatestCharge.BillingDetails.Email
			}
		}

		cur := string(pi.Currency)
		invoices = append(invoices, map[string]any{
			"id":                 pi.ID,
			"number":             pi.ID[3:11], // short reference
			"amount_due":         pi.Amount,
			"amount_paid":        pi.AmountReceived,
			"currency":           cur,
			"status":             "paid",
			"created":            pi.Created,
			"hosted_invoice_url": receiptURL,
			"invoice_pdf":        receiptURL,
			"description":        description,
			"buyer_name":         buyerName,
			"campaign_name":      campaignName,
			"campaign_slug":      campaignSlug,
			"metadata":           pi.Metadata,
		})

		lifetimePaidByCurrency[cur] += pi.AmountReceived
		lifetimePaid += pi.AmountReceived
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"invoices": invoices,
		"stats": map[string]any{
			"outstandingSGD":    int64(0),
			"lifetimePaidSGD":   lifetimePaidByCurrency["sgd"],
			"lifetimePaidTotal": lifetimePaid,
		},
	})
}

// ----- Stripe Connect OAuth (Phase 4) -----

// StripeConnectRedirect godoc
//
//	@Summary		Start Stripe Connect OAuth flow
//	@Description	Redirects the caller to Stripe's Connect OAuth authorization page so the studio can link its own Stripe account, passing the studio ID as the OAuth state parameter.
//	@Tags			Stripe
//	@Security		CookieAuth
//	@Param			studioId	path		string	true	"Studio ID"
//	@Success		307			{string}	string	"Redirect to Stripe Connect authorization page"
//	@Router			/api/v1/studios/{studioId}/stripe-oauth/login [get]
func (h *Handler) StripeConnectRedirect(w http.ResponseWriter, r *http.Request) {
	studioID := chi.URLParam(r, "studioId")
	if studioID == "" {
		studioID = chi.URLParam(r, "id") // Fallback just in case
	}
	// The client_id should come from environment variables.
	clientID := os.Getenv("STRIPE_CLIENT_ID")
	redirectURI := fmt.Sprintf("%s/api/v1/auth/stripe/callback", os.Getenv("PUBLIC_URL"))

	stripeOAuthURL := fmt.Sprintf(
		"https://connect.stripe.com/oauth/authorize?response_type=code&client_id=%s&scope=read_write&redirect_uri=%s&state=%s",
		clientID, redirectURI, studioID,
	)

	http.Redirect(w, r, stripeOAuthURL, http.StatusTemporaryRedirect) // #nosec G710 -- destination host is always the literal "connect.stripe.com"; only query params (from trusted env vars + the studioID path param, used as an opaque OAuth state value) vary, so this can't be redirected to an arbitrary attacker-chosen host
}

// StripeConnectCallback godoc
//
//	@Summary		Stripe Connect OAuth callback
//	@Description	OAuth redirect target that Stripe calls after the studio-admin authorizes the connection. Exchanges the authorization code for the connected Stripe account ID, saves it against the studio (identified via the OAuth state parameter), and redirects back to the frontend settings page. No auth required — this is a public redirect from Stripe.
//	@Tags			Stripe
//	@Param			code	query		string	true	"Stripe OAuth authorization code"
//	@Param			state	query		string	true	"Studio ID passed through as OAuth state"
//	@Success		307		{string}	string	"Redirect to frontend studio settings page"
//	@Failure		400		{object}	httpx.ErrorResponse	"missing code/state or invalid state"
//	@Failure		500		{object}	httpx.ErrorResponse	"Stripe not configured or OAuth exchange failed"
//	@Router			/api/v1/auth/stripe/callback [get]
func (h *Handler) StripeConnectCallback(w http.ResponseWriter, r *http.Request) {
	code := r.URL.Query().Get("code")
	state := r.URL.Query().Get("state") // Studio ID passed in state

	if code == "" || state == "" {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_request", "Missing code or state")
		return
	}

	studioID, err := uuid.Parse(state)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_state", "Invalid state parameter")
		return
	}

	stripe.Key = os.Getenv("STRIPE_SECRET_KEY")
	if stripe.Key == "" {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "Stripe secret key not configured on platform")
		return
	}

	params := &stripe.OAuthTokenParams{
		GrantType: stripe.String("authorization_code"),
		Code:      stripe.String(code),
	}

	token, err := stripeoauth.New(params)
	if err != nil {
		slog.Error("stripe oauth failed", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "stripe_error", "Failed to authenticate with Stripe")
		return
	}

	// Update the studio's payment configuration with the connected account ID
	s, err := h.svc.GetByID(r.Context(), studioID)
	if err == nil {
		_ = h.svc.UpdatePayments(r.Context(), studioID, token.StripeUserID, "", "", "", s.SubscriptionTier, nil) // public OAuth redirect, no session
	}

	// Redirect back to frontend
	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:3000"
	}
	http.Redirect(w, r, fmt.Sprintf("%s/admin/studios/%s/settings?tab=integrations", frontendURL, studioID), http.StatusTemporaryRedirect) // #nosec G710 -- frontendURL is the trusted FRONTEND_URL env var (or a fixed localhost fallback), never request-derived; only the path is built from the studioID route param
}

// listOffers godoc
//
//	@Summary		List a studio's offers
//	@Description	Returns all offers (active and inactive) configured for the studio — the structured facts handed to the AI reply prompt (ai-reply-flow-llm-design).
//	@Tags			Billing
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id	path		string	true	"Studio ID"
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid studio id"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/offers [get]
func (h *Handler) listOffers(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	offers, err := h.svc.ListOffers(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to list offers")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"offers": offers})
}

type createOfferReq struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Terms       string `json:"terms"`
	PriceSGD    int    `json:"priceSgd"`
	IsActive    bool   `json:"isActive"`
}

// createOffer godoc
//
//	@Summary		Create an offer
//	@Description	Creates a new offer for the studio.
//	@Tags			Billing
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string			true	"Studio ID"
//	@Param			body	body		createOfferReq	true	"Offer details"
//	@Success		201		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio id or missing name"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/offers [post]
func (h *Handler) createOffer(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	var req createOfferReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.Name == "" {
		httpx.WriteError(w, http.StatusBadRequest, "validation", "name is required")
		return
	}
	offer, err := h.svc.CreateOffer(r.Context(), studioID, CreateOfferInput{
		Name:        req.Name,
		Description: req.Description,
		Terms:       req.Terms,
		PriceSGD:    req.PriceSGD,
		IsActive:    req.IsActive,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to create offer")
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"offer": offer})
}

type updateOfferReq struct {
	Name        *string `json:"name"`
	Description *string `json:"description"`
	Terms       *string `json:"terms"`
	PriceSGD    *int    `json:"priceSgd"`
	IsActive    *bool   `json:"isActive"`
}

// updateOffer godoc
//
//	@Summary		Update an offer
//	@Description	Partially updates an existing offer for the studio.
//	@Tags			Billing
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string			true	"Studio ID"
//	@Param			offerId	path		string			true	"Offer ID"
//	@Param			body	body		updateOfferReq	true	"Fields to update"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio or offer id"
//	@Failure		404		{object}	httpx.ErrorResponse	"offer not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/offers/{offerId} [put]
func (h *Handler) updateOffer(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	offerID, err := uuid.Parse(chi.URLParam(r, "offerId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_offer_id", "invalid offer id")
		return
	}
	var req updateOfferReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	err = h.svc.UpdateOffer(r.Context(), studioID, offerID, UpdateOfferInput{
		Name:        req.Name,
		Description: req.Description,
		Terms:       req.Terms,
		PriceSGD:    req.PriceSGD,
		IsActive:    req.IsActive,
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "offer not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to update offer")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"status": "success"})
}

// deleteOffer godoc
//
//	@Summary		Delete an offer
//	@Description	Permanently deletes an offer from the studio.
//	@Tags			Billing
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string	true	"Studio ID"
//	@Param			offerId	path		string	true	"Offer ID"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio or offer id"
//	@Failure		404		{object}	httpx.ErrorResponse	"offer not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/offers/{offerId} [delete]
func (h *Handler) deleteOffer(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	offerID, err := uuid.Parse(chi.URLParam(r, "offerId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_offer_id", "invalid offer id")
		return
	}
	if err := h.svc.DeleteOffer(r.Context(), studioID, offerID); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "offer not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to delete offer")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

// listPlans godoc
//
//	@Summary		List a studio's membership plans
//	@Description	Returns all membership plans (active and inactive) configured for the studio.
//	@Tags			Billing
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id	path		string	true	"Studio ID"
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid studio id"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/plans [get]
func (h *Handler) listPlans(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	plans, err := h.svc.ListPlans(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to list plans")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"plans": plans})
}

// listMemberSubscriptions godoc
//
//	@Summary		List member subscriptions
//	@Description	Returns every membership-plan subscription (active, past_due, canceled, superseded, completed) for the studio's leads — who paid what, on what cadence, and when the next charge lands. Sourced from user_subscriptions (the record the Stripe webhook maintains), not a live Stripe API call.
//	@Tags			Billing
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id	path		string	true	"Studio ID"
//	@Success		200	{object}	map[string]interface{}
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid studio id"
//	@Failure		500	{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/member-subscriptions [get]
func (h *Handler) listMemberSubscriptions(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	subs, err := h.svc.ListMemberSubscriptions(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to list member subscriptions")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"subscriptions": subs})
}

// listLeadMemberSubscriptions godoc
//
//	@Summary		List one lead's membership subscriptions
//	@Description	Same record as listMemberSubscriptions, scoped to a single lead — the "Payment" section on a lead's detail page. Newest first; includes past/superseded rows so a trial-then-upgrade or lapsed-then-renewed history is visible, not just the current one.
//	@Tags			Billing
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string	true	"Studio ID"
//	@Param			leadId	path		string	true	"Lead ID"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio or lead id"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/leads/{leadId}/member-subscriptions [get]
func (h *Handler) listLeadMemberSubscriptions(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	leadID, err := uuid.Parse(chi.URLParam(r, "leadId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid lead id")
		return
	}
	subs, err := h.svc.ListMemberSubscriptionsForLead(r.Context(), studioID, leadID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to list member subscriptions")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"subscriptions": subs})
}

type updatePlanReq struct {
	PlanName             *string   `json:"planName"`
	PriceSGD             *int      `json:"priceSgd"`
	BillingCycle         *string   `json:"billingCycle"`
	BillingInterval      *string   `json:"billingInterval"`
	BillingIntervalCount *int      `json:"billingIntervalCount"`
	Features             *[]string `json:"features"`
	IsActive             *bool     `json:"isActive"`
}

// updatePlan godoc
//
//	@Summary		Update a membership plan
//	@Description	Partially updates an existing membership plan for the studio.
//	@Tags			Billing
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string			true	"Studio ID"
//	@Param			planId	path		string			true	"Plan ID"
//	@Param			body	body		updatePlanReq	true	"Fields to update"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio or plan id"
//	@Failure		404		{object}	httpx.ErrorResponse	"plan not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/plans/{planId} [put]
func (h *Handler) updatePlan(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	planID, err := uuid.Parse(chi.URLParam(r, "planId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_plan_id", "invalid plan id")
		return
	}
	var req updatePlanReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.BillingCycle != nil && *req.BillingCycle != "" && !billing.ValidCycles[*req.BillingCycle] {
		httpx.WriteError(w, http.StatusBadRequest, "validation", "billingCycle is not a recognized value")
		return
	}
	if req.BillingCycle != nil && *req.BillingCycle == "custom" {
		if req.BillingInterval == nil || req.BillingIntervalCount == nil {
			httpx.WriteError(w, http.StatusBadRequest, "validation", "billingInterval and billingIntervalCount are required for a custom billing cycle")
			return
		}
		if err := billing.ValidateCustomInterval(*req.BillingInterval, int64(*req.BillingIntervalCount)); err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "validation", err.Error())
			return
		}
	}

	err = h.svc.UpdatePlan(r.Context(), studioID, planID, UpdatePlanInput{
		PlanName:             req.PlanName,
		PriceSGD:             req.PriceSGD,
		BillingCycle:         req.BillingCycle,
		BillingInterval:      req.BillingInterval,
		BillingIntervalCount: req.BillingIntervalCount,
		Features:             req.Features,
		IsActive:             req.IsActive,
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "plan not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to update plan")
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]string{"status": "success"})
}

type createPlanReq struct {
	PlanName             string   `json:"planName"`
	PriceSGD             int      `json:"priceSgd"`
	BillingCycle         string   `json:"billingCycle"`
	BillingInterval      string   `json:"billingInterval"`
	BillingIntervalCount int      `json:"billingIntervalCount"`
	Features             []string `json:"features"`
	IsActive             bool     `json:"isActive"`
}

// createPlan godoc
//
//	@Summary		Create a membership plan
//	@Description	Creates a new membership plan for the studio.
//	@Tags			Billing
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string			true	"Studio ID"
//	@Param			body	body		createPlanReq	true	"Plan details"
//	@Success		201		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio id or missing planName"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/plans [post]
func (h *Handler) createPlan(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	var req createPlanReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.PlanName == "" {
		httpx.WriteError(w, http.StatusBadRequest, "validation", "planName is required")
		return
	}
	if req.BillingCycle != "" && !billing.ValidCycles[req.BillingCycle] {
		httpx.WriteError(w, http.StatusBadRequest, "validation", "billingCycle is not a recognized value")
		return
	}
	if req.BillingCycle == "custom" {
		if err := billing.ValidateCustomInterval(req.BillingInterval, int64(req.BillingIntervalCount)); err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "validation", err.Error())
			return
		}
	}
	plan, err := h.svc.CreatePlan(r.Context(), studioID, CreatePlanInput{
		PlanName:             req.PlanName,
		PriceSGD:             req.PriceSGD,
		BillingCycle:         req.BillingCycle,
		BillingInterval:      req.BillingInterval,
		BillingIntervalCount: req.BillingIntervalCount,
		Features:             req.Features,
		IsActive:             req.IsActive,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to create plan")
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"plan": plan})
}

// deletePlan godoc
//
//	@Summary		Delete a membership plan
//	@Description	Permanently deletes a membership plan from the studio.
//	@Tags			Billing
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string	true	"Studio ID"
//	@Param			planId	path		string	true	"Plan ID"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio or plan id"
//	@Failure		404		{object}	httpx.ErrorResponse	"plan not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/plans/{planId} [delete]
func (h *Handler) deletePlan(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}
	planID, err := uuid.Parse(chi.URLParam(r, "planId"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_plan_id", "invalid plan id")
		return
	}
	if err := h.svc.DeletePlan(r.Context(), studioID, planID); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "plan not found")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to delete plan")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

// requestAccountDeletion godoc
//
//	@Summary		Request permanent deletion of a studio account
//	@Description	Step 1 of the compliant account-deletion flow (init.md §4.5). Validates the caller is the studio's admin and that the supplied email matches the studio's contact email, requires an explicit confirm=true acknowledgement ("I am sure I want to permanently delete this account"), then creates a pending deletion request and emails a single-use, 24-hour confirmation link to the studio's contact email. Nothing is deleted yet — see POST /api/v1/account/delete/confirm.
//	@Tags			Studios
//	@Accept			json
//	@Produce		json
//	@Security		CookieAuth
//	@Param			id		path		string					true	"Studio ID"
//	@Param			body	body		map[string]interface{}	true	"Confirmation (email, confirm)"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid studio id, invalid JSON, confirm not true, or email mismatch"
//	@Failure		403		{object}	httpx.ErrorResponse	"caller does not belong to this studio or is not a studio admin"
//	@Failure		404		{object}	httpx.ErrorResponse	"studio not found"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/me/studios/{id}/delete-account/request [post]
func (h *Handler) requestAccountDeletion(w http.ResponseWriter, r *http.Request) {
	studioID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
		return
	}

	claims := identity.MustClaims(r.Context())
	if claims.StudioID == nil || claims.StudioID.String() != studioID.String() {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "you do not have permission to delete this studio")
		return
	}
	// Deleting a studio is irreversible and cascades through every table, so it is
	// limited to the studio's admin, not any staff member who knows the contact email.
	if claims.Role != identity.RoleStudioAdmin {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "only a studio admin can delete the studio")
		return
	}

	var req struct {
		Email   string `json:"email"`
		Confirm bool   `json:"confirm"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	// The "I am sure I want to permanently delete this account" checkbox,
	// enforced server-side — deletion cannot proceed without it.
	if !req.Confirm {
		httpx.WriteError(w, http.StatusBadRequest, "confirm_required", "you must confirm you are sure you want to permanently delete this account")
		return
	}

	if err := h.svc.RequestAccountDeletion(r.Context(), studioID, claims.UserID, req.Email); err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			httpx.WriteError(w, http.StatusNotFound, "not_found", "studio not found")
		case errors.Is(err, ErrEmailMismatch):
			httpx.WriteError(w, http.StatusBadRequest, "email_mismatch", "email does not match studio contact email")
		default:
			slog.Error("requestAccountDeletion failed", "err", err, "studio_id", studioID)
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		}
		return
	}
	h.logSecurityEvent(r.Context(), r, &claims.UserID, string(claims.Role), &studioID, "studio.deletion_requested", secaudit.OutcomeSuccess, nil)

	httpx.JSON(w, http.StatusOK, map[string]string{"status": "pending_confirmation"})
}

// confirmAccountDeletion godoc
//
//	@Summary		Confirm and execute permanent account deletion
//	@Description	Step 2 ("final verification") of the account-deletion flow (init.md §4.5). Public endpoint reached via the single-use link emailed by the request step — no session cookie required, since the owner may click it without an active browser session. Validates the token, then synchronously builds an encrypted archive of the studio's data, copies payment records into 7-year retention, permanently deletes the studio, and emails a 7-day recovery link.
//	@Tags			Studios (Public)
//	@Accept			json
//	@Produce		json
//	@Param			body	body		map[string]interface{}	true	"Confirmation token"
//	@Success		200		{object}	map[string]interface{}
//	@Failure		400		{object}	httpx.ErrorResponse	"invalid, already-used, or missing token"
//	@Failure		410		{object}	httpx.ErrorResponse	"token expired"
//	@Failure		500		{object}	httpx.ErrorResponse
//	@Router			/api/v1/account/delete/confirm [post]
func (h *Handler) confirmAccountDeletion(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Token) == "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "token is required")
		return
	}

	if err := h.svc.ConfirmAccountDeletion(r.Context(), req.Token); err != nil {
		switch {
		case errors.Is(err, ErrDeletionRequestNotFound):
			httpx.WriteError(w, http.StatusBadRequest, "invalid_token", "this confirmation link is invalid")
		case errors.Is(err, ErrDeletionRequestExpired):
			httpx.WriteError(w, http.StatusGone, "token_expired", "this confirmation link has expired")
		case errors.Is(err, ErrDeletionRequestInvalidState):
			httpx.WriteError(w, http.StatusBadRequest, "invalid_token", "this confirmation link has already been used")
		default:
			slog.Error("confirmAccountDeletion failed", "err", err)
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "failed to process deletion")
		}
		return
	}

	httpx.JSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

// recoverArchive godoc
//
//	@Summary		Recover/download a deleted account's encrypted data archive
//	@Description	Public endpoint reached via the 7-day recovery link emailed after account deletion completes (init.md §4.5). Re-verifies the requester with the opaque recovery token plus the studio's registered contact email (not a password, which may be stale for a deleted account). On success, streams the decrypted archive as a zip file. Every attempt — successful or not — is recorded in the audit log; failures return a generic error without revealing which check failed.
//	@Tags			Studios (Public)
//	@Accept			json
//	@Produce		application/zip
//	@Param			body	body	map[string]interface{}	true	"Recovery token and registered email"
//	@Success		200
//	@Failure		400	{object}	httpx.ErrorResponse	"invalid token/email, or link expired"
//	@Router			/api/v1/recover [post]
func (h *Handler) recoverArchive(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
		Email string `json:"email"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}

	zipBytes, err := h.svc.RecoverArchive(r.Context(), req.Token, req.Email)
	if err != nil {
		// Deliberately generic — never reveal which check (token/expiry/
		// email) failed, same "don't reveal account existence" posture as
		// password reset elsewhere in this codebase.
		httpx.WriteError(w, http.StatusBadRequest, "recovery_failed", "unable to recover this archive — check your link and email and try again")
		return
	}

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="account-archive.zip"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(zipBytes)
}
