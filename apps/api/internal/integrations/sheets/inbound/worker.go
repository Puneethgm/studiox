// Package inbound polls each studio's configured, read-only third-party
// company Google Sheet for new lead rows and imports them into StudioX,
// which automatically triggers the WhatsApp autocontact automation via the
// existing outbox mechanism.
//
// This is intentionally separate from the outbound sheets.Worker: that one
// exports StudioX's own leads into a studio-owned tracker sheet; this one
// reads from an external company's sheet whose layout and ownership we don't
// control. We never write anything back to it — progress is tracked purely
// via a row-number watermark in our own database.
package inbound

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/projectx/api/internal/integrations/sheets"
	"github.com/projectx/api/internal/leads"
	"github.com/projectx/api/internal/platform/leaderlock"
)

const pollInterval = 15 * time.Second

// ignoreMonthFilter is an operator escape hatch for a one-time backfill of a
// studio's pre-existing sheet rows (all necessarily outside the current
// calendar month). Normal operation never sets this — leave it unset so the
// current-month guard below keeps protecting against reprocessing a studio's
// entire sheet history on every restart.
var ignoreMonthFilter = os.Getenv("SHEETS_IMPORT_IGNORE_MONTH_FILTER") == "true"

// Worker polls every studio's active external-sheet config on an interval,
// importing any row beyond the last-seen row number as a new lead.
type Worker struct {
	client  *sheets.Client
	repo    *leads.Repo
	log     *slog.Logger
	elector *leaderlock.Elector
}

func New(client *sheets.Client, repo *leads.Repo, log *slog.Logger, elector *leaderlock.Elector) *Worker {
	return &Worker{client: client, repo: repo, log: log, elector: elector}
}

func (w *Worker) Run(ctx context.Context) {
	if w.client == nil {
		w.log.Info("Sheets | External leads import worker disabled — configure Google Sheets credentials to enable",
			"component", "external_leads_sheet")
		return
	}
	w.log.Info("Sheets | External leads import worker started",
		"component", "external_leads_sheet", "poll_interval", pollInterval)

	w.leaderElectedTick(ctx)

	t := time.NewTicker(pollInterval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			w.log.Info("Sheets | External leads import worker stopping", "component", "external_leads_sheet")
			return
		case <-t.C:
			w.leaderElectedTick(ctx)
		}
	}
}

// leaderElectedTick runs tick only if this instance currently holds (or
// just acquired) this worker's leader lock (multi-instance-high-
// availability task 1.2) — the row-number watermark this worker advances
// is read-then-write, not an atomic claim, so N instances racing would
// each import the same new sheet rows as duplicate leads.
func (w *Worker) leaderElectedTick(ctx context.Context) {
	if w.elector.Elected(ctx, "external_leads_sheet") {
		w.tick(ctx)
	}
}

func (w *Worker) tick(ctx context.Context) {
	tCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	configs, err := w.repo.ListActiveExternalLeadsSheetSettings(tCtx)
	if err != nil {
		w.log.Warn("Sheets | External leads import worker — failed to list studio configs, will retry next poll",
			"component", "external_leads_sheet", "error", err.Error())
		return
	}

	imported := 0
	for _, cfg := range configs {
		n, err := w.importFromSheet(tCtx, cfg)
		if err != nil {
			w.log.Warn("Sheets | External leads import worker — failed to import from studio's external sheet",
				"component", "external_leads_sheet", "studio_id", cfg.StudioID, "error", err.Error())
			continue
		}
		imported += n
	}

	w.log.Info("Sheets | External leads import worker cycle complete",
		"component", "external_leads_sheet", "studios_checked", len(configs), "leads_imported", imported)
}

