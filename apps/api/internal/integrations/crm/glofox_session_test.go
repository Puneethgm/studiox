package crm

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/platform/secrets"
)

func testJWT(exp time.Time) string {
	enc := func(v any) string { b, _ := json.Marshal(v); return base64.RawURLEncoding.EncodeToString(b) }
	return enc(map[string]string{"alg": "none"}) + "." + enc(map[string]int64{"iat": exp.Add(-24 * time.Hour).Unix(), "exp": exp.Unix()}) + ".sig"
}

// sessionTestEnv wires a Repo to the dev DB and a stubbed Glofox auth service.
// It uses a throwaway crm_provider so it never touches the real Glofox rows.
type sessionTestEnv struct {
	repo       *Repo
	pool       *pgxpool.Pool
	connID     uuid.UUID
	providerID uuid.UUID
	studioID   uuid.UUID
	refreshes  *int32
}

func newSessionEnv(t *testing.T, handler func(n int32, w http.ResponseWriter, r *http.Request), tokenExpiresIn time.Duration) *sessionTestEnv {
	t.Helper()
	_ = godotenv.Load("../../../../../.env")
	if os.Getenv("POSTGRES_PORT") == "" {
		t.Skip("Skipping integration test; no DB env vars found")
	}
	dsn := fmt.Sprintf("postgres://%s:%s@%s:%s/%s?sslmode=disable", os.Getenv("POSTGRES_USER"), os.Getenv("POSTGRES_PASSWORD"),
		os.Getenv("POSTGRES_HOST"), os.Getenv("POSTGRES_PORT"), os.Getenv("POSTGRES_DB"))
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(pool.Close)

	var studioID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM studios LIMIT 1`).Scan(&studioID); err != nil {
		t.Skip("no studio in DB")
	}
	cipher, err := secrets.New(os.Getenv("TOKEN_ENCRYPTION_KEY"))
	if err != nil {
		t.Fatalf("cipher: %v", err)
	}
	repo := NewRepo(pool, cipher)

	var calls int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler(atomic.AddInt32(&calls, 1), w, r)
	}))
	t.Cleanup(srv.Close)
	repo.SetGlofoxAuth(glofox.NewAuthClientWithBaseURLs(srv.URL, srv.URL))

	p := &Provider{Name: "zz-session-test-" + uuid.NewString()[:8], BaseURL: "https://example.invalid", AuthType: AuthBearer, AuthFieldDefs: []AuthFieldDef{}, Status: ProviderDraft}
	if err := repo.CreateProvider(ctx, p); err != nil {
		t.Fatalf("create provider: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM crm_connections WHERE crm_provider_id = $1`, p.ID)
		_, _ = pool.Exec(ctx, `DELETE FROM crm_providers WHERE id = $1`, p.ID)
	})

	creds := BuildGlofoxSessionCreds("Test Biz", "a@b.com", "pw", &glofox.SessionAuth{
		SessionTokens: glofox.SessionTokens{Token: testJWT(time.Now().Add(tokenExpiresIn)), RefreshToken: "r0", ExpiresAt: time.Now().Add(tokenExpiresIn)},
		BranchID:      "br1", Namespace: "testns",
	}, true)
	conn, err := repo.CreateConnection(ctx, studioID, p.ID, creds, nil)
	if err != nil {
		t.Fatalf("create connection: %v", err)
	}
	return &sessionTestEnv{repo: repo, pool: pool, connID: conn.ID, providerID: p.ID, studioID: studioID, refreshes: &calls}
}

func (e *sessionTestEnv) creds(t *testing.T) map[string]string {
	t.Helper()
	var enc string
	if err := e.pool.QueryRow(context.Background(), `SELECT credentials_enc FROM crm_connections WHERE id=$1`, e.connID).Scan(&enc); err != nil {
		t.Fatal(err)
	}
	m, err := e.repo.decryptMap(enc)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

// A healthy token is returned as-is with no call to Glofox.
func TestEnsureGlofoxToken_FreshTokenNoRefresh(t *testing.T) {
	env := newSessionEnv(t, func(_ int32, w http.ResponseWriter, _ *http.Request) { t.Error("must not refresh a fresh token") }, 20*time.Hour)
	tok, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute)
	if err != nil || tok == "" {
		t.Fatalf("tok=%q err=%v", tok, err)
	}
}

