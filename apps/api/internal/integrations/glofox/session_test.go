package glofox

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeJWT builds an unsigned token whose exp claim is exp (what tokenExpiry reads).
func fakeJWT(exp time.Time) string {
	enc := func(v any) string { b, _ := json.Marshal(v); return base64.RawURLEncoding.EncodeToString(b) }
	return enc(map[string]string{"alg": "none"}) + "." + enc(map[string]int64{"iat": exp.Add(-24 * time.Hour).Unix(), "exp": exp.Unix()}) + ".sig"
}

func TestLookupNamespace(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/clients/list_clients/_glofox/visible" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		_, _ = w.Write([]byte(`{"success":true,"clients":[
			{"Client":{"name":"BFT HQ","namespace":"bfthq"}},
			{"Client":{"name":"BFT International","namespace":"bftlive"}},
			{"name":"Bare Shape Gym","namespace":"bare"}]}`))
	}))
	defer srv.Close()
	a := NewAuthClientWithBaseURLs(srv.URL, srv.URL)

	ns, name, err := a.LookupNamespace(context.Background(), "  bft international ")
	if err != nil || ns != "bftlive" || name != "BFT International" {
		t.Fatalf("got ns=%q name=%q err=%v", ns, name, err)
	}
	if ns, _, err := a.LookupNamespace(context.Background(), "Bare Shape Gym"); err != nil || ns != "bare" {
		t.Fatalf("bare shape: ns=%q err=%v", ns, err)
	}
	// A near-miss must never resolve to a different business.
	if _, _, err := a.LookupNamespace(context.Background(), "BFT"); !errors.Is(err, ErrBusinessNotFound) {
		t.Fatalf("partial name should be ErrBusinessNotFound, got %v", err)
	}
}

func TestLoginAndVerifyMFA(t *testing.T) {
	exp := time.Now().Add(24 * time.Hour).Truncate(time.Second)
	tok := fakeJWT(exp)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]string
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body["namespace"] != "bftlive" || body["login"] != "a@b.com" || body["password"] != "pw" {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"success":false}`))
			return
		}
		switch r.URL.Path {
		case "/login":
			_, _ = w.Write([]byte(`{"success":true,"message_code":"MFA_STARTED","has_mfa_enabled":true}`))
		case "/mfa-authenticate":
			if body["mfa_code"] != "123456" {
				w.WriteHeader(http.StatusUnauthorized)
				_, _ = w.Write([]byte(`{"success":false,"message_code":"INVALID_MFA_CODE"}`))
				return
			}
			_, _ = fmt.Fprintf(w, `{"success":true,"token":%q,"refresh_token":"r1","user":{"User":{"_id":"u1","branch_id":"br1","type":"ADMIN"}}}`, tok)
		}
	}))
	defer srv.Close()
	a := NewAuthClientWithBaseURLs(srv.URL, srv.URL)

	res, err := a.Login(context.Background(), "bftlive", "a@b.com", "pw")
	if err != nil || !res.MFARequired || res.Auth != nil {
		t.Fatalf("login: res=%+v err=%v", res, err)
	}
	if _, err := a.Login(context.Background(), "bftlive", "a@b.com", "WRONG"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("wrong password should be ErrInvalidCredentials, got %v", err)
	}
	if _, err := a.VerifyMFA(context.Background(), "bftlive", "a@b.com", "pw", "000000"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("wrong code should be ErrInvalidCredentials, got %v", err)
	}
	auth, err := a.VerifyMFA(context.Background(), "bftlive", "a@b.com", "pw", " 123456 ")
	if err != nil {
		t.Fatal(err)
	}
	if auth.Token != tok || auth.RefreshToken != "r1" || auth.BranchID != "br1" || auth.UserType != "ADMIN" || auth.Namespace != "bftlive" {
		t.Fatalf("auth = %+v", auth)
	}
	if !auth.ExpiresAt.Equal(exp) {
		t.Fatalf("expiry parsed as %v, want %v", auth.ExpiresAt, exp)
	}
}

