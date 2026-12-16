package glofox

// Login-based ("session") access to Glofox — for studios that cannot or will
// not hand over an API key. It speaks the same HTTP calls Glofox's own web
// dashboard makes (login → emailed one-time code → 24h token + rotating
// refresh token), so a studio connects with just its business name, login
// email, password and the emailed code, and nothing else.
//
// Everything here is plain HTTP — no browser. See docs on Client for how a
// session-mode Client authenticates, and internal/integrations/crm
// (glofox_session.go) for how the token pair is persisted and kept fresh.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
)

const (
	// DefaultAuthBaseURL hosts login / mfa-authenticate / refresh.
	DefaultAuthBaseURL = "https://auth.glofox.com"
	// DefaultDashboardBaseURL hosts the data API the dashboard itself uses
	// (same /2.x paths as the public API, authenticated by the login token).
	DefaultDashboardBaseURL = "https://app.glofox.com"
)

var (
	// ErrBusinessNotFound: no Glofox business with that exact name.
	ErrBusinessNotFound = errors.New("glofox: business not found")
	// ErrInvalidCredentials: Glofox rejected the email/password or the code.
	ErrInvalidCredentials = errors.New("glofox: invalid credentials or code")
	// ErrSessionInvalid: the refresh token (or token) is no longer accepted;
	// only a fresh login + emailed code recovers it.
	ErrSessionInvalid = errors.New("glofox: session expired, a new login code is required")
)

// SessionTokens is the live token pair. RefreshToken rotates on every
// refresh: the previous value must be discarded and the new one persisted.
type SessionTokens struct {
	Token        string
	RefreshToken string
	ExpiresAt    time.Time
}

// SessionAuth is the result of a completed login (after the code).
type SessionAuth struct {
	SessionTokens
	BranchID  string
	UserID    string
	UserType  string
	Namespace string
}

// LoginResult is the outcome of the first login step.
type LoginResult struct {
	// MFARequired is true when Glofox emailed a one-time code and the caller
	// must complete the login with VerifyMFA.
	MFARequired bool
	// Auth is set only when the account has no MFA and login finished at once.
	Auth *SessionAuth
}

// AuthClient talks to Glofox's auth service. Safe for concurrent use.
type AuthClient struct {
	authBase string
	appBase  string
	http     *http.Client
}

func NewAuthClient() *AuthClient {
	return NewAuthClientWithBaseURLs(DefaultAuthBaseURL, DefaultDashboardBaseURL)
}

// NewAuthClientWithBaseURLs points the client at stubs in tests.
func NewAuthClientWithBaseURLs(authBase, appBase string) *AuthClient {
	return &AuthClient{
		authBase: strings.TrimRight(authBase, "/"),
		appBase:  strings.TrimRight(appBase, "/"),
		http:     &http.Client{Timeout: 20 * time.Second},
	}
}

