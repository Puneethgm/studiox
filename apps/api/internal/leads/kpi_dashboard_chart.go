package leads

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
)

// This file renders the KPI dashboard's on-screen charts as in-memory PNG
// images for the PDF exports (exportKPIDashboardPDF, renderStudioFullReportPages
// via exportStudioFullReportPDF/exportStudiosFullReportPDF). The on-screen
// dashboard (apps/web .../kpi/page.tsx + TrendChart.tsx) draws two kinds of
// true chart the PDF previously rendered only as number tables:
//   - TrendChart.tsx: an "AI replies this period" line+area trend chart fed
//     by KPIDashboard.AIActivity.Trend ([]AITrendPoint) — already computed
//     server-side by GetAIActivityTrend, no new aggregation needed.
//   - the "AI-assisted vs non-AI performance" section's trial/member rate
//     bars (Section.tsx's BarTrack rows) — rendered here as a simple grouped
//     bar chart image instead of drawing one more fpdf table.
// Deliberately simple (solid fills, no gridlines/antialiasing finesse) per
// task scope — this is a PDF export, not pixel-perfect brand replication.
// No new dependency: stdlib image/image/png only, then handed to fpdf via
// RegisterImageOptionsReader + ImageOptions (see renderKPIDashboardSections
// in http.go).

// chartBG/chartLine/chartFill/chartGrid/chartVolume are the EXACT colors
// TrendChart.tsx and Section.tsx's BarTrack rows use on screen (verified by
// reading those components directly, not guessed):
//   - TrendChart.tsx: areaPath fill "rgba(184,202,245,.45)" (SITE.lavender),
//     line/dots "#030302" (SITE.ink), gridlines "var(--border-default,#ece8e2)"
//     (SITE.grid), volume bars "rgba(3,3,2,.1)".
//   - Section.tsx's AI-assisted/human-handled BarTrack rows: AI-assisted
//     "#B8CAF5" (SITE.lavender), human-handled "#121318".
//
// These already matched before this change; what was wrong was pure size
// (560x160 / 420x160 px rendered at ~48mm/~50mm tall in the PDF — too small
// to read, per the user's reviewed page-3.jpg) and the AI-vs-human chart's
// thin bars, not the colors. Canvas sizes below are doubled+ and bar
// thickness increased so the PDF placement (see renderKPIDashboardSections)
// can be rendered meaningfully larger without blurring.
var (
	chartBG     = color.RGBA{255, 255, 255, 255}
	chartLine   = color.RGBA{3, 3, 2, 255}
	chartFill   = color.RGBA{184, 202, 245, 115} // .45 alpha of 255
	chartGrid   = color.RGBA{236, 232, 226, 255}
	chartVolume = color.RGBA{3, 3, 2, 26} // .1 alpha of 255
	chartAIBar  = color.RGBA{184, 202, 245, 255}
	chartHumBar = color.RGBA{18, 19, 24, 255}
)

// fillRect draws a solid rectangle [x0,x1) x [y0,y1) (y0 <= y1), clipped to
// img's bounds, to avoid repeating bounds checks at every call site below.
func fillRect(img *image.RGBA, x0, y0, x1, y1 int, c color.RGBA) {
	b := img.Bounds()
	if x0 < b.Min.X {
		x0 = b.Min.X
	}
	if y0 < b.Min.Y {
		y0 = b.Min.Y
	}
	if x1 > b.Max.X {
		x1 = b.Max.X
	}
	if y1 > b.Max.Y {
		y1 = b.Max.Y
	}
	for y := y0; y < y1; y++ {
		for x := x0; x < x1; x++ {
			img.Set(x, y, c)
		}
	}
}

// drawLineSegment draws a straight line of the given stroke thickness
// between two points using a basic DDA walk — enough fidelity for a small
// trend chart image, no anti-aliasing library needed.
func drawLineSegment(img *image.RGBA, x0, y0, x1, y1 float64, thickness int, c color.RGBA) {
	dx := x1 - x0
	dy := y1 - y0
	steps := int(absF(dx))
	if sy := int(absF(dy)); sy > steps {
		steps = sy
	}
	if steps == 0 {
		fillRect(img, int(x0)-thickness/2, int(y0)-thickness/2, int(x0)+thickness/2+1, int(y0)+thickness/2+1, c)
		return
	}
	xInc := dx / float64(steps)
	yInc := dy / float64(steps)
	x, y := x0, y0
	for i := 0; i <= steps; i++ {
		fillRect(img, int(x)-thickness/2, int(y)-thickness/2, int(x)+thickness/2+1, int(y)+thickness/2+1, c)
		x += xInc
		y += yInc
	}
}

func absF(v float64) float64 {
	if v < 0 {
		return -v
	}
	return v
}

