package leads

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
)

// seedExternalSheet creates an external leads sheet config for f's studio
// via the real CreateExternalLeadsSheet repo path (not a raw INSERT), so
// these tests also exercise the landing-page-name/url columns through the
// same code the HTTP handlers use.
func (f *kpiTestFixture) seedExternalSheet(t *testing.T, landingPageName, landingPageURL string, active bool) uuid.UUID {
	t.Helper()
	suffix := uuid.New().String()[:8]
	s := &ExternalLeadsSheetSettings{
		StudioID:        f.studioID,
		SpreadsheetID:   "sheet-" + suffix,
		TabName:         "Sheet1",
		FirstNameColumn: "A",
		LastNameColumn:  "B",
		EmailColumn:     "C",
		PhoneColumn:     "D",
		LandingPageName: landingPageName,
		LandingPageURL:  landingPageURL,
		Active:          active,
	}
	if err := f.repo().CreateExternalLeadsSheet(context.Background(), s); err != nil {
		t.Fatalf("seed external sheet: %v", err)
	}
	return s.ID
}

// seedLeadFromSheet inserts a lead the way the inbound sheets import
// worker does: sharing the studio's default campaign_id (every
// sheet-imported lead does, regardless of which sheet it came from) but
// carrying external_sheet_id so it can be told apart per-sheet.
func (f *kpiTestFixture) seedLeadFromSheet(t *testing.T, campaignID, sheetID uuid.UUID, status string, createdAt time.Time) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	suffix := uuid.New().String()[:8]
	var leadID uuid.UUID
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, email, phone, fitness_plan, source, status, hot_lead,
		                    external_sheet_id, created_at, updated_at)
		VALUES ($1, $2, 'Sheet Lead', $3, $4, 'General', 'external_sheet', $5, false, $6, $7, $7) RETURNING id
	`, f.studioID, campaignID, "kpi-sheet-"+suffix+"@example.com", "+6597"+suffix[:6], status, sheetID, createdAt).Scan(&leadID); err != nil {
		t.Fatalf("seed sheet lead: %v", err)
	}
	return leadID
}

// TestGetExternalSheetConversionBreakdown covers the sheet-import landing
// page buckets added alongside GetCampaignConversionBreakdown's own
// platform-campaign buckets: leads carrying a given sheet's ID are counted
// under that sheet's landing page name, a sheet with no landing page name
// is skipped, and an inactive sheet (even with a name set) is skipped too.
func TestGetExternalSheetConversionBreakdown(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	within := bounds.Start.Add(time.Hour)
	outside := bounds.Start.Add(-24 * time.Hour)

	var campaignID uuid.UUID
	if err := f.pool.QueryRow(context.Background(), `SELECT campaign_id FROM leads WHERE id = $1`, f.leadID).Scan(&campaignID); err != nil {
		t.Fatalf("lookup f.leadID's campaign: %v", err)
	}

	labeledSheetID := f.seedExternalSheet(t, "Partner Signup Form", "https://example.com/signup", true)
	f.seedLeadFromSheet(t, campaignID, labeledSheetID, "trial_booked", within)
	f.seedLeadFromSheet(t, campaignID, labeledSheetID, "new", within)
	f.seedLeadFromSheet(t, campaignID, labeledSheetID, "member", outside) // outside period — excluded

	// Active but unlabeled: must not produce a bucket at all.
	unlabeledSheetID := f.seedExternalSheet(t, "", "", true)
	f.seedLeadFromSheet(t, campaignID, unlabeledSheetID, "trial_booked", within)

	// Labeled but inactive (e.g. paused import): must also be skipped.
	inactiveSheetID := f.seedExternalSheet(t, "Paused Sheet", "", false)
	f.seedLeadFromSheet(t, campaignID, inactiveSheetID, "trial_booked", within)

	breakdown, err := f.repo().GetExternalSheetConversionBreakdown(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetExternalSheetConversionBreakdown: %v", err)
	}

	if len(breakdown) != 1 {
		t.Fatalf("breakdown = %+v, want exactly one bucket (the labeled, active sheet)", breakdown)
	}
	got := breakdown[0]
	if got.Name != "Partner Signup Form" {
		t.Errorf("Name = %q, want %q", got.Name, "Partner Signup Form")
	}
	if !got.IsExternalSheet {
		t.Errorf("IsExternalSheet = false, want true")
	}
	if got.Total != 2 {
		t.Errorf("Total = %d, want 2 (the two leads within bounds; the outside-period one excluded)", got.Total)
	}
	if got.Converted != 1 {
		t.Errorf("Converted = %d, want 1", got.Converted)
	}
	if got.Rate != 0.5 {
		t.Errorf("Rate = %v, want 0.5", got.Rate)
	}
}

// TestGetLeadConversionKPI_SheetBucketsAlongsideCampaigns covers the
// confirmed-scope requirement that sheet-derived buckets are appended to,
// not substituted for, the per-campaign buckets — and that adding
// sheet-imported leads doesn't change the counts of the studio's
// pre-existing, purely-campaign-based leads.
func TestGetLeadConversionKPI_SheetBucketsAlongsideCampaigns(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	within := bounds.Start.Add(time.Hour)

	var campaignID uuid.UUID
	if err := f.pool.QueryRow(context.Background(), `SELECT campaign_id FROM leads WHERE id = $1`, f.leadID).Scan(&campaignID); err != nil {
		t.Fatalf("lookup f.leadID's campaign: %v", err)
	}

	// Baseline: the campaign-only breakdown before any sheet leads exist.
	before, err := f.repo().GetCampaignConversionBreakdown(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetCampaignConversionBreakdown (before): %v", err)
	}
	var beforeTotal int
	for _, c := range before {
		beforeTotal += c.Total
	}

	sheetID := f.seedExternalSheet(t, "Google Sheet Import", "", true)
	f.seedLeadFromSheet(t, campaignID, sheetID, "trial_booked", within)
	f.seedLeadFromSheet(t, campaignID, sheetID, "new", within)

	kpi, err := f.repo().GetLeadConversionKPI(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetLeadConversionKPI: %v", err)
	}

	var sheetBucket *CampaignConversion
	var campaignTotalAfter int
	for i := range kpi.ByCampaign {
		c := kpi.ByCampaign[i]
		if c.IsExternalSheet {
			if c.Name == "Google Sheet Import" {
				sheetBucket = &kpi.ByCampaign[i]
			}
			continue
		}
		campaignTotalAfter += c.Total
	}

	if sheetBucket == nil {
		t.Fatalf("ByCampaign = %+v, want a sheet bucket named %q", kpi.ByCampaign, "Google Sheet Import")
	}
	if sheetBucket.Total != 2 {
		t.Errorf("sheet bucket Total = %d, want 2", sheetBucket.Total)
	}
	if sheetBucket.Converted != 1 {
		t.Errorf("sheet bucket Converted = %d, want 1", sheetBucket.Converted)
	}

	// The campaign-only leads' totals must be exactly what they were before
	// any sheet leads existed — the two new leads share campaign_id with
	// f.leadID (as the real import worker's leads do) but must not inflate
	// the campaign bucket, since they're now counted under the sheet bucket
	// via external_sheet_id instead.
	if campaignTotalAfter != beforeTotal {
		t.Errorf("campaign-only totals changed after adding sheet leads: before=%d after=%d", beforeTotal, campaignTotalAfter)
	}
}
