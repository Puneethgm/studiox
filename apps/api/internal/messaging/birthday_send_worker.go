package messaging

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/projectx/api/internal/leads"
	"github.com/projectx/api/internal/platform/leaderlock"
)

// birthdaySendTickInterval is much finer than
// BirthdayApprovalWorker's once/day cadence
// (internal/leads/birthday_approval_worker.go — that one just has to
// notice "tomorrow's" birthdays once a day) because this worker now has to
// catch each studio's configured local send-time (studios.birthday_send_hour
// /_minute, evaluated in availability_timezone) reasonably promptly after
// it passes, not up to a day late. Re-querying every tick is safe and
// cheap: ListApprovedBirthdayApprovalsDue's SQL itself re-evaluates the
// time gate per studio, and actually sending is deduped by the
// 'approved' -> 'sent' status flip (plus the DB's (lead_id, scheduled_date)
// unique constraint) — not by anything this worker tracks in memory — so
// polling this often never risks a double-send.
const birthdaySendTickInterval = 15 * time.Minute

// BirthdaySendWorker polls every birthdaySendTickInterval and does two
// things:
//  1. Dispatches every 'approved' birthday_approvals row that's actually
//     due — either its scheduled_date already passed (outage catch-up) or
//     it's today's and the studio's configured local send-time has arrived
//     (see ListApprovedBirthdayApprovalsDue) — via the same
//     conversation-resolve + EnqueueOutbound path BroadcastWorker uses
//     (see broadcast_worker.go), never a second send mechanism.
//  2. Expires any 'pending' row whose scheduled_date has already passed —
//     the owner didn't act in time, so it must never auto-send later.
//
// This worker lives in `messaging`, not `leads`, purely because sending
// requires messaging's Service/Repo (conversation + outbound_jobs) and
// messaging already imports leads (see autocontact_worker.go) — the
// reverse import would be a cycle.
type BirthdaySendWorker struct {
	leadsRepo *leads.Repo
	msgRepo   *Repo
	msgSvc    *Service
	log       *slog.Logger
	elector   *leaderlock.Elector
}

func NewBirthdaySendWorker(leadsRepo *leads.Repo, msgRepo *Repo, msgSvc *Service, log *slog.Logger, elector *leaderlock.Elector) *BirthdaySendWorker {
	return &BirthdaySendWorker{leadsRepo: leadsRepo, msgRepo: msgRepo, msgSvc: msgSvc, log: log, elector: elector}
}

// leaderElectedTick runs tick only if this instance currently holds (or
// just acquired) this worker's leader lock (multi-instance-high-
// availability task 1.2) — without it, N API instances would each send
// the same birthday message.
func (w *BirthdaySendWorker) leaderElectedTick(ctx context.Context) {
	if w.elector.Elected(ctx, "birthday_send") {
		w.tick(ctx)
	}
}

func (w *BirthdaySendWorker) Run(ctx context.Context) {
	w.log.Info("Birthday send worker started", "component", "birthday_send", "tick_interval", birthdaySendTickInterval)

	w.leaderElectedTick(ctx)

	t := time.NewTicker(birthdaySendTickInterval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			w.log.Info("Birthday send worker stopping", "component", "birthday_send")
			return
		case <-t.C:
			w.leaderElectedTick(ctx)
		}
	}
}

func (w *BirthdaySendWorker) tick(ctx context.Context) {
	today := time.Now()

	if n, err := w.leadsRepo.ExpireStalePendingBirthdayApprovals(ctx, today); err != nil {
		w.log.Warn("Birthday send — expiring stale pending approvals failed", "component", "birthday_send", "error", err.Error())
	} else if n > 0 {
		w.log.Info("Birthday send — expired stale pending approvals", "component", "birthday_send", "count", n)
	}

	due, err := w.leadsRepo.ListApprovedBirthdayApprovalsDue(ctx, today)
	if err != nil {
		w.log.Error("Birthday send — list approved approvals due failed", "component", "birthday_send", "error", err.Error())
		return
	}

	sent := 0
	for _, approval := range due {
		if err := w.sendOne(ctx, approval); err != nil {
			w.log.Warn("Birthday send — failed to send, will retry next tick", "component", "birthday_send",
				"approval_id", approval.ID, "studio_id", approval.StudioID, "lead_id", approval.LeadID, "error", err.Error())
			continue
		}
		sent++
	}
	if sent > 0 {
		w.log.Info("Birthday send — dispatched approved messages", "component", "birthday_send", "count", sent)
	}
}

func (w *BirthdaySendWorker) sendOne(ctx context.Context, approval leads.BirthdayApproval) error {
	channelKind := w.resolveWhatsAppChannelKind(ctx, approval.StudioID)
	if channelKind == "" {
		return fmt.Errorf("no active WhatsApp channel for studio")
	}

	conv, err := w.msgRepo.GetConversationByLeadID(ctx, approval.StudioID, approval.LeadID)
	if err != nil {
		return fmt.Errorf("get conversation: %w", err)
	}
	if conv == nil {
		if approval.LeadPhone == "" {
			return fmt.Errorf("lead has no phone and no existing conversation")
		}
		conv, err = w.msgSvc.CreateConversation(ctx, approval.StudioID, CreateConversationInput{
			ChannelKind:  channelKind,
			ContactValue: approval.LeadPhone,
			DisplayName:  approval.LeadName,
			LeadID:       &approval.LeadID,
		})
		if err != nil {
			return fmt.Errorf("create conversation: %w", err)
		}
	}

	var attachments []Attachment
	if approval.ImageURL != "" {
		attachments = []Attachment{{Type: "image", URL: approval.ImageURL}}
	}

	if _, err := w.msgRepo.EnqueueOutbound(ctx, OutboundJob{
		StudioID:       approval.StudioID,
		ConversationID: conv.ID,
		Body:           approval.MessageBody,
		Attachments:    attachments,
		SourceKind:     SourceAutomation,
		SourceRef:      fmt.Sprintf("birthday_approval:%s", approval.ID),
	}); err != nil {
		return fmt.Errorf("enqueue outbound: %w", err)
	}

	if err := w.leadsRepo.MarkBirthdayApprovalSent(ctx, approval.ID); err != nil {
		return fmt.Errorf("mark approval sent: %w", err)
	}
	if err := w.leadsRepo.MarkLeadBirthdayNotifiedYear(ctx, approval.LeadID, approval.ScheduledDate.Year()); err != nil {
		w.log.Warn("Birthday send — sent but failed to mark lead's notified year (may re-notify next year's check early)",
			"component", "birthday_send", "lead_id", approval.LeadID, "error", err.Error())
	}
	return nil
}

// resolveWhatsAppChannelKind mirrors BroadcastWorker.resolveChannelKind's
// WhatsApp branch (broadcast_worker.go) — prefer the Meta Cloud API, fall
// back to WhatsApp Web (QR). Returns "" if neither is active.
func (w *BirthdaySendWorker) resolveWhatsAppChannelKind(ctx context.Context, studioID uuid.UUID) ChannelKind {
	if _, err := w.msgRepo.GetActiveChannelByKind(ctx, studioID, KindWhatsAppMeta); err == nil {
		return KindWhatsAppMeta
	}
	if _, err := w.msgRepo.GetActiveChannelByKind(ctx, studioID, KindWhatsAppWeb); err == nil {
		return KindWhatsAppWeb
	}
	return ""
}