func TestRefresh(t *testing.T) {
	newTok := fakeJWT(time.Now().Add(24 * time.Hour))
	mode := "ok"
	var gotAuth, gotBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		switch mode {
		case "ok":
			_, _ = fmt.Fprintf(w, `{"token":%q,"refresh_token":"r2"}`, newTok)
		case "no-new-refresh":
			_, _ = fmt.Fprintf(w, `{"token":%q}`, newTok)
		case "dead":
			w.WriteHeader(http.StatusUnauthorized)
		case "outage":
			w.WriteHeader(http.StatusBadGateway)
		}
	}))
	defer srv.Close()
	a := NewAuthClientWithBaseURLs(srv.URL, srv.URL)
	cur := SessionTokens{Token: "old", RefreshToken: "r1"}

	got, err := a.Refresh(context.Background(), cur)
	if err != nil || got.Token != newTok || got.RefreshToken != "r2" {
		t.Fatalf("ok: got=%+v err=%v", got, err)
	}
	if gotAuth != "Bearer old" || !strings.Contains(gotBody, `"refresh_token":"r1"`) {
		t.Fatalf("request carried auth=%q body=%q", gotAuth, gotBody)
	}

	mode = "no-new-refresh"
	got, err = a.Refresh(context.Background(), cur)
	if err != nil || got.RefreshToken != "r1" {
		t.Fatalf("must keep the old refresh token when none is returned: %+v %v", got, err)
	}

	mode = "dead"
	if _, err = a.Refresh(context.Background(), cur); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("401 should be ErrSessionInvalid, got %v", err)
	}

	mode = "outage" // an outage must NOT look like a dead session
	if _, err = a.Refresh(context.Background(), cur); err == nil || errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("5xx must be a transient error, got %v", err)
	}
}

type fakeTokens struct {
	mu       sync.Mutex
	current  string
	rejected []string
}

func (f *fakeTokens) Token(_ context.Context, rejected string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if rejected != "" {
		f.rejected = append(f.rejected, rejected)
		f.current = "new-token"
	}
	return f.current, nil
}

// A token that died between refreshes must not fail a write: the transport
// refreshes once and replays the request, body intact.
func TestSessionClient_RefreshesOn401AndReplaysBody(t *testing.T) {
	var mu sync.Mutex
	var seen []string
	var bodies []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		mu.Lock()
		seen = append(seen, r.Header.Get("Authorization"))
		bodies = append(bodies, string(b))
		mu.Unlock()
		if r.Header.Get("x-api-key") != "" || r.Header.Get("x-glofox-api-token") != "" {
			t.Error("session client must not send API-key headers")
		}
		if r.Header.Get("x-glofox-branch-id") != "br1" || r.URL.Path != "/2.1/branches/br1/leads" {
			t.Errorf("branch header / path wrong: %q %s", r.Header.Get("x-glofox-branch-id"), r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer new-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = w.Write([]byte(`{"success":true,"entity":{"_id":"L1","email":"x@y.com","name":"X Y"}}`))
	}))
	defer srv.Close()

	ts := &fakeTokens{current: "stale-token"}
	c := NewWithSessionBaseURL(ts, "br1", srv.URL)
	resp, err := c.CreateLead(context.Background(), CreateLeadInput{Email: "x@y.com", FirstName: "X", LastName: "Y"})
	if err != nil || resp.Entity.ID != "L1" {
		t.Fatalf("CreateLead: resp=%+v err=%v", resp, err)
	}
	if len(seen) != 2 || seen[0] != "Bearer stale-token" || seen[1] != "Bearer new-token" {
		t.Fatalf("expected one rejected try then one retry, saw %v", seen)
	}
	if bodies[0] == "" || bodies[0] != bodies[1] {
		t.Fatalf("retry must resend the same body: %q vs %q", bodies[0], bodies[1])
	}
	if len(ts.rejected) != 1 || ts.rejected[0] != "stale-token" {
		t.Fatalf("token source should be told which token was rejected: %v", ts.rejected)
	}
}

func TestNewWithSession_RequiresTokenSourceAndBranch(t *testing.T) {
	if NewWithSession(nil, "br1") != nil {
		t.Fatal("nil token source must give a nil client")
	}
	if NewWithSession(&fakeTokens{}, "") != nil {
		t.Fatal("missing branch must give a nil client")
	}
}

// Glofox's real rejections, measured live: a bad-signature/expired token gets
// HTTP 200 + success:false, a malformed one gets 400. Both must refresh+replay.
func TestSessionClient_RecognisesGlofoxsRealTokenRejections(t *testing.T) {
	cases := map[string]struct {
		status int
		body   string
	}{
		"200 signature invalid": {200, `{"success":false,"message":"Signature is invalid.","message_code":"Signature is invalid.","errors":["Signature is invalid."]}`},
		"400 malformed jwt":     {400, `{"success":false,"message":"Not a valid header of JWT string passed for deserialization"}`},
		"401 plain":             {401, `{"success":false}`},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			var seen []string
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				seen = append(seen, r.Header.Get("Authorization"))
				if r.Header.Get("Authorization") != "Bearer new-token" {
					w.WriteHeader(tc.status)
					_, _ = w.Write([]byte(tc.body))
					return
				}
				_, _ = w.Write([]byte(`{"success":true,"entity":{"_id":"L1"}}`))
			}))
			defer srv.Close()
			ts := &fakeTokens{current: "stale-token"}
			c := NewWithSessionBaseURL(ts, "br1", srv.URL)
			resp, err := c.CreateLead(context.Background(), CreateLeadInput{Email: "x@y.com", FirstName: "X", LastName: "Y"})
			if err != nil || resp.Entity.ID != "L1" {
				t.Fatalf("resp=%+v err=%v", resp, err)
			}
			if len(seen) != 2 || len(ts.rejected) != 1 {
				t.Fatalf("want one rejected try + one retry, saw %v rejected=%v", seen, ts.rejected)
			}
		})
	}
}

