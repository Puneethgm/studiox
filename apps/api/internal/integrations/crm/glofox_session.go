package crm

// Login-based Glofox connections: a studio connects with its Glofox business
// name, login email, password and the emailed one-time code instead of an API
// key. The session (password, 24h token, rotating refresh token) lives in the
// same encrypted crm_connections.credentials_enc blob as an API-key
// connection, distinguished by credential auth_mode = "session" — so the
// list/disconnect/RLS plumbing is shared and no new table is needed.
//
// Refresh tokens ROTATE (each refresh returns a new one and the old one must
// not be reused), so all refreshing goes through EnsureGlofoxToken, which
// holds a row lock on the connection while it refreshes and writes back —
// the keeper, a worker and a request-time 401 retry can therefore never race
// each other into losing the pair.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/platform/leaderlock"
)

// Credential keys for a session-mode Glofox connection. x-glofox-branch-id is
// shared with API-key connections so branch-reading code needn't care.
const (
	GlofoxCredAuthMode      = "auth_mode"
	GlofoxAuthModeSession   = "session"
	GlofoxCredNamespace     = "namespace"
	GlofoxCredBusinessName  = "business_name"
	GlofoxCredLoginEmail    = "login_email"
	GlofoxCredLoginPassword = "login_password"
	GlofoxCredToken         = "token"
	GlofoxCredRefreshToken  = "refresh_token"
	GlofoxCredTokenExpires  = "token_expires_at"
	GlofoxCredBranchID      = "x-glofox-branch-id"
	GlofoxCredState         = "session_state"
	GlofoxCredError         = "session_error"
	GlofoxCredRefreshedAt   = "session_refreshed_at"
	// GlofoxCredUsesCode records whether this login needed an emailed code when
	// it was connected ("true"/"false"). A login WITHOUT a code can be re-signed-in
	// automatically with the saved password; one WITH a code never is (that would
	// email the studio a surprise code every time).
	GlofoxCredUsesCode = "login_uses_code"

	GlofoxStateActive    = "active"
	GlofoxStateNeedsCode = "needs_code"
)

// ErrGlofoxNeedsCode: the stored session is dead; only a fresh login code
// recovers it. Workers skip such a connection until the studio re-verifies.
var ErrGlofoxNeedsCode = errors.New("glofox session needs a new login code")

// IsGlofoxSession reports whether creds describe a login-based connection.
func IsGlofoxSession(creds map[string]string) bool {
	return creds[GlofoxCredAuthMode] == GlofoxAuthModeSession
}

// SetGlofoxAuth overrides the Glofox auth client (tests point it at a stub).
func (r *Repo) SetGlofoxAuth(a *glofox.AuthClient) { r.glofoxAuth = a }

// BuildGlofoxSessionCreds assembles the credential map saved for a freshly
// verified login.
func BuildGlofoxSessionCreds(businessName, email, password string, auth *glofox.SessionAuth, usesCode bool) map[string]string {
	return map[string]string{
		GlofoxCredUsesCode:      fmt.Sprint(usesCode),
		GlofoxCredAuthMode:      GlofoxAuthModeSession,
		GlofoxCredNamespace:     auth.Namespace,
		GlofoxCredBusinessName:  businessName,
		GlofoxCredLoginEmail:    email,
		GlofoxCredLoginPassword: password,
		GlofoxCredToken:         auth.Token,
		GlofoxCredRefreshToken:  auth.RefreshToken,
		GlofoxCredTokenExpires:  auth.ExpiresAt.UTC().Format(time.RFC3339),
		GlofoxCredBranchID:      auth.BranchID,
		GlofoxCredState:         GlofoxStateActive,
		GlofoxCredRefreshedAt:   time.Now().UTC().Format(time.RFC3339),
	}
}

// GlofoxClient builds the Glofox client for one connection: an API-key client
// for key connections, a self-refreshing session client for login ones. It
// returns nil when the connection is unusable (missing fields, or a session
// awaiting a new code) so every caller's existing nil-check applies.
func (r *Repo) GlofoxClient(conn *Connection, creds map[string]string) *glofox.Client {
	if !IsGlofoxSession(creds) {
		return glofox.New(creds["x-api-key"], creds["x-glofox-api-token"], creds["x-glofox-branch-id"])
	}
	if creds[GlofoxCredState] == GlofoxStateNeedsCode {
		return nil
	}
	return glofox.NewWithSession(&glofoxTokenSource{repo: r, connID: conn.ID}, creds[GlofoxCredBranchID])
}

type glofoxTokenSource struct {
	repo   *Repo
	connID uuid.UUID
}

func (s *glofoxTokenSource) Token(ctx context.Context, rejected string) (string, error) {
	return s.repo.EnsureGlofoxToken(ctx, s.connID, rejected, 5*time.Minute)
}