// renderAITrendChartPNG draws points (KPIDashboard.AIActivity.Trend) as a
// line+soft-fill area chart, matching TrendChart.tsx's construction (a
// straight-segment line over a translucent fill, faint gridlines) closely
// enough to read as the same chart. Returns nil if points is empty — same
// "nothing to plot" behavior as TrendChart.tsx's own empty-state check,
// callers skip embedding the image in that case.
func renderAITrendChartPNG(points []AITrendPoint) []byte {
	if len(points) == 0 {
		return nil
	}
	// 2x TrendChart.tsx's own 560x160 viewBox (same 3.5:1 aspect, so the
	// PDF placement — see aiTrendChartW/H in http.go — scales up cleanly
	// without blurring at the larger on-page size).
	const w, h, pad = 1120, 320, 20
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	fillRect(img, 0, 0, w, h, chartBG)

	// Faint horizontal gridlines, same 4-line layout as the on-screen chart.
	for _, f := range []float64{0.2, 0.45, 0.7, 0.95} {
		y := int(float64(h) * f)
		fillRect(img, 0, y, w, y+2, chartGrid)
	}

	max := 1.0
	for _, p := range points {
		if v := float64(p.Value); v > max {
			max = v
		}
	}
	max *= 1.15

	n := len(points)
	stepX := float64(w-2*pad) / float64(maxInt(1, n-1))
	xy := make([][2]float64, n)
	for i, p := range points {
		x := float64(pad) + float64(i)*stepX
		y := float64(h-pad) - (float64(p.Value)/max)*float64(h-2*pad)
		xy[i] = [2]float64{x, y}
	}

	// Faint volume bars under the line, same as TrendChart.tsx's
	// "rgba(3,3,2,.1)" bars behind the area fill.
	barW := stepX * 0.42
	for i, p := range xy {
		bh := 20 + (float64(points[i].Value)/max)*28
		x0 := p[0] - barW/2
		fillRect(img, int(x0), h-pad-int(bh), int(x0+barW), h-pad, chartVolume)
	}

	// Soft fill under the line: for each segment, fill the vertical span
	// between the line and the baseline, column by column — a simple
	// approximation of the SVG area path, good enough at this image size.
	baseline := float64(h - pad)
	for i := 0; i < n-1; i++ {
		x0, y0 := xy[i][0], xy[i][1]
		x1, y1 := xy[i+1][0], xy[i+1][1]
		steps := maxInt(1, int(absF(x1-x0)))
		for s := 0; s <= steps; s++ {
			t := float64(s) / float64(steps)
			x := x0 + (x1-x0)*t
			y := y0 + (y1-y0)*t
			fillRect(img, int(x), int(y), int(x)+1, int(baseline), chartFill)
		}
	}

	// Line itself, on top of the fill — thicker stroke at this larger size.
	for i := 0; i < n-1; i++ {
		drawLineSegment(img, xy[i][0], xy[i][1], xy[i+1][0], xy[i+1][1], 4, chartLine)
	}
	// Point markers.
	for _, p := range xy {
		fillRect(img, int(p[0])-6, int(p[1])-6, int(p[0])+7, int(p[1])+7, chartLine)
	}

	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil
	}
	return buf.Bytes()
}

// renderAIVsHumanBarChartPNG draws a simple two-group bar chart comparing
// the "AI-assisted vs non-AI performance" section's two rates (trial
// booking rate, member conversion rate) for AI-assisted vs human-handled
// leads — the same two rows Section.tsx's BarTrack bars show on screen,
// as a bar-chart image instead of (in addition to) the existing table.
func renderAIVsHumanBarChartPNG(cmp AIVsHumanComparisonKPI) []byte {
	// Previously 420x160 with a 16px bar height — at the ~130x49.5mm size it
	// was placed at in the PDF, that rendered as near-invisible slivers (per
	// the user's reviewed page-3.jpg). Both the canvas and the bar/gap
	// thickness are roughly tripled here, and the PDF placement (see
	// aiVsHumanChartW/H in http.go) is enlarged to match this 3:1 aspect so
	// nothing gets stretched thin again.
	const w, h, pad = 900, 300, 28
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	fillRect(img, 0, 0, w, h, chartBG)

	rows := []struct {
		label     string
		ai, human float64
	}{
		{"Trial booking rate", cmp.AIAssisted.TrialBookedRate, cmp.HumanHandled.TrialBookedRate},
		{"Member conversion rate", cmp.AIAssisted.MemberRate, cmp.HumanHandled.MemberRate},
	}

	groupH := (h - 2*pad) / len(rows)
	// barH/topGap/midGap sized to fit two bars + gaps inside one groupH
	// (topGap + barH + midGap + barH <= groupH), with a little slack left
	// over as the group's bottom margin.
	barH := (groupH - 24) / 2
	topGap, midGap := 12, 12
	maxBarW := float64(w - 2*pad)

	for gi, row := range rows {
		groupTop := pad + gi*groupH + topGap
		// Faint full-width track behind each bar so a near-zero rate still
		// shows where 100% would be, same purpose as BarTrack's own
		// background pill on screen.
		fillRect(img, pad, groupTop, pad+int(maxBarW), groupTop+barH, chartGrid)
		aiW := int(maxBarW * clamp01(row.ai))
		fillRect(img, pad, groupTop, pad+maxInt(4, aiW), groupTop+barH, chartAIBar)
		// Human bar, just below, same track treatment.
		humTop := groupTop + barH + midGap
		fillRect(img, pad, humTop, pad+int(maxBarW), humTop+barH, chartGrid)
		humW := int(maxBarW * clamp01(row.human))
		fillRect(img, pad, humTop, pad+maxInt(4, humW), humTop+barH, chartHumBar)
	}

	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil
	}
	return buf.Bytes()
}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