// An expiring token is renewed, and the ROTATED refresh token is what's saved.
func TestEnsureGlofoxToken_RefreshesAndPersistsRotatedPair(t *testing.T) {
	newTok := testJWT(time.Now().Add(24 * time.Hour))
	env := newSessionEnv(t, func(_ int32, w http.ResponseWriter, r *http.Request) {
		var b map[string]string
		_ = json.NewDecoder(r.Body).Decode(&b)
		if r.URL.Path != "/refresh" || b["refresh_token"] != "r0" {
			t.Errorf("refresh must use the stored refresh token: path=%s body=%v", r.URL.Path, b)
		}
		_, _ = fmt.Fprintf(w, `{"token":%q,"refresh_token":"r1"}`, newTok)
	}, 2*time.Minute) // expires inside the 5-minute window
	tok, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute)
	if err != nil || tok != newTok {
		t.Fatalf("tok match=%v err=%v", tok == newTok, err)
	}
	c := env.creds(t)
	if c[GlofoxCredRefreshToken] != "r1" || c[GlofoxCredToken] != newTok || c[GlofoxCredState] != GlofoxStateActive {
		t.Fatalf("rotated pair not persisted: refresh=%q state=%q", c[GlofoxCredRefreshToken], c[GlofoxCredState])
	}
	if c[GlofoxCredLoginPassword] != "pw" || c[GlofoxCredBranchID] != "br1" {
		t.Fatal("refresh must not lose the saved login or branch")
	}
	// The next call needs no refresh.
	if tok2, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute); err != nil || tok2 != newTok {
		t.Fatalf("second call: %v", err)
	}
	if n := atomic.LoadInt32(env.refreshes); n != 1 {
		t.Fatalf("expected exactly 1 refresh, got %d", n)
	}
}

// The core safety property: many callers at once (keeper + workers + a 401
// retry) must trigger ONE refresh, never two rotations from the same token.
func TestEnsureGlofoxToken_ConcurrentCallersRefreshOnce(t *testing.T) {
	newTok := testJWT(time.Now().Add(24 * time.Hour))
	env := newSessionEnv(t, func(n int32, w http.ResponseWriter, r *http.Request) {
		time.Sleep(150 * time.Millisecond) // widen the race window
		var b map[string]string
		_ = json.NewDecoder(r.Body).Decode(&b)
		if b["refresh_token"] != "r0" {
			// A second refresh using an already-rotated token is exactly the bug.
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = fmt.Fprintf(w, `{"token":%q,"refresh_token":"r1"}`, newTok)
	}, time.Minute)

	var wg sync.WaitGroup
	errs := make(chan error, 12)
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			tok, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute)
			if err == nil && tok != newTok {
				err = errors.New("got a stale token")
			}
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	if n := atomic.LoadInt32(env.refreshes); n != 1 {
		t.Fatalf("12 concurrent callers caused %d refreshes, want exactly 1", n)
	}
	if env.creds(t)[GlofoxCredState] != GlofoxStateActive {
		t.Fatal("session must still be active")
	}
}

// If Glofox already rotated past the token a caller was rejected with, that
// caller gets the newer token and nothing is refreshed again.
func TestEnsureGlofoxToken_RejectedTokenAlreadyRotated(t *testing.T) {
	env := newSessionEnv(t, func(_ int32, w http.ResponseWriter, _ *http.Request) { t.Error("no refresh expected") }, 20*time.Hour)
	stored := env.creds(t)[GlofoxCredToken]
	tok, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "some-older-token", 5*time.Minute)
	if err != nil || tok != stored {
		t.Fatalf("want the already-rotated stored token, err=%v", err)
	}
}

// When Glofox refuses the refresh token the studio is flagged "needs a code",
// workers stop using the session, and the saved login is kept for re-entry.
func TestEnsureGlofoxToken_DeadSessionNeedsCode(t *testing.T) {
	env := newSessionEnv(t, func(_ int32, w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusUnauthorized) }, time.Minute)
	_, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute)
	if !errors.Is(err, ErrGlofoxNeedsCode) {
		t.Fatalf("want ErrGlofoxNeedsCode, got %v", err)
	}
	c := env.creds(t)
	if c[GlofoxCredState] != GlofoxStateNeedsCode || c[GlofoxCredError] == "" {
		t.Fatalf("state not persisted: %q / %q", c[GlofoxCredState], c[GlofoxCredError])
	}
	if c[GlofoxCredLoginPassword] != "pw" || c[GlofoxCredLoginEmail] != "a@b.com" {
		t.Fatal("the saved login must survive so only a code is needed")
	}
	conn := &Connection{ID: env.connID}
	if env.repo.GlofoxClient(conn, c) != nil {
		t.Fatal("a needs_code session must not produce a client")
	}
	// Further calls fail fast without hitting Glofox again.
	before := atomic.LoadInt32(env.refreshes)
	if _, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute); !errors.Is(err, ErrGlofoxNeedsCode) {
		t.Fatalf("got %v", err)
	}
	if atomic.LoadInt32(env.refreshes) != before {
		t.Fatal("a flagged session must not keep calling Glofox")
	}
}