// EnsureGlofoxToken returns a valid bearer token for a session connection,
// refreshing under a row lock when the stored one expires within minRemaining
// or was just rejected by Glofox (rejected = that token; "" if none). If
// someone else already rotated past the rejected token, their newer one is
// returned without refreshing again.
func (r *Repo) EnsureGlofoxToken(ctx context.Context, connID uuid.UUID, rejected string, minRemaining time.Duration) (string, error) {
	// Fast path, no lock: a still-valid token that Glofox hasn't rejected is
	// returned from a plain read. Only a real renewal takes the row lock below,
	// so ordinary calls never queue behind each other (or behind a refresh).
	if tok, ok := r.freshGlofoxToken(ctx, connID, rejected, minRemaining); ok {
		return tok, nil
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var enc string
	err = tx.QueryRow(ctx, `SELECT credentials_enc FROM crm_connections WHERE id = $1 AND status = 'active' FOR UPDATE`, connID).Scan(&enc)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrNotFound
		}
		return "", fmt.Errorf("lock connection: %w", err)
	}
	creds, err := r.decryptMap(enc)
	if err != nil {
		return "", err
	}
	if !IsGlofoxSession(creds) {
		return "", fmt.Errorf("connection %s is not a glofox login session", connID)
	}
	if creds[GlofoxCredState] == GlofoxStateNeedsCode {
		return "", ErrGlofoxNeedsCode
	}

	exp, _ := time.Parse(time.RFC3339, creds[GlofoxCredTokenExpires])
	stillGood := creds[GlofoxCredToken] != "" && time.Until(exp) > minRemaining
	if rejected != "" && creds[GlofoxCredToken] == rejected {
		stillGood = false // Glofox refused exactly this token: refresh now.
	}
	if stillGood {
		return creds[GlofoxCredToken], nil
	}

	cur := glofox.SessionTokens{Token: creds[GlofoxCredToken], RefreshToken: creds[GlofoxCredRefreshToken]}
	next, rerr := r.glofoxAuth.Refresh(ctx, cur)
	switch {
	case rerr == nil:
		creds[GlofoxCredToken] = next.Token
		creds[GlofoxCredRefreshToken] = next.RefreshToken
		creds[GlofoxCredTokenExpires] = next.ExpiresAt.UTC().Format(time.RFC3339)
		creds[GlofoxCredRefreshedAt] = time.Now().UTC().Format(time.RFC3339)
		creds[GlofoxCredState] = GlofoxStateActive
		delete(creds, GlofoxCredError)
		if err := r.saveCredsTx(ctx, tx, connID, creds); err != nil {
			// The rotated pair exists only in memory now; failing loudly is
			// the best we can do — the old refresh token may already be void.
			slog.Error("Glofox | refreshed session but could not persist it — studio may need a new login code",
				"component", "glofox_session", "connection_id", connID, "error", err.Error())
			return "", err
		}
		if err := tx.Commit(ctx); err != nil {
			return "", fmt.Errorf("commit refreshed session: %w", err)
		}
		return next.Token, nil
	case errors.Is(rerr, glofox.ErrSessionInvalid):
		reason := "Glofox no longer accepts this login session. Enter a new code to reconnect."
		// A login that needs no code can simply be signed in again with the
		// saved password — no human, no surprise email. (A login WITH a code is
		// never re-logged-in here: that would email the studio a code each time.)
		if creds[GlofoxCredUsesCode] == "false" && creds[GlofoxCredLoginPassword] != "" && creds[GlofoxCredNamespace] != "" {
			res, lerr := r.glofoxAuth.Login(ctx, creds[GlofoxCredNamespace], creds[GlofoxCredLoginEmail], creds[GlofoxCredLoginPassword])
			switch {
			case lerr == nil && res.Auth != nil:
				creds[GlofoxCredToken] = res.Auth.Token
				creds[GlofoxCredRefreshToken] = res.Auth.RefreshToken
				creds[GlofoxCredTokenExpires] = res.Auth.ExpiresAt.UTC().Format(time.RFC3339)
				creds[GlofoxCredRefreshedAt] = time.Now().UTC().Format(time.RFC3339)
				creds[GlofoxCredState] = GlofoxStateActive
				delete(creds, GlofoxCredError)
				if err := r.saveCredsTx(ctx, tx, connID, creds); err != nil {
					return "", err
				}
				if err := tx.Commit(ctx); err != nil {
					return "", fmt.Errorf("commit re-login: %w", err)
				}
				slog.Info("Glofox | session ended, signed in again with the saved password", "component", "glofox_session", "connection_id", connID)
				return res.Auth.Token, nil
			case lerr == nil && res.MFARequired:
				reason = "This Glofox login now asks for a code. Enter the new code to reconnect."
			case errors.Is(lerr, glofox.ErrInvalidCredentials):
				reason = "Glofox rejected the saved password (was it changed?). Enter the current password to reconnect."
			case lerr != nil && !errors.Is(lerr, glofox.ErrLoginUnexpected):
				return "", lerr // Glofox unreachable: transient, keep the session and retry later
			}
		}
		creds[GlofoxCredState] = GlofoxStateNeedsCode
		creds[GlofoxCredError] = reason
		if err := r.saveCredsTx(ctx, tx, connID, creds); err == nil {
			_ = tx.Commit(ctx)
		}
		slog.Warn("Glofox | session no longer valid, studio must reconnect",
			"component", "glofox_session", "connection_id", connID)
		return "", ErrGlofoxNeedsCode
	default:
		return "", rerr // transient: keep the session, retry later
	}
}

