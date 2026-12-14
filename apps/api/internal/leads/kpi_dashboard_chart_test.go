package leads

import (
	"bytes"
	"image/png"
	"testing"

	"github.com/go-pdf/fpdf"
)

// newTestReportPDF returns a fresh A4 fpdf.Fpdf with one page added, for
// the native-fpdf-drawn bar-row chart tests below (renderBarRow and its
// callers in http.go draw directly onto a *fpdf.Fpdf rather than returning
// PNG bytes, so these tests check for no panic / sane cursor movement /
// valid PDF output instead of decoding an image).
func newTestReportPDF() *fpdf.Fpdf {
	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.AddPage()
	return pdf
}

// TestRenderBarRow_AdvancesCursor covers the basic row-drawing contract
// renderBroadcastChannelChart/renderLeadConversionBucketChart/
// renderCampaignConversionChart/renderPlatformConversionChart all rely on:
// one call draws one row and moves the cursor down by exactly one row's
// height, so N rows stack without overlapping.
func TestRenderBarRow_AdvancesCursor(t *testing.T) {
	pdf := newTestReportPDF()
	_, y0 := pdf.GetX(), pdf.GetY()
	renderBarRow(pdf, "WhatsApp", 0.42, "42.0%", reportColorBroadcast)
	_, y1 := pdf.GetX(), pdf.GetY()
	if got, want := y1-y0, reportBarRowHeight; got < want-0.01 || got > want+0.01 {
		t.Errorf("renderBarRow moved Y by %.2f, want %.2f", got, want)
	}
	if err := pdf.Error(); err != nil {
		t.Fatalf("pdf error after renderBarRow: %v", err)
	}
}

// TestRenderBarRow_ZeroAndOverOne_NoPanic covers frac values outside the
// normal 0..1 range (a 0% rate, and a defensively-clamped >100% rate some
// edge-case data could produce) — must not panic and must still draw a
// valid (if visually at either extreme) bar.
func TestRenderBarRow_ZeroAndOverOne_NoPanic(t *testing.T) {
	pdf := newTestReportPDF()
	renderBarRow(pdf, "Email", 0, "0.0%", reportColorBroadcast)
	renderBarRow(pdf, "SMS", 1.5, "150.0%", reportColorBroadcast)
	if err := pdf.Error(); err != nil {
		t.Fatalf("pdf error: %v", err)
	}
}

// TestRenderBroadcastChannelChart_EmptyNoPanic covers the "no channels this
// period" case — must be a no-op, not a panic or an empty-but-broken block.
func TestRenderBroadcastChannelChart_EmptyNoPanic(t *testing.T) {
	pdf := newTestReportPDF()
	y0 := pdf.GetY()
	renderBroadcastChannelChart(pdf, nil)
	if y0 != pdf.GetY() {
		t.Errorf("renderBroadcastChannelChart(nil) moved the cursor, want no-op")
	}
}

// TestRenderBroadcastChannelChart_TypicalData covers multiple channels with
// varied response rates rendering without error.
func TestRenderBroadcastChannelChart_TypicalData(t *testing.T) {
	pdf := newTestReportPDF()
	renderBroadcastChannelChart(pdf, []BroadcastChannelStats{
		{Channel: "whatsapp", Sent: 120, Responded: 54, ResponseRate: 0.45},
		{Channel: "email", Sent: 80, Responded: 6, ResponseRate: 0.075},
	})
	if err := pdf.Error(); err != nil {
		t.Fatalf("pdf error: %v", err)
	}
}

// TestRenderLeadConversionBucketChart_ZeroData_NoPanic covers a period with
// no leads in any bucket at all (all rates 0/0) — must not divide by zero
// or panic, matching LeadConversionBucket's own zero-value Rate of 0.
func TestRenderLeadConversionBucketChart_ZeroData_NoPanic(t *testing.T) {
	pdf := newTestReportPDF()
	renderLeadConversionBucketChart(pdf, LeadConversionKPI{})
	if err := pdf.Error(); err != nil {
		t.Fatalf("pdf error: %v", err)
	}
}

// TestRenderCampaignConversionChart_CapsAtMaxRows covers a studio with more
// campaigns than reportChartMaxRows — must render exactly the capped number
// of bar rows (plus the title line), not one per campaign, so a long tail
// of campaigns can't blow up the chart into an unreadable wall of bars.
func TestRenderCampaignConversionChart_CapsAtMaxRows(t *testing.T) {
	rows := make([]CampaignConversion, reportChartMaxRows+5)
	for i := range rows {
		rows[i] = CampaignConversion{Name: "Campaign", Total: 10, Converted: 1, Rate: 0.1}
	}
	pdf := newTestReportPDF()
	y0 := pdf.GetY()
	renderCampaignConversionChart(pdf, rows)
	y1 := pdf.GetY()
	// Title line (6mm) + capped rows + the function's own trailing Ln(3),
	// with a little slack for fpdf's own internal rounding.
	wantMax := y0 + 6 + reportBarRowHeight*float64(reportChartMaxRows) + 3 + 1
	if y1 > wantMax {
		t.Errorf("renderCampaignConversionChart with %d rows advanced Y to %.2f, want <= %.2f (capped at %d rows)", len(rows), y1, wantMax, reportChartMaxRows)
	}
	if err := pdf.Error(); err != nil {
		t.Fatalf("pdf error: %v", err)
	}
}

