package leads

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/projectx/api/internal/platform/leaderlock"
	"github.com/projectx/api/internal/platform/mail"
	"github.com/projectx/api/internal/studios"
)

// birthdayApprovalTickInterval mirrors audit.RetentionWorker's once/day
// ticker shape (internal/platform/audit/retention_worker.go) — this is a
// daily batch job, not a tight poll, so there's no need for
// followup_digest's 1-minute cadence.
const birthdayApprovalTickInterval = 24 * time.Hour

// BirthdayApprovalWorker runs once/day, finds every lead across every
// studio whose date_of_birth is tomorrow, renders that studio's
// birthday_message_template into a pending birthday_approvals row per
// lead, and emails the studio owner ONE digest listing all of them —
// mirroring FollowupDigestWorker's shape. Nothing sends automatically: see
// messaging.BirthdaySendWorker for the separate worker that only dispatches
// rows the owner has approved.
type BirthdayApprovalWorker struct {
	leadsRepo   *Repo
	studiosRepo *studios.Repo
	mailer      *mail.Sender
	frontendURL string
	log         *slog.Logger
	elector     *leaderlock.Elector
}

func NewBirthdayApprovalWorker(leadsRepo *Repo, studiosRepo *studios.Repo, mailer *mail.Sender, frontendURL string, log *slog.Logger, elector *leaderlock.Elector) *BirthdayApprovalWorker {
	return &BirthdayApprovalWorker{leadsRepo: leadsRepo, studiosRepo: studiosRepo, mailer: mailer, frontendURL: frontendURL, log: log, elector: elector}
}

// leaderElectedTick runs tick only if this instance currently holds (or
// just acquired) this worker's leader lock (multi-instance-high-
// availability task 1.2) — without it, N API instances would each create
// the same approval rows and send the owner N digest emails.
func (w *BirthdayApprovalWorker) leaderElectedTick(ctx context.Context) {
	if w.elector.Elected(ctx, "birthday_approval") {
		w.tick(ctx)
	}
}

func (w *BirthdayApprovalWorker) Run(ctx context.Context) {
	// Approval rows must exist in the UI regardless of whether SMTP is
	// configured — the owner-facing review queue is the core of this
	// feature, the digest email is just a heads-up on top of it. Only the
	// email step itself is skipped (and logged) when the mailer is off.
	if w.mailer == nil || !w.mailer.Enabled() {
		w.log.Warn("Birthday approval worker starting WITHOUT email digests — SMTP not configured; approvals will still be created and visible in the admin UI", "component", "birthday_approval")
	}
	w.log.Info("Birthday approval worker started", "component", "birthday_approval", "tick_interval", birthdayApprovalTickInterval)

	w.leaderElectedTick(ctx)

	t := time.NewTicker(birthdayApprovalTickInterval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			w.log.Info("Birthday approval worker stopping", "component", "birthday_approval")
			return
		case <-t.C:
			w.leaderElectedTick(ctx)
		}
	}
}

func (w *BirthdayApprovalWorker) tick(ctx context.Context) {
	list, err := w.studiosRepo.List(ctx)
	if err != nil {
		w.log.Error("Birthday approval — list studios failed", "component", "birthday_approval", "error", err.Error())
		return
	}
	tomorrow := time.Now().AddDate(0, 0, 1)
	for _, studio := range list {
		if err := w.processForStudio(ctx, studio, tomorrow); err != nil {
			w.log.Warn("Birthday approval — processing failed for studio, continuing", "component", "birthday_approval",
				"studio_id", studio.ID, "error", err.Error())
		}
	}
}

