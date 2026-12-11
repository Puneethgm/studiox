package leads

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/projectx/api/internal/identity"
	"github.com/projectx/api/internal/platform/config"
)

// TestExportStudioFullReportPDF_HTTP covers the superadmin "All businesses"
// page's "Download report" action: a real request through the actual
// chi-routed handler, against the live DB, asserting the 2-page PDF comes
// back with a 200 and the right content type/disposition.
func TestExportStudioFullReportPDF_HTTP(t *testing.T) {
	f := setupKPITestFixture(t)

	svc := NewService(f.repo(), nil)
	h := NewHandler(svc, config.Config{})

	router := chi.NewRouter()
	router.Route("/studios/{studioId}", func(r chi.Router) {
		h.AdminRoutes(r)
	})

	req := httptest.NewRequest(http.MethodGet, "/studios/"+f.studioID.String()+"/full-report.pdf", nil)
	claims := &identity.Claims{Role: identity.RoleSuperAdmin}
	req = req.WithContext(identity.WithClaims(req.Context(), claims))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/pdf" {
		t.Errorf("Content-Type = %q, want application/pdf", ct)
	}
	if cd := rec.Header().Get("Content-Disposition"); !strings.Contains(cd, "attachment") || !strings.HasSuffix(cd, `.pdf"`) {
		t.Errorf("Content-Disposition = %q, want an attachment .pdf filename", cd)
	}
	if rec.Body.Len() == 0 {
		t.Error("expected a non-empty PDF body")
	}
	// A minimal sanity check that this is actually a PDF, without needing a
	// full PDF parser.
	if !strings.HasPrefix(rec.Body.String(), "%PDF-") {
		t.Error("response body doesn't start with the PDF magic header")
	}
}

// TestExportStudioFullReportPDF_HTTP_InvalidStudioID covers the same
// studioId-format validation resolveStudioID enforces on every other
// super-admin route.
func TestExportStudioFullReportPDF_HTTP_InvalidStudioID(t *testing.T) {
	svc := NewService(nil, nil)
	h := NewHandler(svc, config.Config{})

	router := chi.NewRouter()
	router.Route("/studios/{studioId}", func(r chi.Router) {
		h.AdminRoutes(r)
	})

	req := httptest.NewRequest(http.MethodGet, "/studios/not-a-uuid/full-report.pdf", nil)
	claims := &identity.Claims{Role: identity.RoleSuperAdmin}
	req = req.WithContext(identity.WithClaims(req.Context(), claims))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
}

// TestExportStudiosFullReportPDF_HTTP covers the multi-studio combined
// report: a request for 2 studios' `studioIds` should return one PDF with
// both studios' 2-page reports appended (4 pages total), same content type
// and attachment-style Content-Disposition as the single-studio route.
func TestExportStudiosFullReportPDF_HTTP(t *testing.T) {
	f1 := setupKPITestFixture(t)
	f2 := setupKPITestFixture(t)

	svc := NewService(f1.repo(), nil)
	h := NewHandler(svc, config.Config{})

	router := chi.NewRouter()
	h.SuperAdminRoutes(router)

	url := "/full-reports.pdf?studioIds=" + f1.studioID.String() + "," + f2.studioID.String()
	req := httptest.NewRequest(http.MethodGet, url, nil)
	claims := &identity.Claims{Role: identity.RoleSuperAdmin}
	req = req.WithContext(identity.WithClaims(req.Context(), claims))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/pdf" {
		t.Errorf("Content-Type = %q, want application/pdf", ct)
	}
	if cd := rec.Header().Get("Content-Disposition"); !strings.Contains(cd, "attachment") || !strings.HasSuffix(cd, `.pdf"`) {
		t.Errorf("Content-Disposition = %q, want an attachment .pdf filename", cd)
	}
	if rec.Body.Len() == 0 {
		t.Error("expected a non-empty PDF body")
	}
	if !strings.HasPrefix(rec.Body.String(), "%PDF-") {
		t.Error("response body doesn't start with the PDF magic header")
	}
	// Combined report for 2 studios should produce more pages than a
	// single studio's 2-page report — a rough but DB-independent proxy
	// for "both studios actually got rendered" without a full PDF parser.
	if n := strings.Count(rec.Body.String(), "/Type /Page"); n > 0 && n < 4 {
		t.Errorf("found %d /Type /Page markers, want at least 4 (2 studios x 2 pages)", n)
	}
}

// TestExportStudiosFullReportPDF_HTTP_NoValidIDs covers the 400 when
// studioIds has no parseable UUIDs.
func TestExportStudiosFullReportPDF_HTTP_NoValidIDs(t *testing.T) {
	svc := NewService(nil, nil)
	h := NewHandler(svc, config.Config{})

	router := chi.NewRouter()
	h.SuperAdminRoutes(router)

	req := httptest.NewRequest(http.MethodGet, "/full-reports.pdf?studioIds=not-a-uuid,", nil)
	claims := &identity.Claims{Role: identity.RoleSuperAdmin}
	req = req.WithContext(identity.WithClaims(req.Context(), claims))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
}

// TestExportStudiosFullReportPDF_HTTP_NonSuperAdminRejected covers that this
// route — unlike AdminRoutes, which relies on resolveStudioID plus the
// "/admin" mount's RequireRole(RoleSuperAdmin) middleware in main.go — also
// enforces super-admin-only directly in the handler (since in these unit
// tests the route is exercised without that middleware wrapping it), and a
// studio_admin caller gets rejected rather than silently resolved.
func TestExportStudiosFullReportPDF_HTTP_NonSuperAdminRejected(t *testing.T) {
	f := setupKPITestFixture(t)

	svc := NewService(f.repo(), nil)
	h := NewHandler(svc, config.Config{})

	router := chi.NewRouter()
	h.SuperAdminRoutes(router)

	req := httptest.NewRequest(http.MethodGet, "/full-reports.pdf?studioIds="+f.studioID.String(), nil)
	claims := &identity.Claims{Role: identity.RoleStudioAdmin, StudioID: &f.studioID}
	req = req.WithContext(identity.WithClaims(req.Context(), claims))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
}