func (w *Worker) importFromSheet(ctx context.Context, cfg leads.ExternalLeadsSheetSettings) (int, error) {
	rows, err := w.client.ReadRows(ctx, cfg.SpreadsheetID, cfg.TabName)
	if err != nil {
		return 0, fmt.Errorf("read rows: %w", err)
	}
	if len(rows) == 0 {
		return 0, nil
	}

	lastImported, err := w.repo.GetExternalSheetImportWatermark(ctx, cfg.StudioID, cfg.SpreadsheetID, cfg.TabName)
	if err != nil {
		return 0, fmt.Errorf("get watermark: %w", err)
	}

	nameCol := columnIndex(cfg.NameColumn)
	firstNameCol := columnIndex(cfg.FirstNameColumn)
	lastNameCol := columnIndex(cfg.LastNameColumn)
	emailCol := columnIndex(cfg.EmailColumn)
	phoneCol := columnIndex(cfg.PhoneColumn)
	sourceCol := columnIndex(cfg.SourceColumn)
	notesCol := columnIndex(cfg.NotesColumn)
	dateCol := columnIndex(cfg.DateColumn)
	hotLeadCol := columnIndex(cfg.HotLeadColumn)
	trialPurchasedCol := columnIndex(cfg.TrialPurchasedColumn)
	now := time.Now()
	curYear, curMonth, _ := now.Date()

	var defaultCampaign *leads.Campaign
	imported := 0
	maxRowSeen := lastImported
	// Once a row is missing its phone, the watermark must stop advancing at
	// all — even for later rows that do have a phone. Without this, a single
	// poll that processes the stuck row and then a later good row would push
	// maxRowSeen past both, and since the next poll only looks at rows after
	// the watermark, the stuck row would never be looked at again: it'd be
	// silently and permanently dropped instead of retried once its phone
	// appears, which is what the per-row "don't advance past this row" logic
	// below is actually trying to guarantee.
	stuckOnMissingPhone := false

	for i, row := range rows {
		sheetRowNum := i + 2 // +2: header is row 1, data starts at row 2
		if sheetRowNum <= lastImported {
			continue
		}

		firstName, lastName := resolveName(row, nameCol, firstNameCol, lastNameCol)
		email := cell(row, emailCol)
		phone := cell(row, phoneCol)
		if firstName == "" && lastName == "" && email == "" && phone == "" {
			// Fully blank row — safe to mark "seen" so trailing blank rows
			// in the sheet don't hold the watermark back forever.
			if !stuckOnMissingPhone && sheetRowNum > maxRowSeen {
				maxRowSeen = sheetRowNum
			}
			continue
		}
		if phone == "" {
			// Row has some data but no phone yet. The Sheets API trims each
			// row to its last filled cell, so a row read while someone is
			// still typing it (name/email done, phone not yet) genuinely
			// comes back with no phone cell at all — not a mapping bug.
			// Deliberately don't advance the watermark past this row: the
			// next poll (15s later) re-reads it, and once a phone appears
			// it imports with everything filled in, rather than permanently
			// importing with a phone number that can never be messaged.
			stuckOnMissingPhone = true
			w.log.Warn("Sheets | External leads import worker — row has no phone, holding watermark until one appears",
				"component", "external_leads_sheet", "studio_id", cfg.StudioID, "row", sheetRowNum)
			continue
		}
		if !stuckOnMissingPhone && sheetRowNum > maxRowSeen {
			maxRowSeen = sheetRowNum
		}

		// Only import rows from the current calendar month, if a date column
		// is configured. A cell that doesn't parse is imported rather than
		// silently dropped — we'd rather over-import than lose a real lead
		// because of an unexpected date format.
		if dateCol >= 0 && !ignoreMonthFilter {
			if rowDate, ok := parseSheetDate(cell(row, dateCol)); ok {
				y, m, _ := rowDate.Date()
				if y != curYear || m != curMonth {
					continue
				}
			}
		}

		if defaultCampaign == nil {
			defaultCampaign, err = w.repo.GetOldestActiveCampaign(ctx, cfg.StudioID)
			if err != nil {
				return imported, fmt.Errorf("resolve default campaign: %w", err)
			}
		}

		// A row whose notes already say the lead was contacted (by this sheet's
		// own notes convention, or by a separate, older automation writing
		// into the same sheet) must never get a fresh auto-contact message —
		// unlike HOT LEAD?/Trial Purchased?, this isn't configurable per
		// studio because it reflects a fact about the row, not a routing rule.
		alreadyContacted := strings.EqualFold(strings.TrimSpace(cell(row, notesCol)), "contacted")

		// Some sheets accumulate more than one row for the same person over
		// time (re-captured by an older, unrelated automation and then again
		// through this import). Importing every row is fine for record-
		// keeping, but auto-messaging the same phone number twice is not —
		// skip the entire row once a lead with this phone already exists for
		// the studio, from this importer or any other source.
		existing, err := w.repo.ExistsLeadByPhone(ctx, cfg.StudioID, phone)
		if err != nil {
			w.log.Warn("Sheets | External leads import worker — failed to check for duplicate phone, importing anyway",
				"component", "external_leads_sheet", "studio_id", cfg.StudioID, "row", sheetRowNum, "error", err.Error())
		} else if existing {
			continue
		}

		source := cell(row, sourceCol)
		if source == "" {
			source = "external_sheet"
		}

		// HOT LEAD? is HOT/WARM/COLD in the sheet, or blank if not yet
		// categorized. Only an explicit HOT holds off auto-contact — COLD,
		// WARM, and a blank cell (uncategorized) all still get contacted
		// normally, since COLD leads are exactly the ones that need an
		// automated nudge, not a reason to skip them. Trial-purchased leads
		// never get auto-contacted either way.
		hotLeadRaw := strings.ToUpper(cell(row, hotLeadCol))
		hotLead := hotLeadRaw == "HOT" || hotLeadRaw == "WARM"
		trialPurchased := strings.EqualFold(cell(row, trialPurchasedCol), "YES")
		skipAutoContact := !cfg.AutoContactEnabled || trialPurchased || hotLeadRaw == "HOT" || alreadyContacted

		sheetID := cfg.ID
		lead := &leads.Lead{
			StudioID:        cfg.StudioID,
			CampaignID:      defaultCampaign.ID,
			FirstName:       firstName,
			LastName:        lastName,
			Email:           email,
			Phone:           phone,
			Source:          source,
			Notes:           cell(row, notesCol),
			HotLead:         hotLead,
			TrialPurchased:  trialPurchased,
			ExternalSheetID: &sheetID,
		}
		if trialPurchased {
			// Route straight into the trial pipeline instead of the default
			// "new" stage — they've already purchased a trial.
			lead.Status = leads.StatusTrialBooked
		}

		if err := w.repo.CreateLeadWithOutbox(ctx, lead, "lead_autocontact", skipAutoContact); err != nil {
			w.log.Warn("Sheets | External leads import worker — failed to create lead from sheet row",
				"component", "external_leads_sheet", "studio_id", cfg.StudioID, "row", sheetRowNum, "error", err.Error())
			continue
		}

		w.log.Info("Sheets | External leads import worker — imported lead",
			"component", "external_leads_sheet", "studio_id", cfg.StudioID, "row", sheetRowNum, "lead_id", lead.ID)
		imported++
	}

	if maxRowSeen > lastImported {
		if err := w.repo.SetExternalSheetImportWatermark(ctx, cfg.SpreadsheetID, cfg.TabName, cfg.StudioID, maxRowSeen); err != nil {
			return imported, fmt.Errorf("advance watermark: %w", err)
		}
	}

	return imported, nil
}