// TestRenderPlatformConversionChart_EmptyAndZeroTotal_NoPanic covers both
// the empty-breakdown case and a breakdown whose rows all have Total 0
// (shouldn't happen given GetPlatformConversionBreakdown's own query, but
// defensively must not divide by zero when computing each bar's fraction
// of the max).
func TestRenderPlatformConversionChart_EmptyAndZeroTotal_NoPanic(t *testing.T) {
	pdf := newTestReportPDF()
	renderPlatformConversionChart(pdf, nil)
	renderPlatformConversionChart(pdf, []PlatformConversion{
		{Platform: "Instagram", Total: 0, Converted: 0, Rate: 0},
	})
	if err := pdf.Error(); err != nil {
		t.Fatalf("pdf error: %v", err)
	}
}

// TestEnsureSpace_AddsPageWhenShort covers ensureSpace's core contract: if
// the remaining space on the current page is less than neededHeight, it
// must start a new page rather than let the caller's content run off the
// bottom margin.
func TestEnsureSpace_AddsPageWhenShort(t *testing.T) {
	pdf := newTestReportPDF()
	_, pageH := pdf.GetPageSize()
	_, _, _, bottom := pdf.GetMargins()
	pdf.SetY(pageH - bottom - 5) // only 5mm left on the page
	before := pdf.PageNo()
	ensureSpace(pdf, 50)
	if pdf.PageNo() != before+1 {
		t.Errorf("ensureSpace did not add a page when only 5mm remained for a 50mm block")
	}
}

// TestEnsureSpace_NoOpWhenRoomy covers the common case: plenty of room
// left on the page, so ensureSpace must not add a page the caller didn't
// ask for.
func TestEnsureSpace_NoOpWhenRoomy(t *testing.T) {
	pdf := newTestReportPDF()
	pdf.SetY(20)
	before := pdf.PageNo()
	ensureSpace(pdf, 50)
	if pdf.PageNo() != before {
		t.Errorf("ensureSpace added a page with plenty of room left")
	}
}

// TestRenderAITrendChartPNG_EmptyReturnsNil covers the "nothing to plot"
// case — same empty-state behavior as TrendChart.tsx's own `points.length
// === 0` check, so the PDF just skips the image rather than rendering an
// empty/broken one.
func TestRenderAITrendChartPNG_EmptyReturnsNil(t *testing.T) {
	if got := renderAITrendChartPNG(nil); got != nil {
		t.Errorf("renderAITrendChartPNG(nil) = %d bytes, want nil", len(got))
	}
	if got := renderAITrendChartPNG([]AITrendPoint{}); got != nil {
		t.Errorf("renderAITrendChartPNG([]) = %d bytes, want nil", len(got))
	}
}

// TestRenderAITrendChartPNG_ValidPNG covers the happy path: a non-empty
// trend produces bytes that actually decode as a PNG image (not just
// "some bytes"), with the expected fixed dimensions.
func TestRenderAITrendChartPNG_ValidPNG(t *testing.T) {
	points := []AITrendPoint{
		{Label: "Mon", Value: 3}, {Label: "Tue", Value: 7}, {Label: "Wed", Value: 1},
		{Label: "Thu", Value: 9}, {Label: "Fri", Value: 0},
	}
	data := renderAITrendChartPNG(points)
	if len(data) == 0 {
		t.Fatal("renderAITrendChartPNG returned no bytes for a non-empty trend")
	}
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("decode png: %v", err)
	}
	b := img.Bounds()
	if b.Dx() != 1120 || b.Dy() != 320 {
		t.Errorf("image size = %dx%d, want 1120x320", b.Dx(), b.Dy())
	}
}

// TestRenderAIVsHumanBarChartPNG_ValidPNG covers the AI-vs-human bar
// chart's happy path — valid PNG bytes at the expected fixed size,
// regardless of the input rates (including the 0/0 all-zero case, which
// must not panic or produce an empty image).
func TestRenderAIVsHumanBarChartPNG_ValidPNG(t *testing.T) {
	cmp := AIVsHumanComparisonKPI{
		AIAssisted:   AIVsHumanGroup{Leads: 5, TrialBookedRate: 0.4, MemberRate: 0.1},
		HumanHandled: AIVsHumanGroup{Leads: 3, TrialBookedRate: 0.9, MemberRate: 0.5},
	}
	data := renderAIVsHumanBarChartPNG(cmp)
	if len(data) == 0 {
		t.Fatal("renderAIVsHumanBarChartPNG returned no bytes")
	}
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("decode png: %v", err)
	}
	b := img.Bounds()
	if b.Dx() != 900 || b.Dy() != 300 {
		t.Errorf("image size = %dx%d, want 900x300", b.Dx(), b.Dy())
	}
}

// TestRenderAIVsHumanBarChartPNG_AllZero_NoPanic covers the degenerate
// all-zero-rate case (e.g. a period with leads but 0% conversion either
// way) — must still render a valid (if visually minimal) image.
func TestRenderAIVsHumanBarChartPNG_AllZero_NoPanic(t *testing.T) {
	data := renderAIVsHumanBarChartPNG(AIVsHumanComparisonKPI{})
	if len(data) == 0 {
		t.Fatal("renderAIVsHumanBarChartPNG returned no bytes for the zero-value case")
	}
	if _, err := png.Decode(bytes.NewReader(data)); err != nil {
		t.Fatalf("decode png: %v", err)
	}
}