// A Glofox outage must not be mistaken for a dead session.
func TestEnsureGlofoxToken_OutageKeepsSession(t *testing.T) {
	env := newSessionEnv(t, func(_ int32, w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusBadGateway) }, time.Minute)
	_, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute)
	if err == nil || errors.Is(err, ErrGlofoxNeedsCode) {
		t.Fatalf("outage must be a transient error, got %v", err)
	}
	c := env.creds(t)
	if c[GlofoxCredState] != GlofoxStateActive || c[GlofoxCredRefreshToken] != "r0" {
		t.Fatal("a failed attempt must leave the session untouched")
	}
}

// The keeper renews a session inside its window, leaves a healthy one alone,
// and counts a dead one — using the same selection code the real keeper runs.
func TestKeeper_RefreshesOnlyDueSessions(t *testing.T) {
	newTok := testJWT(time.Now().Add(24 * time.Hour))
	due := newSessionEnv(t, func(_ int32, w http.ResponseWriter, _ *http.Request) {
		_, _ = fmt.Fprintf(w, `{"token":%q,"refresh_token":"r1"}`, newTok)
	}, 6*time.Hour) // inside the 12h window
	log := slog.New(slog.NewTextHandler(io.Discard, nil))

	refreshed, needCode, failed := due.repo.refreshDueForProvider(context.Background(), due.providerID, 12*time.Hour, log)
	if refreshed != 1 || needCode != 0 || failed != 0 {
		t.Fatalf("due session: refreshed=%d needCode=%d failed=%d", refreshed, needCode, failed)
	}
	if due.creds(t)[GlofoxCredRefreshToken] != "r1" {
		t.Fatal("keeper must persist the rotated refresh token")
	}
	// Now healthy (24h left): a second cycle must not call Glofox.
	before := atomic.LoadInt32(due.refreshes)
	if r, _, _ := due.repo.refreshDueForProvider(context.Background(), due.providerID, 12*time.Hour, log); r != 0 || atomic.LoadInt32(due.refreshes) != before {
		t.Fatalf("healthy session was refreshed again (refreshed=%d)", r)
	}

	dead := newSessionEnv(t, func(_ int32, w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusUnauthorized) }, 6*time.Hour)
	if r, n, f := dead.repo.refreshDueForProvider(context.Background(), dead.providerID, 12*time.Hour, log); r != 0 || n != 1 || f != 0 {
		t.Fatalf("dead session: refreshed=%d needCode=%d failed=%d", r, n, f)
	}
	// A flagged session is skipped on later cycles (no hammering Glofox).
	if _, n, _ := dead.repo.refreshDueForProvider(context.Background(), dead.providerID, 12*time.Hour, log); n != 0 {
		t.Fatalf("flagged session was retried (needCode=%d)", n)
	}
}

func TestBuildGlofoxSessionCreds_AndDetect(t *testing.T) {
	c := BuildGlofoxSessionCreds("Biz", "e@x.com", "pw", &glofox.SessionAuth{
		SessionTokens: glofox.SessionTokens{Token: "t", RefreshToken: "r", ExpiresAt: time.Unix(1893456000, 0)}, BranchID: "b", Namespace: "ns"}, true)
	if !IsGlofoxSession(c) || c[GlofoxCredBranchID] != "b" || c[GlofoxCredTokenExpires] != "2030-01-01T00:00:00Z" {
		t.Fatalf("creds = %v", c)
	}
	if IsGlofoxSession(map[string]string{"x-api-key": "k"}) {
		t.Fatal("an API-key connection must not look like a session")
	}
}

func TestValidateGlofoxLogin(t *testing.T) {
	if validateGlofoxLogin(glofoxLoginReq{BusinessName: "B", Email: "e", Password: "p"}, false) != nil {
		t.Fatal("complete start request should be valid")
	}
	if bad := validateGlofoxLogin(glofoxLoginReq{BusinessName: "B", Email: "e", Password: "p"}, true); bad["code"] == "" {
		t.Fatal("verify needs a code")
	}
	if bad := validateGlofoxLogin(glofoxLoginReq{}, false); len(bad) != 3 {
		t.Fatalf("empty request should flag 3 fields, got %v", bad)
	}
}

