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
