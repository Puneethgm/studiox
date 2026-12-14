package leads

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/projectx/api/internal/identity"
	"github.com/projectx/api/internal/platform/config"
)

// TestGetKPIDashboard_HTTP covers studio-kpi-dashboard task 5.1 (and,
// transitively, 2.4/3.3/4.3's "expose on the new endpoint" / "verify
// via an HTTP-level test" clauses): a real request through the actual
// chi-routed handler, with data seeded across all four sections, over
// the real Service -> Repo stack against the live DB.
func TestGetKPIDashboard_HTTP(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	mid := bounds.Start.Add(time.Hour)

	// AI activity: one AI reply.
	f.insertMessage(t, "outbound", "ai", mid)

	// Broadcast: one send with a reply, attributed via f.leadID.
	convID := f.seedBroadcastSend(t, "whatsapp", "enqueued", mid)
	f.insertMessageOnConversation(t, convID, "inbound", "customer", mid.Add(time.Minute))
	if _, err := f.pool.Exec(context.Background(), `UPDATE leads SET status = 'trial_booked' WHERE id = $1`, f.leadID); err != nil {
		t.Fatalf("mark lead trial_booked: %v", err)
	}

	svc := NewService(f.repo(), nil)
	h := NewHandler(svc, config.Config{})

	router := chi.NewRouter()
	router.Route("/studios/{studioId}", func(r chi.Router) {
		h.AdminRoutes(r)
	})

	req := httptest.NewRequest(http.MethodGet, "/studios/"+f.studioID.String()+"/kpi-dashboard?period=day", nil)
	claims := &identity.Claims{Role: identity.RoleSuperAdmin}
	req = req.WithContext(identity.WithClaims(req.Context(), claims))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var got KPIDashboard
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("unmarshal response: %v (body: %s)", err, rec.Body.String())
	}

	if got.Period != PeriodDay {
		t.Errorf("Period = %q, want %q", got.Period, PeriodDay)
	}
	if got.AIActivity.AIRepliesSent != 1 {
		t.Errorf("AIActivity.AIRepliesSent = %d, want 1", got.AIActivity.AIRepliesSent)
	}
	if len(got.Broadcast.ByChannel) != 1 || got.Broadcast.ByChannel[0].Sent != 1 || got.Broadcast.ByChannel[0].Responded != 1 {
		t.Errorf("Broadcast.ByChannel = %+v, want one whatsapp row with Sent=1 Responded=1", got.Broadcast.ByChannel)
	}
	if got.Broadcast.ResponseToTrial != 1 {
		t.Errorf("Broadcast.ResponseToTrial = %d, want 1", got.Broadcast.ResponseToTrial)
	}
	if got.LeadConversion.HotToTrial.Total == 0 && got.LeadConversion.ColdToTrial.Total == 0 {
		t.Error("LeadConversion: expected at least one of HotToTrial/ColdToTrial to have a non-zero Total")
	}
}

// TestGetKPIDashboard_HTTP_InvalidPeriodDefaultsToWeek covers the
// default-period fallback the handler documents.
func TestGetKPIDashboard_HTTP_InvalidPeriodDefaultsToWeek(t *testing.T) {
	f := setupKPITestFixture(t)
	svc := NewService(f.repo(), nil)
	h := NewHandler(svc, config.Config{})

	router := chi.NewRouter()
	router.Route("/studios/{studioId}", func(r chi.Router) {
		h.AdminRoutes(r)
	})

	req := httptest.NewRequest(http.MethodGet, "/studios/"+f.studioID.String()+"/kpi-dashboard?period=fortnight", nil)
	req = req.WithContext(identity.WithClaims(req.Context(), &identity.Claims{Role: identity.RoleSuperAdmin}))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var got KPIDashboard
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if got.Period != PeriodWeek {
		t.Errorf("Period = %q, want fallback %q", got.Period, PeriodWeek)
	}
}