// LookupNamespace resolves a business name (as typed on Glofox's own login
// page) to its namespace, using the same public, unauthenticated list that
// page's business search uses. The match is exact, ignoring case/spacing —
// a near-miss returns ErrBusinessNotFound so a typo never silently logs the
// studio into a different business.
func (a *AuthClient) LookupNamespace(ctx context.Context, businessName string) (namespace, name string, err error) {
	want := strings.ToLower(strings.TrimSpace(businessName))
	if want == "" {
		return "", "", ErrBusinessNotFound
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.appBase+"/clients/list_clients/_glofox/visible", nil)
	if err != nil {
		return "", "", fmt.Errorf("build request: %w", err)
	}
	req.Header.Set("x-glofox-source", "dashboard")
	body, status, err := a.do(req)
	if err != nil {
		return "", "", err
	}
	if status != http.StatusOK {
		return "", "", fmt.Errorf("glofox business list: HTTP %d", status)
	}
	var parsed struct {
		Clients []json.RawMessage `json:"clients"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", "", fmt.Errorf("decode business list: %w", err)
	}
	for _, raw := range parsed.Clients {
		// Entries are either {"Client": {...}} or the bare object.
		var wrapped struct {
			Client *struct {
				Name      string `json:"name"`
				Namespace string `json:"namespace"`
			} `json:"Client"`
			Name      string `json:"name"`
			Namespace string `json:"namespace"`
		}
		if json.Unmarshal(raw, &wrapped) != nil {
			continue
		}
		n, ns := wrapped.Name, wrapped.Namespace
		if wrapped.Client != nil {
			n, ns = wrapped.Client.Name, wrapped.Client.Namespace
		}
		if ns != "" && strings.ToLower(strings.TrimSpace(n)) == want {
			return ns, strings.TrimSpace(n), nil
		}
	}
	return "", "", ErrBusinessNotFound
}

// ErrLoginUnexpected: Glofox accepted the login but answered in a shape we do
// not recognise (neither a token nor "a code was emailed"). Nothing is saved
// and no code is claimed to have been sent.
var ErrLoginUnexpected = errors.New("glofox: login succeeded but the reply was not recognised")

// Login is step 1: it checks the email/password. For accounts with a login
// code it makes Glofox email one (MFARequired); for accounts without, Glofox
// signs in straight away and the token pair is returned in Auth.
func (a *AuthClient) Login(ctx context.Context, namespace, email, password string) (*LoginResult, error) {
	raw, status, err := a.postJSON(ctx, a.authBase+"/login", map[string]string{
		"namespace": namespace, "login": email, "password": password,
	}, "")
	if err != nil {
		return nil, err
	}
	var resp struct {
		Success     bool   `json:"success"`
		MessageCode string `json:"message_code"`
		HasMFA      bool   `json:"has_mfa_enabled"`
		Token       string `json:"token"`
	}
	_ = json.Unmarshal(raw, &resp)

	// Diagnostics only: HTTP status, flags and field NAMES — never a token,
	// password or any value from the reply.
	var fields map[string]json.RawMessage
	_ = json.Unmarshal(raw, &fields)
	names := make([]string, 0, len(fields))
	for k := range fields {
		names = append(names, k)
	}
	sort.Strings(names)
	slog.Info("Glofox | login response", "component", "glofox_session", "http_status", status,
		"success", resp.Success, "message_code", resp.MessageCode, "has_mfa_enabled", resp.HasMFA,
		"token_present", resp.Token != "", "fields", strings.Join(names, ","))

	switch {
	case status >= 500:
		return nil, fmt.Errorf("glofox login: HTTP %d", status)
	case resp.Token != "":
		auth, perr := parseSessionAuth(raw, namespace)
		if perr != nil || auth.Token == "" {
			return nil, ErrLoginUnexpected
		}
		return &LoginResult{Auth: auth}, nil
	case resp.HasMFA && (resp.Success || resp.MessageCode == "MFA_STARTED"):
		return &LoginResult{MFARequired: true}, nil
	case resp.Success:
		return nil, ErrLoginUnexpected
	default:
		return nil, ErrInvalidCredentials
	}
}

// VerifyMFA is step 2: it exchanges the emailed code for the token pair.
func (a *AuthClient) VerifyMFA(ctx context.Context, namespace, email, password, code string) (*SessionAuth, error) {
	raw, status, err := a.postJSON(ctx, a.authBase+"/mfa-authenticate", map[string]string{
		"namespace": namespace, "login": email, "password": password, "mfa_code": strings.TrimSpace(code),
	}, "")
	if err != nil {
		return nil, err
	}
	if status >= 500 {
		return nil, fmt.Errorf("glofox mfa-authenticate: HTTP %d", status)
	}
	auth, perr := parseSessionAuth(raw, namespace)
	if status != http.StatusOK || perr != nil || auth.Token == "" {
		return nil, ErrInvalidCredentials
	}
	return auth, nil
}

// Refresh trades the refresh token for a new token pair — the call the
// dashboard itself makes (POST /refresh with the current token as Bearer).
// 4xx means the pair is dead (ErrSessionInvalid); anything else is treated as
// transient and returned as a plain error so the caller retries later without
// discarding a still-valid session.
func (a *AuthClient) Refresh(ctx context.Context, cur SessionTokens) (*SessionTokens, error) {
	raw, status, err := a.postJSON(ctx, a.authBase+"/refresh", map[string]string{"refresh_token": cur.RefreshToken}, cur.Token)
	if err != nil {
		return nil, err
	}
	if status == http.StatusBadRequest || status == http.StatusUnauthorized || status == http.StatusForbidden {
		return nil, ErrSessionInvalid
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("glofox refresh: HTTP %d", status)
	}
	var resp struct {
		Token        string `json:"token"`
		RefreshToken string `json:"refresh_token"`
	}
	if err := json.Unmarshal(raw, &resp); err != nil || resp.Token == "" {
		return nil, ErrSessionInvalid
	}
	if resp.RefreshToken == "" {
		// Never drop the only refresh token we have.
		resp.RefreshToken = cur.RefreshToken
	}
	return &SessionTokens{Token: resp.Token, RefreshToken: resp.RefreshToken, ExpiresAt: tokenExpiry(resp.Token)}, nil
}

func (a *AuthClient) postJSON(ctx context.Context, u string, body any, bearer string) ([]byte, int, error) {
	b, err := json.Marshal(body)
	if err != nil {
		return nil, 0, fmt.Errorf("marshal: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, bytes.NewReader(b))
	if err != nil {
		return nil, 0, fmt.Errorf("build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-glofox-source", "dashboard")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	return a.do(req)
}

func (a *AuthClient) do(req *http.Request) ([]byte, int, error) {
	resp, err := a.http.Do(req)
	if err != nil {
		// Strip the URL from the error: it can carry nothing secret today,
		// but never log more than needed about an auth call.
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return nil, 0, fmt.Errorf("glofox auth request: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	return raw, resp.StatusCode, nil
}

func parseSessionAuth(raw []byte, namespace string) (*SessionAuth, error) {
	var resp struct {
		Token        string `json:"token"`
		RefreshToken string `json:"refresh_token"`
		User         struct {
			User *struct {
				ID       string `json:"_id"`
				BranchID string `json:"branch_id"`
				Type     string `json:"type"`
			} `json:"User"`
			// Some responses return the user object un-wrapped.
			ID       string `json:"_id"`
			BranchID string `json:"branch_id"`
			Type     string `json:"type"`
		} `json:"user"`
	}
	if err := json.Unmarshal(raw, &resp); err != nil {
		return nil, fmt.Errorf("decode auth response: %w", err)
	}
	a := &SessionAuth{
		SessionTokens: SessionTokens{Token: resp.Token, RefreshToken: resp.RefreshToken, ExpiresAt: tokenExpiry(resp.Token)},
		BranchID:      resp.User.BranchID,
		UserID:        resp.User.ID,
		UserType:      resp.User.Type,
		Namespace:     namespace,
	}
	if u := resp.User.User; u != nil {
		a.BranchID, a.UserID, a.UserType = u.BranchID, u.ID, u.Type
	}
	return a, nil
}

// tokenExpiry reads the JWT "exp" claim. A token we can't parse is treated as
// valid for a conservative 23h rather than refreshed in a tight loop.
func tokenExpiry(token string) time.Time {
	parts := strings.Split(token, ".")
	if len(parts) == 3 {
		if payload, err := base64.RawURLEncoding.DecodeString(parts[1]); err == nil {
			var c struct {
				Exp int64 `json:"exp"`
			}
			if json.Unmarshal(payload, &c) == nil && c.Exp > 0 {
				return time.Unix(c.Exp, 0)
			}
		}
	}
	return time.Now().Add(23 * time.Hour)
}

// ---------------------------------------------------------------------------
// Session-mode Client
// ---------------------------------------------------------------------------

// TokenSource hands a session-mode Client its current bearer token. Pass the
// token that was just rejected (or "") as rejected: if the stored token
// already differs, another worker refreshed in the meantime and that newer
// token is returned without rotating again.
type TokenSource interface {
	Token(ctx context.Context, rejected string) (string, error)
}

// NewWithSession returns a Client authenticating as a logged-in dashboard
// user. Every existing Client method (CreateLead, ListBookings, GetMember …)
// works unchanged — same /2.x paths, different credentials. Returns nil when
// the token source or branch is missing.
func NewWithSession(ts TokenSource, branchID string) *Client {
	if ts == nil || branchID == "" {
		return nil
	}
	return &Client{
		branchID: branchID,
		baseURL:  DefaultDashboardBaseURL,
		tokens:   ts,
		http:     &http.Client{Timeout: 15 * time.Second, Transport: &sessionTransport{ts: ts, base: http.DefaultTransport}},
	}
}

// NewWithSessionBaseURL is NewWithSession against a stub, for tests.
func NewWithSessionBaseURL(ts TokenSource, branchID, baseURL string) *Client {
	c := NewWithSession(ts, branchID)
	if c != nil {
		c.baseURL = baseURL
	}
	return c
}

// sessionTransport attaches the bearer token and, when Glofox rejects it,
// fetches a fresh token once and replays the request — so a token that died
// between the keeper's refreshes never fails a lead write or a poll.
//
// Glofox does NOT reliably answer a dead token with HTTP 401: measured against
// the live service, a malformed token gets 400 and an expired/invalid-signature
// one gets HTTP 200 with {"success":false,"message":"Signature is invalid."}.
// So a rejection is recognised by status 401/403 OR by a small
// {"success":false} body whose message is about the token itself.
type sessionTransport struct {
	ts   TokenSource
	base http.RoundTripper
}

// tokenRejection matches Glofox's messages for a bad/expired/forged token.
// Deliberately narrow: ordinary business errors (validation, "contact source
// not allowed", …) must never trigger a refresh, since each refresh rotates
// the refresh token.
var tokenRejection = regexp.MustCompile(`(?i)jwt|signature is invalid|token (is )?(expired|invalid)|expired token|invalid token|unauthori[sz]ed`)

// authRejected reports whether resp is Glofox refusing our token. It never
// consumes resp's body: small bodies it inspects are restored for the caller.
func authRejected(resp *http.Response) bool {
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return true
	}
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusBadRequest {
		return false
	}
	// Auth failures are tiny; never buffer a big data response just to look.
	// Peek at the first 2KB without relying on Content-Length (Go drops it
	// when it transparently un-gzips) and hand the whole body back untouched.
	if resp.ContentLength > 2048 {
		return false
	}
	peek, err := io.ReadAll(io.LimitReader(resp.Body, 2049))
	resp.Body = &peekedBody{Reader: io.MultiReader(bytes.NewReader(peek), resp.Body), closer: resp.Body}
	if err != nil || len(peek) > 2048 {
		return false
	}
	raw := peek
	var b struct {
		Success *bool  `json:"success"`
		Message string `json:"message"`
		Code    string `json:"message_code"`
	}
	if json.Unmarshal(raw, &b) != nil || b.Success == nil || *b.Success {
		return false
	}
	return tokenRejection.MatchString(b.Message) || tokenRejection.MatchString(b.Code)
}

// peekedBody replays bytes already read from a response, then the rest of it.
type peekedBody struct {
	io.Reader
	closer io.Closer
}

func (p *peekedBody) Close() error { return p.closer.Close() }

func (t *sessionTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	token, err := t.ts.Token(req.Context(), "")
	if err != nil {
		return nil, err
	}
	resp, err := t.send(req, token)
	if err != nil || !authRejected(resp) {
		return resp, err
	}
	// Replay needs a re-readable body; every Client request is built from a
	// bytes.Reader or has none, so GetBody is always available.
	if req.Body != nil && req.GetBody == nil {
		return resp, nil
	}
	fresh, terr := t.ts.Token(req.Context(), token)
	if terr != nil {
		return resp, nil // surface the original rejection to the caller
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	return t.send(req, fresh)
}

func (t *sessionTransport) send(req *http.Request, token string) (*http.Response, error) {
	r := req.Clone(req.Context())
	if req.GetBody != nil {
		body, err := req.GetBody()
		if err != nil {
			return nil, err
		}
		r.Body = body
	}
	r.Header.Set("Authorization", "Bearer "+token)
	r.Header.Set("x-glofox-source", "dashboard")
	return t.base.RoundTrip(r)
}