func (r *Repo) decryptMap(enc string) (map[string]string, error) {
	plain, err := r.cipher.Decrypt(enc)
	if err != nil {
		return nil, fmt.Errorf("decrypt credentials: %w", err)
	}
	var out map[string]string
	if err := json.Unmarshal([]byte(plain), &out); err != nil {
		return nil, fmt.Errorf("unmarshal credentials: %w", err)
	}
	return out, nil
}

func (r *Repo) saveCredsTx(ctx context.Context, tx pgx.Tx, connID uuid.UUID, creds map[string]string) error {
	plain, err := json.Marshal(creds)
	if err != nil {
		return fmt.Errorf("marshal credentials: %w", err)
	}
	enc, err := r.cipher.Encrypt(string(plain))
	if err != nil {
		return fmt.Errorf("encrypt credentials: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE crm_connections SET credentials_enc = $2, updated_at = now() WHERE id = $1`, connID, enc); err != nil {
		return fmt.Errorf("save credentials: %w", err)
	}
	return nil
}

// GlofoxSessionStatus is the secret-free view shown in the studio's settings.
type GlofoxSessionStatus struct {
	Connected       bool       `json:"connected"`
	Mode            string     `json:"mode"`  // "session" | "api_key" | ""
	State           string     `json:"state"` // "active" | "needs_code"
	BusinessName    string     `json:"businessName,omitempty"`
	LoginEmail      string     `json:"loginEmail,omitempty"`
	TokenExpiresAt  *time.Time `json:"tokenExpiresAt,omitempty"`
	LastRefreshedAt *time.Time `json:"lastRefreshedAt,omitempty"`
	LastError       string     `json:"lastError,omitempty"`
}

// GlofoxStatus reports the studio's Glofox connection without secrets.
func (r *Repo) GlofoxStatus(ctx context.Context, studioID uuid.UUID) (*GlofoxSessionStatus, error) {
	p, err := r.GetProviderByName(ctx, "Glofox")
	if err != nil {
		return nil, err
	}
	conn, err := r.GetActiveConnection(ctx, studioID, p.ID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return &GlofoxSessionStatus{}, nil
		}
		return nil, err
	}
	creds, err := r.DecryptCredentials(conn)
	if err != nil {
		return nil, err
	}
	st := &GlofoxSessionStatus{Connected: true, Mode: "api_key", State: GlofoxStateActive}
	if IsGlofoxSession(creds) {
		st.Mode = "session"
		st.State = creds[GlofoxCredState]
		if st.State == "" {
			st.State = GlofoxStateActive
		}
		st.BusinessName = creds[GlofoxCredBusinessName]
		st.LoginEmail = creds[GlofoxCredLoginEmail]
		st.LastError = creds[GlofoxCredError]
		if t, e := time.Parse(time.RFC3339, creds[GlofoxCredTokenExpires]); e == nil {
			st.TokenExpiresAt = &t
		}
		if t, e := time.Parse(time.RFC3339, creds[GlofoxCredRefreshedAt]); e == nil {
			st.LastRefreshedAt = &t
		}
	}
	return st, nil
}

// StoredGlofoxLogin returns the saved business/email/password of a studio's
// session connection, so a "needs a new code" studio only has to type the
// code. ok is false when the studio has no session connection.
func (r *Repo) StoredGlofoxLogin(ctx context.Context, studioID uuid.UUID) (business, email, password string, ok bool) {
	p, err := r.GetProviderByName(ctx, "Glofox")
	if err != nil {
		return "", "", "", false
	}
	conn, err := r.GetActiveConnection(ctx, studioID, p.ID)
	if err != nil {
		return "", "", "", false
	}
	creds, err := r.DecryptCredentials(conn)
	if err != nil || !IsGlofoxSession(creds) {
		return "", "", "", false
	}
	return creds[GlofoxCredBusinessName], creds[GlofoxCredLoginEmail], creds[GlofoxCredLoginPassword], true
}

// GlofoxAuth exposes the auth client to the HTTP handler.
func (r *Repo) GlofoxAuth() *glofox.AuthClient { return r.glofoxAuth }

