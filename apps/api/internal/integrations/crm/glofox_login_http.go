package crm

import (
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/projectx/api/internal/identity"
	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/platform/httpx"
)

// StudioGlofoxRoutes are mounted under /api/v1/studios/{studioId}, inside the
// RequireActiveStudio + RequirePermission group (so only studio admins / the
// super-admin reach them; studio staff are denied by the fail-closed
// permission table).
//
// These routes deliberately do NOT require identity.RequireStepUp (a fresh
// authenticator code), by the owner's decision: many admins have no
// authenticator app set up, and the existing super-admin CRM connection
// routes (crm-connections) don't require it either. To require it again, wrap
// the three write routes below with r.With(identity.RequireStepUp).
func (h *Handler) StudioGlofoxRoutes(r chi.Router) {
	r.Get("/integrations/glofox", h.glofoxStatus)
	r.Post("/integrations/glofox/login/start", h.glofoxLoginStart)
	r.Post("/integrations/glofox/login/verify", h.glofoxLoginVerify)
	r.Delete("/integrations/glofox", h.glofoxDisconnect)
}

func (h *Handler) glofoxStudioID(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	c := identity.MustClaims(r.Context())
	if c.IsSuper() {
		id, err := uuid.Parse(chi.URLParam(r, "studioId"))
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_id", "invalid studio id")
			return uuid.Nil, false
		}
		return id, true
	}
	// Studio users are bound to their own studio — the URL id is ignored,
	// never trusted (fail closed on mismatch).
	if c.StudioID == nil {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "no studio bound to this user")
		return uuid.Nil, false
	}
	if url := chi.URLParam(r, "studioId"); url != "" && url != c.StudioID.String() {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "not your studio")
		return uuid.Nil, false
	}
	return *c.StudioID, true
}

func (h *Handler) glofoxStatus(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.glofoxStudioID(w, r)
	if !ok {
		return
	}
	st, err := h.repo.GlofoxStatus(r.Context(), studioID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, st)
}

type glofoxLoginReq struct {
	BusinessName string `json:"businessName"`
	Email        string `json:"email"`
	Password     string `json:"password"`
	Code         string `json:"code"`
}

// resolveLogin fills any blank field from the studio's saved login, so a
// studio whose session ended only has to type the new code.
func (h *Handler) resolveLogin(r *http.Request, studioID uuid.UUID, req *glofoxLoginReq) {
	if req.BusinessName != "" && req.Email != "" && req.Password != "" {
		return
	}
	if b, e, p, ok := h.repo.StoredGlofoxLogin(r.Context(), studioID); ok {
		if req.BusinessName == "" {
			req.BusinessName = b
		}
		if req.Email == "" {
			req.Email = e
		}
		if req.Password == "" {
			req.Password = p
		}
	}
}

func (h *Handler) glofoxLoginStart(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.glofoxStudioID(w, r)
	if !ok {
		return
	}
	var req glofoxLoginReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	h.resolveLogin(r, studioID, &req)
	if bad := validateGlofoxLogin(req, false); bad != nil {
		httpx.WriteValidationError(w, bad)
		return
	}
	auth := h.repo.GlofoxAuth()
	ns, name, err := auth.LookupNamespace(r.Context(), req.BusinessName)
	if err != nil {
		h.glofoxAuthError(w, err)
		return
	}
	res, err := auth.Login(r.Context(), ns, strings.TrimSpace(req.Email), req.Password)
	if err != nil {
		h.glofoxAuthError(w, err)
		return
	}
	if res.Auth != nil { // account without a login code: connected at once
		res.Auth.Namespace = ns
		h.glofoxSave(w, r, studioID, name, req, res.Auth, false) // signed in without a code
		return
	}
	// Glofox has emailed a code to the account's inbox.
	httpx.JSON(w, http.StatusOK, map[string]any{"codeSent": true, "businessName": name})
}

