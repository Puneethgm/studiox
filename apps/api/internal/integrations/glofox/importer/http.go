package importer

import (
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/projectx/api/internal/identity"
	"github.com/projectx/api/internal/leads"
	"github.com/projectx/api/internal/platform/httpx"
)

type Handler struct{ s *Syncer }

func NewHandler(s *Syncer) *Handler { return &Handler{s: s} }

// StudioRoutes are mounted under /api/v1/studios/{studioId} inside the
// RequireActiveStudio + RequirePermission group (studio admins / super-admin
// only; staff are denied by the fail-closed permission table). Starting an
// import reads Glofox and writes this studio's own leads — it handles no
// secrets, so it does not need the 2FA step-up the login routes do.
func (h *Handler) StudioRoutes(r chi.Router) {
	r.Get("/integrations/glofox/sync", h.state)
	r.Post("/integrations/glofox/sync", h.trigger)

	// Review of the people the import skipped because they matched several leads.
	r.Get("/integrations/glofox/review", h.reviewList)
	r.Post("/integrations/glofox/review/link", h.reviewLink)
	r.Post("/integrations/glofox/review/create", h.reviewCreate)
	r.Post("/integrations/glofox/review/ignore", h.reviewIgnore)
	r.Post("/integrations/glofox/review/approve-suggested", h.reviewApprove)

	// Duplicates the review hid, and restoring them.
	r.Get("/integrations/glofox/hidden", h.hiddenList)
	r.Post("/integrations/glofox/hidden/restore", h.hiddenRestore)
}

func studioID(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	c := identity.MustClaims(r.Context())
	if c.IsSuper() {
		id, err := uuid.Parse(chi.URLParam(r, "studioId"))
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
			return uuid.Nil, false
		}
		return id, true
	}
	if c.StudioID == nil {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "no studio bound to this user")
		return uuid.Nil, false
	}
	if u := chi.URLParam(r, "studioId"); u != "" && u != c.StudioID.String() {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "not your studio")
		return uuid.Nil, false
	}
	return *c.StudioID, true
}

func (h *Handler) state(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	st, err := h.s.GetState(r.Context(), id)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, st)
}

func (h *Handler) trigger(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	// Fail fast with a clear message when there is nothing to import from.
	if _, err := h.s.clientFor(r.Context(), id); err != nil {
		switch {
		case errors.Is(err, ErrNotConnected):
			httpx.WriteError(w, http.StatusConflict, "glofox_not_connected", "Connect Glofox first.")
		case errors.Is(err, ErrNeedsAttention):
			httpx.WriteError(w, http.StatusConflict, "glofox_needs_code", "Glofox needs a new login code before it can sync.")
		default:
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		}
		return
	}
	if err := h.s.TriggerAsync(id); err != nil {
		if errors.Is(err, ErrAlreadyRunning) {
			httpx.WriteError(w, http.StatusConflict, "already_running", "A sync is already running.")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusAccepted, map[string]bool{"started": true})
}

func actorID(r *http.Request) *uuid.UUID {
	id := identity.MustClaims(r.Context()).UserID
	return &id
}

// reviewErr maps importer errors to client-safe responses.
func reviewErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrAlreadyRunning):
		httpx.WriteError(w, http.StatusConflict, "already_running", "A sync or review action is already running. Try again in a moment.")
	case errors.Is(err, ErrNotConnected):
		httpx.WriteError(w, http.StatusConflict, "glofox_not_connected", "Connect Glofox first.")
	case errors.Is(err, ErrNeedsAttention):
		httpx.WriteError(w, http.StatusConflict, "glofox_needs_code", "Glofox needs to be reconnected before this can run.")
	case errors.Is(err, ErrPersonNotFound):
		httpx.WriteError(w, http.StatusNotFound, "not_found", "That person is no longer in Glofox.")
	case errors.Is(err, ErrNoCampaign):
		httpx.WriteError(w, http.StatusConflict, "no_campaign", "This studio needs an active campaign before leads can be created.")
	default:
		slog.Warn("Glofox | review action failed", "component", "glofox_import", "error", err.Error())
		httpx.WriteError(w, http.StatusBadGateway, "glofox_unavailable", "That didn't work. Try again in a minute.")
	}
}

func (h *Handler) reviewList(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	cases, err := h.s.Review(r.Context(), id)
	if err != nil {
		reviewErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"cases": cases})
}

func (h *Handler) reviewLink(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	var req LinkItem
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.GlofoxID) == "" || req.LeadID == uuid.Nil {
		httpx.WriteValidationError(w, map[string]string{"glofoxId": "required", "leadId": "required"})
		return
	}
	res, err := h.s.ResolveLinks(r.Context(), id, []LinkItem{req}, actorID(r))
	if err != nil {
		reviewErr(w, err)
		return
	}
	if res.Linked == 0 && len(res.Errors) > 0 {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "link_failed", res.Errors[0])
		return
	}
	httpx.JSON(w, http.StatusOK, res)
}

type glofoxIDReq struct {
	GlofoxID string `json:"glofoxId"`
}

func (h *Handler) reviewCreate(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	var req glofoxIDReq
	if !httpx.DecodeJSON(w, r, &req) || strings.TrimSpace(req.GlofoxID) == "" {
		return
	}
	if err := h.s.ResolveCreate(r.Context(), id, req.GlofoxID); err != nil {
		reviewErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]bool{"created": true})
}

func (h *Handler) reviewIgnore(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	var req glofoxIDReq
	if !httpx.DecodeJSON(w, r, &req) || strings.TrimSpace(req.GlofoxID) == "" {
		return
	}
	if err := h.s.Ignore(r.Context(), id, req.GlofoxID, actorID(r)); err != nil {
		reviewErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ignored": true})
}

func (h *Handler) reviewApprove(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	res, err := h.s.ApproveSuggested(r.Context(), id, actorID(r))
	if err != nil {
		reviewErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, res)
}

func (h *Handler) hiddenList(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	list, err := h.s.HiddenLeads(r.Context(), id)
	if err != nil {
		reviewErr(w, err)
		return
	}
	if list == nil {
		list = []leads.HiddenLead{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"leads": list})
}

type restoreReq struct {
	LeadID uuid.UUID `json:"leadId"`
}

func (h *Handler) hiddenRestore(w http.ResponseWriter, r *http.Request) {
	id, ok := studioID(w, r)
	if !ok {
		return
	}
	var req restoreReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.LeadID == uuid.Nil {
		httpx.WriteValidationError(w, map[string]string{"leadId": "required"})
		return
	}
	if err := h.s.RestoreHidden(r.Context(), id, req.LeadID); err != nil {
		if errors.Is(err, leads.ErrLeadNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "That lead isn't hidden by the Glofox review, so it can't be restored here.")
			return
		}
		reviewErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"restored": true})
}