// RefreshDueGlofoxSessions renews every active session connection whose token
// expires within `within`, returning how many were refreshed / need a code /
// failed transiently. Called by the keeper; safe to call at any time.
func (r *Repo) RefreshDueGlofoxSessions(ctx context.Context, within time.Duration, log *slog.Logger) (refreshed, needCode, failed int) {
	p, err := r.GetProviderByName(ctx, "Glofox")
	if err != nil {
		log.Warn("Glofox | session keeper — provider lookup failed", "component", "glofox_session", "error", err.Error())
		return 0, 0, 1
	}
	return r.refreshDueForProvider(ctx, p.ID, within, log)
}

func (r *Repo) refreshDueForProvider(ctx context.Context, providerID uuid.UUID, within time.Duration, log *slog.Logger) (refreshed, needCode, failed int) {
	conns, err := r.ListActiveConnectionsByProvider(ctx, providerID)
	if err != nil {
		log.Warn("Glofox | session keeper — list failed", "component", "glofox_session", "error", err.Error())
		return 0, 0, 1
	}
	for i := range conns {
		creds, err := r.DecryptCredentials(&conns[i])
		if err != nil || !IsGlofoxSession(creds) || creds[GlofoxCredState] == GlofoxStateNeedsCode {
			continue
		}
		exp, _ := time.Parse(time.RFC3339, creds[GlofoxCredTokenExpires])
		if time.Until(exp) > within {
			continue
		}
		// minRemaining == within forces the refresh the check above decided on.
		_, err = r.EnsureGlofoxToken(ctx, conns[i].ID, "", within)
		switch {
		case err == nil:
			refreshed++
		case errors.Is(err, ErrGlofoxNeedsCode):
			needCode++
		default:
			failed++
			log.Warn("Glofox | session keeper — refresh failed, will retry",
				"component", "glofox_session", "studio_id", conns[i].StudioID, "error", err.Error())
		}
	}
	return refreshed, needCode, failed
}

// GlofoxSessionKeeper keeps every studio's login session alive by renewing
// tokens well before the 24h expiry, so no studio is asked for a new code
// unless Glofox itself ends the session.
type GlofoxSessionKeeper struct {
	repo    *Repo
	log     *slog.Logger
	elector *leaderlock.Elector
}

const (
	keeperInterval = 30 * time.Minute
	// Renew when under 12h remain: a healthy session is refreshed about twice
	// a day and a missed cycle or two still leaves hours of headroom.
	keeperRenewWithin = 12 * time.Hour
)

func NewGlofoxSessionKeeper(repo *Repo, log *slog.Logger, elector *leaderlock.Elector) *GlofoxSessionKeeper {
	return &GlofoxSessionKeeper{repo: repo, log: log, elector: elector}
}

func (k *GlofoxSessionKeeper) Run(ctx context.Context) {
	k.log.Info("Glofox | Session keeper started", "component", "glofox_session", "interval", keeperInterval)
	k.tick(ctx)
	t := time.NewTicker(keeperInterval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			k.tick(ctx)
		}
	}
}

func (k *GlofoxSessionKeeper) tick(ctx context.Context) {
	if k.elector != nil && !k.elector.Elected(ctx, "glofox_session_keeper") {
		return
	}
	tctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	refreshed, needCode, failed := k.repo.RefreshDueGlofoxSessions(tctx, keeperRenewWithin, k.log)
	if refreshed+needCode+failed > 0 {
		k.log.Info("Glofox | Session keeper cycle", "component", "glofox_session",
			"refreshed", refreshed, "needs_code", needCode, "failed", failed)
	}
}

// freshGlofoxToken reads the stored token without locking. ok is true only when
// the connection is an active session, not waiting for a code, holds a token that
// is not the one just rejected, and that token has more than minRemaining left.
func (r *Repo) freshGlofoxToken(ctx context.Context, connID uuid.UUID, rejected string, minRemaining time.Duration) (string, bool) {
	var enc string
	if err := r.pool.QueryRow(ctx, `SELECT credentials_enc FROM crm_connections WHERE id = $1 AND status = 'active'`, connID).Scan(&enc); err != nil {
		return "", false
	}
	c, err := r.decryptMap(enc)
	if err != nil || !IsGlofoxSession(c) || c[GlofoxCredState] == GlofoxStateNeedsCode || c[GlofoxCredToken] == "" {
		return "", false
	}
	if rejected != "" && c[GlofoxCredToken] == rejected {
		return "", false // Glofox refused exactly this token: it must be refreshed
	}
	exp, _ := time.Parse(time.RFC3339, c[GlofoxCredTokenExpires])
	if time.Until(exp) <= minRemaining {
		return "", false
	}
	return c[GlofoxCredToken], true
}