func (e *sessionTestEnv) setCreds(t *testing.T, mutate func(map[string]string)) {
	t.Helper()
	c := e.creds(t)
	mutate(c)
	plain, _ := json.Marshal(c)
	enc, err := e.repo.cipher.Encrypt(string(plain))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.pool.Exec(context.Background(), `UPDATE crm_connections SET credentials_enc=$2 WHERE id=$1`, e.connID, enc); err != nil {
		t.Fatal(err)
	}
}

// A login WITHOUT an emailed code, whose session Glofox ended, signs itself in
// again with the saved password — no human, no "needs a code".
func TestEnsureGlofoxToken_CodelessLoginReSignsInAutomatically(t *testing.T) {
	newTok := testJWT(time.Now().Add(24 * time.Hour))
	var loginCalls int32
	env := newSessionEnv(t, func(_ int32, w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/refresh":
			w.WriteHeader(http.StatusUnauthorized) // session ended
		case "/login":
			atomic.AddInt32(&loginCalls, 1)
			var b map[string]string
			_ = json.NewDecoder(r.Body).Decode(&b)
			if b["login"] != "a@b.com" || b["password"] != "pw" || b["namespace"] != "testns" {
				t.Errorf("re-login must use the saved login: %v", b)
			}
			_, _ = fmt.Fprintf(w, `{"success":true,"has_mfa_enabled":false,"token":%q,"refresh_token":"r9","user":{"User":{"_id":"u","branch_id":"br1","type":"ADMIN"}}}`, newTok)
		}
	}, time.Minute)
	env.setCreds(t, func(m map[string]string) { m[GlofoxCredUsesCode] = "false" })

	tok, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute)
	if err != nil || tok != newTok {
		t.Fatalf("want an automatic re-login, got err=%v", err)
	}
	c := env.creds(t)
	if c[GlofoxCredState] != GlofoxStateActive || c[GlofoxCredRefreshToken] != "r9" || c[GlofoxCredError] != "" {
		t.Fatalf("session not restored: state=%q refresh=%q err=%q", c[GlofoxCredState], c[GlofoxCredRefreshToken], c[GlofoxCredError])
	}
	if atomic.LoadInt32(&loginCalls) != 1 {
		t.Fatalf("expected exactly one login, got %d", loginCalls)
	}
}

// A login that USES a code must never be re-logged-in automatically: that
// would email the studio a code every time the session dies.
func TestEnsureGlofoxToken_CodeLoginNeverAutoReLogsIn(t *testing.T) {
	var loginCalls int32
	env := newSessionEnv(t, func(_ int32, w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/login" {
			atomic.AddInt32(&loginCalls, 1)
		}
		w.WriteHeader(http.StatusUnauthorized)
	}, time.Minute) // newSessionEnv saves usesCode=true
	if _, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute); !errors.Is(err, ErrGlofoxNeedsCode) {
		t.Fatalf("want ErrGlofoxNeedsCode, got %v", err)
	}
	if atomic.LoadInt32(&loginCalls) != 0 {
		t.Fatal("a login that needs a code must not be signed in again automatically (it would email a surprise code)")
	}
}

// A code-less login that Glofox now protects with a code, or whose password was
// changed, ends up "needs attention" with a message saying which.
func TestEnsureGlofoxToken_CodelessReLoginFailuresSayWhy(t *testing.T) {
	cases := map[string]struct{ loginReply, want string }{
		"now asks for a code":  {`{"success":true,"message_code":"MFA_STARTED","has_mfa_enabled":true}`, "asks for a code"},
		"password was changed": {`{"success":false,"message_code":"INVALID_CREDENTIALS"}`, "saved password"},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			env := newSessionEnv(t, func(_ int32, w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/login" {
					_, _ = w.Write([]byte(c.loginReply))
					return
				}
				w.WriteHeader(http.StatusUnauthorized)
			}, time.Minute)
			env.setCreds(t, func(m map[string]string) { m[GlofoxCredUsesCode] = "false" })
			if _, err := env.repo.EnsureGlofoxToken(context.Background(), env.connID, "", 5*time.Minute); !errors.Is(err, ErrGlofoxNeedsCode) {
				t.Fatalf("got %v", err)
			}
			got := env.creds(t)
			if got[GlofoxCredState] != GlofoxStateNeedsCode || !strings.Contains(got[GlofoxCredError], c.want) {
				t.Fatalf("state=%q message=%q, want a message containing %q", got[GlofoxCredState], got[GlofoxCredError], c.want)
			}
		})
	}
}