func (w *BirthdayApprovalWorker) processForStudio(ctx context.Context, studio studios.Studio, tomorrow time.Time) error {
	tmpl, err := w.studiosRepo.GetBirthdayTemplate(ctx, studio.ID)
	if err != nil {
		return fmt.Errorf("get birthday template: %w", err)
	}
	if strings.TrimSpace(tmpl.MessageTemplate) == "" {
		return nil // studio hasn't set up a birthday template yet
	}

	birthdayLeads, err := w.leadsRepo.FindLeadsWithBirthdayOn(ctx, studio.ID, int(tomorrow.Month()), tomorrow.Day(), tomorrow.Year())
	if err != nil {
		return fmt.Errorf("find leads with birthday tomorrow: %w", err)
	}
	if len(birthdayLeads) == 0 {
		return nil
	}

	items := make([]mail.BirthdayApprovalItem, 0, len(birthdayLeads))
	for _, l := range birthdayLeads {
		body := renderBirthdayTemplate(tmpl.MessageTemplate, studio.Name, l)
		created, err := w.leadsRepo.CreateBirthdayApproval(ctx, studio.ID, l.ID, tomorrow, body, tmpl.ImageURL)
		if err != nil {
			w.log.Warn("Birthday approval — failed to create approval row, skipping lead",
				"component", "birthday_approval", "studio_id", studio.ID, "lead_id", l.ID, "error", err.Error())
			continue
		}
		if !created {
			continue // already created on a previous run — don't re-email it
		}
		name := strings.TrimSpace(l.Name)
		if name == "" {
			name = l.Phone
		}
		items = append(items, mail.BirthdayApprovalItem{
			LeadName:    name,
			MessageBody: body,
			ApprovalURL: fmt.Sprintf("%s/admin/studios/%s/birthdays", strings.TrimRight(w.frontendURL, "/"), studio.ID),
		})
	}
	if len(items) == 0 {
		return nil // every row already existed from a previous run — no new email needed
	}

	// The approvals themselves are already created above and visible in the
	// admin UI regardless of what happens below — email is a notification on
	// top, never a precondition for the review queue existing.
	if w.mailer == nil || !w.mailer.Enabled() {
		w.log.Info("Birthday approval rows created — digest email skipped (SMTP not configured)",
			"component", "birthday_approval", "studio_id", studio.ID, "count", len(items))
		return nil
	}
	if studio.ContactEmail == "" {
		w.log.Info("Birthday approval rows created — digest email skipped (studio has no contact email)",
			"component", "birthday_approval", "studio_id", studio.ID, "count", len(items))
		return nil
	}

	approvalsLink := fmt.Sprintf("%s/admin/studios/%s/birthdays", strings.TrimRight(w.frontendURL, "/"), studio.ID)
	if err := w.mailer.SendBirthdayApprovalDigest(studio.ContactEmail, studio.Name, items, approvalsLink); err != nil {
		return fmt.Errorf("send email: %w", err)
	}
	w.log.Info("Birthday approval digest sent", "component", "birthday_approval", "studio_id", studio.ID, "count", len(items))
	return nil
}

// renderBirthdayTemplate substitutes {{lead_first_name}}, {{lead_name}} and
// {{studio_name}} — same placeholder convention as messaging's
// renderGreeting (internal/messaging/autocontact_worker.go), kept as its
// own small copy here rather than importing messaging (which already
// imports leads — importing it back would be a cycle).
func renderBirthdayTemplate(template, studioName string, l Lead) string {
	body := template
	body = strings.ReplaceAll(body, "{{studio_name}}", studioName)
	body = strings.ReplaceAll(body, "{{lead_name}}", l.Name)
	body = strings.ReplaceAll(body, "{{lead_first_name}}", firstNameOf(l))
	return body
}

// firstNameOf returns l.FirstName if set, otherwise the first word of
// l.Name — same fallback messaging.firstName() uses on the full Name field.
func firstNameOf(l Lead) string {
	if strings.TrimSpace(l.FirstName) != "" {
		return l.FirstName
	}
	parts := strings.SplitN(strings.TrimSpace(l.Name), " ", 2)
	if len(parts) > 0 {
		return parts[0]
	}
	return l.Name
}