// TestGetKPIDashboard_HTTP_CustomRange covers the explicit
// startDate/endDate option: it wins over period, and the response is
// labeled PeriodCustom with the exact requested boundaries.
func TestGetKPIDashboard_HTTP_CustomRange(t *testing.T) {
	f := setupKPITestFixture(t)
	mid := time.Now().UTC().Add(-48 * time.Hour)
	f.insertMessage(t, "outbound", "ai", mid)

	svc := NewService(f.repo(), nil)
	h := NewHandler(svc, config.Config{})
	router := chi.NewRouter()
	router.Route("/studios/{studioId}", func(r chi.Router) {
		h.AdminRoutes(r)
	})

	start := mid.AddDate(0, 0, -1).Format("2006-01-02")
	end := mid.AddDate(0, 0, 1).Format("2006-01-02")
	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/studios/%s/kpi-dashboard?period=year&startDate=%s&endDate=%s", f.studioID, start, end), nil)
	req = req.WithContext(identity.WithClaims(req.Context(), &identity.Claims{Role: identity.RoleSuperAdmin}))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var got KPIDashboard
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if got.Period != PeriodCustom {
		t.Errorf("Period = %q, want %q (startDate/endDate must win over period=year)", got.Period, PeriodCustom)
	}
	if got.AIActivity.AIRepliesSent != 1 {
		t.Errorf("AIRepliesSent = %d, want 1 (the message falls inside the requested custom range)", got.AIActivity.AIRepliesSent)
	}
}

// TestGetKPIDashboard_HTTP_CustomRange_Backwards_Rejected covers the
// startDate-after-endDate validation.
func TestGetKPIDashboard_HTTP_CustomRange_Backwards_Rejected(t *testing.T) {
	f := setupKPITestFixture(t)
	svc := NewService(f.repo(), nil)
	h := NewHandler(svc, config.Config{})
	router := chi.NewRouter()
	router.Route("/studios/{studioId}", func(r chi.Router) {
		h.AdminRoutes(r)
	})

	req := httptest.NewRequest(http.MethodGet, "/studios/"+f.studioID.String()+"/kpi-dashboard?startDate=2026-12-10&endDate=2026-12-01", nil)
	req = req.WithContext(identity.WithClaims(req.Context(), &identity.Claims{Role: identity.RoleSuperAdmin}))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400 for a backwards range, body = %s", rec.Code, rec.Body.String())
	}
}

// TestExportKPIDashboardCSV_HTTP covers the CSV export: real data makes
// it into the file, correctly flattened, and the response is actually a
// CSV attachment, not JSON.
func TestExportKPIDashboardCSV_HTTP(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	f.insertMessage(t, "outbound", "ai", bounds.Start.Add(time.Hour))

	svc := NewService(f.repo(), nil)
	h := NewHandler(svc, config.Config{})
	router := chi.NewRouter()
	router.Route("/studios/{studioId}", func(r chi.Router) {
		h.AdminRoutes(r)
	})

	req := httptest.NewRequest(http.MethodGet, "/studios/"+f.studioID.String()+"/kpi-dashboard/export.csv?period=day", nil)
	req = req.WithContext(identity.WithClaims(req.Context(), &identity.Claims{Role: identity.RoleSuperAdmin}))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "text/csv" {
		t.Errorf("Content-Type = %q, want text/csv", ct)
	}
	if cd := rec.Header().Get("Content-Disposition"); !strings.Contains(cd, "attachment") || !strings.Contains(cd, ".csv") {
		t.Errorf("Content-Disposition = %q, want an attachment .csv filename", cd)
	}
	body := rec.Body.String()
	if !strings.Contains(body, "AI activity,AI replies sent,1") {
		t.Errorf("body missing expected CSV row, got:\n%s", body)
	}
}

// TestExportKPIDashboardPDF_HTTP covers the PDF export: a real PDF
// comes back (magic bytes) for the resolved studio/period.
func TestExportKPIDashboardPDF_HTTP(t *testing.T) {
	f := setupKPITestFixture(t)
	svc := NewService(f.repo(), nil)
	h := NewHandler(svc, config.Config{})
	router := chi.NewRouter()
	router.Route("/studios/{studioId}", func(r chi.Router) {
		h.AdminRoutes(r)
	})

	req := httptest.NewRequest(http.MethodGet, "/studios/"+f.studioID.String()+"/kpi-dashboard/export.pdf?period=week", nil)
	req = req.WithContext(identity.WithClaims(req.Context(), &identity.Claims{Role: identity.RoleSuperAdmin}))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/pdf" {
		t.Errorf("Content-Type = %q, want application/pdf", ct)
	}
	if !strings.HasPrefix(rec.Body.String(), "%PDF-") {
		t.Error("body doesn't start with the PDF magic bytes (%PDF-)")
	}
	// Regression check for the embedded trend/AI-vs-human chart PNGs
	// (kpi_dashboard_chart.go): a table-only PDF this size is a few KB, so a
	// small lower bound here would silently pass if the charts stopped
	// being embedded.
	if rec.Body.Len() < 6500 {
		t.Errorf("body length = %d, want at least 6500 bytes (expected embedded chart images in addition to the breakdown tables)", rec.Body.Len())
	}
}