func resolveName(row []any, nameCol, firstNameCol, lastNameCol int) (firstName, lastName string) {
	if nameCol >= 0 {
		full := cell(row, nameCol)
		parts := strings.SplitN(full, " ", 2)
		firstName = parts[0]
		if len(parts) > 1 {
			lastName = parts[1]
		}
		return firstName, lastName
	}
	return cell(row, firstNameCol), cell(row, lastNameCol)
}

func cell(row []any, idx int) string {
	if idx < 0 || idx >= len(row) {
		return ""
	}
	return strings.TrimSpace(fmt.Sprintf("%v", row[idx]))
}

// sheetDateLayouts covers the date formats Google Sheets commonly renders
// a date-formatted cell as via the API's default FORMATTED_VALUE mode.
//
// Day-first (DD/MM/YYYY) layouts are listed before month-first (MM/DD/YYYY)
// ones: our external leads sheets use day-first ("17/11/2025 14:09:26"), and
// for day <= 12 the two are ambiguous, so the list order picks the winner.
var sheetDateLayouts = []string{
	"2/1/2006 15:04:05",
	"02/01/2006 15:04:05",
	"2/1/2006",
	"02/01/2006",
	"2006-01-02 15:04:05",
	"2006-01-02T15:04:05Z07:00",
	"2006-01-02",
	"2006/01/02",
	"2-Jan-2006",
	"Jan 2, 2006",
	"January 2, 2006",
	"1/2/2006 15:04:05",
	"1/2/2006",
}

// parseSheetDate tries each known layout in turn. Returns ok=false if the
// cell is empty or doesn't match any known format.
func parseSheetDate(raw string) (time.Time, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, false
	}
	for _, layout := range sheetDateLayouts {
		if t, err := time.Parse(layout, raw); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

// columnIndex converts a spreadsheet column letter ("A", "B", ..., "AA") into
// a zero-based index. Returns -1 for an empty/unset column.
func columnIndex(col string) int {
	col = strings.ToUpper(strings.TrimSpace(col))
	if col == "" {
		return -1
	}
	// Support a raw numeric index too, for flexibility.
	if n, err := strconv.Atoi(col); err == nil {
		return n
	}
	idx := 0
	for _, ch := range col {
		if ch < 'A' || ch > 'Z' {
			return -1
		}
		idx = idx*26 + int(ch-'A'+1)
	}
	return idx - 1
}