func (h *Handler) glofoxLoginVerify(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.glofoxStudioID(w, r)
	if !ok {
		return
	}
	var req glofoxLoginReq
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	h.resolveLogin(r, studioID, &req)
	if bad := validateGlofoxLogin(req, true); bad != nil {
		httpx.WriteValidationError(w, bad)
		return
	}
	auth := h.repo.GlofoxAuth()
	ns, name, err := auth.LookupNamespace(r.Context(), req.BusinessName)
	if err != nil {
		h.glofoxAuthError(w, err)
		return
	}
	sess, err := auth.VerifyMFA(r.Context(), ns, strings.TrimSpace(req.Email), req.Password, req.Code)
	if err != nil {
		h.glofoxAuthError(w, err)
		return
	}
	h.glofoxSave(w, r, studioID, name, req, sess, true) // connected with a code
}

func (h *Handler) glofoxSave(w http.ResponseWriter, r *http.Request, studioID uuid.UUID, businessName string, req glofoxLoginReq, sess *glofox.SessionAuth, usesCode bool) {
	if sess.BranchID == "" {
		// Without a branch every data call would 4xx; refuse to save a
		// connection that cannot work rather than report a false success.
		httpx.WriteError(w, http.StatusBadGateway, "glofox_no_branch", "Glofox did not return a location for this login")
		return
	}
	provider, err := h.repo.GetProviderByName(r.Context(), "Glofox")
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	creds := BuildGlofoxSessionCreds(businessName, strings.TrimSpace(req.Email), req.Password, sess, usesCode)
	c := identity.MustClaims(r.Context())
	if _, err := h.repo.CreateConnection(r.Context(), studioID, provider.ID, creds, &c.UserID); err != nil {
		slog.Error("Glofox | could not save login connection", "component", "glofox_session", "studio_id", studioID, "error", err.Error())
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	if h.OnConnected != nil {
		go h.OnConnected(studioID, provider.ID)
	}
	st, _ := h.repo.GlofoxStatus(r.Context(), studioID)
	httpx.JSON(w, http.StatusCreated, map[string]any{"connected": true, "status": st})
}

func (h *Handler) glofoxDisconnect(w http.ResponseWriter, r *http.Request) {
	studioID, ok := h.glofoxStudioID(w, r)
	if !ok {
		return
	}
	provider, err := h.repo.GetProviderByName(r.Context(), "Glofox")
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	if err := h.repo.DisconnectConnection(r.Context(), studioID, provider.ID); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "no Glofox connection")
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func validateGlofoxLogin(req glofoxLoginReq, needCode bool) map[string]string {
	bad := map[string]string{}
	if strings.TrimSpace(req.BusinessName) == "" {
		bad["businessName"] = "required"
	}
	if strings.TrimSpace(req.Email) == "" {
		bad["email"] = "required"
	}
	if req.Password == "" {
		bad["password"] = "required"
	}
	if needCode && strings.TrimSpace(req.Code) == "" {
		bad["code"] = "required"
	}
	if len(bad) == 0 {
		return nil
	}
	return bad
}

// glofoxAuthError maps auth failures to client-safe messages. Nothing from
// Glofox's raw response (which may echo the login) is passed through.
func (h *Handler) glofoxAuthError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, glofox.ErrBusinessNotFound):
		httpx.WriteError(w, http.StatusUnprocessableEntity, "glofox_business_not_found", "No Glofox business with that exact name. Type it as it appears on Glofox's login page.")
	case errors.Is(err, glofox.ErrLoginUnexpected):
		httpx.WriteError(w, http.StatusBadGateway, "glofox_unexpected_reply", "Glofox accepted the login but replied in a way we don't recognise, so nothing was saved. The details were logged — tell support.")
	case errors.Is(err, glofox.ErrInvalidCredentials):
		httpx.WriteError(w, http.StatusUnprocessableEntity, "glofox_invalid_credentials", "Glofox rejected the email, password or code. Check them and try again (a code works once and expires).")
	default:
		slog.Warn("Glofox | login call failed", "component", "glofox_session", "error", err.Error())
		httpx.WriteError(w, http.StatusBadGateway, "glofox_unavailable", "Could not reach Glofox. Try again in a minute.")
	}
}