// Ordinary business errors must NEVER rotate the refresh token, and the
// existing "contact source not allowed" retry must keep working in session mode.
func TestSessionClient_BusinessErrorsDoNotRefresh(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		b, _ := io.ReadAll(r.Body)
		if strings.Contains(string(b), "contact_source") {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"success":false,"message":"Contact source not allowed"}`))
			return
		}
		_, _ = w.Write([]byte(`{"success":true,"entity":{"_id":"L2"}}`))
	}))
	defer srv.Close()
	ts := &fakeTokens{current: "good-token"}
	c := NewWithSessionBaseURL(ts, "br1", srv.URL)
	resp, err := c.CreateLead(context.Background(), CreateLeadInput{Email: "x@y.com", FirstName: "X", LastName: "Y", ContactSource: "whatsapp_web"})
	if err != nil || resp.Entity.ID != "L2" {
		t.Fatalf("resp=%+v err=%v", resp, err)
	}
	if len(ts.rejected) != 0 {
		t.Fatalf("a business error must not refresh the token (rejected=%v)", ts.rejected)
	}
	if calls != 2 {
		t.Fatalf("expected the contact-source retry (2 calls), got %d", calls)
	}
}

// Detection must work when the length is unknown (chunked / un-gzipped), and a
// large successful response must come through whole.
func TestSessionClient_ChunkedRejectionAndLargeBodyIntact(t *testing.T) {
	big := `{"success":true,"data":[` + strings.Repeat(`{"x":1},`, 5000) + `{"x":2}]}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f := w.(http.Flusher)
		if r.Header.Get("Authorization") != "Bearer new-token" {
			_, _ = w.Write([]byte(`{"success":false,"message":"Signature is invalid."`))
			f.Flush()
			_, _ = w.Write([]byte(`}`))
			return
		}
		_, _ = w.Write([]byte(big[:1000]))
		f.Flush()
		_, _ = w.Write([]byte(big[1000:]))
	}))
	defer srv.Close()
	ts := &fakeTokens{current: "stale"}
	hc := &http.Client{Transport: &sessionTransport{ts: ts, base: http.DefaultTransport}}
	req, _ := http.NewRequest(http.MethodGet, srv.URL+"/x", nil)
	resp, err := hc.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if string(got) != big {
		t.Fatalf("large body corrupted: got %d bytes want %d", len(got), len(big))
	}
	if len(ts.rejected) != 1 {
		t.Fatalf("chunked rejection was not recognised (rejected=%v)", ts.rejected)
	}
}

// An account with no emailed code: Glofox answers /login with the token pair
// straight away, so login must finish at once and never ask for a code.
func TestLogin_AccountWithoutMFAConnectsImmediately(t *testing.T) {
	exp := time.Now().Add(24 * time.Hour).Truncate(time.Second)
	tok := fakeJWT(exp)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/login" {
			t.Errorf("a no-MFA login must not call %s", r.URL.Path)
		}
		_, _ = fmt.Fprintf(w, `{"success":true,"has_mfa_enabled":false,"token":%q,"refresh_token":"r1","user":{"User":{"_id":"u1","branch_id":"br1","type":"ADMIN"}}}`, tok)
	}))
	defer srv.Close()
	res, err := NewAuthClientWithBaseURLs(srv.URL, srv.URL).Login(context.Background(), "ns", "a@b.com", "pw")
	if err != nil {
		t.Fatal(err)
	}
	if res.MFARequired || res.Auth == nil || res.Auth.Token != tok || res.Auth.RefreshToken != "r1" || res.Auth.BranchID != "br1" || !res.Auth.ExpiresAt.Equal(exp) {
		t.Fatalf("no-MFA login should finish immediately with the token pair: %+v", res)
	}
}

// Glofox accepting the login but answering in a shape we don't know must NOT be
// reported as "a code was emailed" — nothing was sent, so nothing may be claimed.
func TestLogin_UnrecognisedSuccessIsNotAClaimedCode(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"success":true,"message_code":"SOMETHING_NEW"}`))
	}))
	defer srv.Close()
	res, err := NewAuthClientWithBaseURLs(srv.URL, srv.URL).Login(context.Background(), "ns", "a@b.com", "pw")
	if !errors.Is(err, ErrLoginUnexpected) || res != nil {
		t.Fatalf("want ErrLoginUnexpected and no result, got res=%+v err=%v", res, err)
	}
}
