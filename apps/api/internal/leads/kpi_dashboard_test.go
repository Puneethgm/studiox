package leads

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

// kpiTestFixture is a fresh studio/campaign/lead/channel/conversation
// set, isolated per test via a unique studio slug, so tests in this
// file never interfere with each other or with the shared fixture rows
// other packages' tests rely on.
type kpiTestFixture struct {
	pool           *pgxpool.Pool
	studioID       uuid.UUID
	leadID         uuid.UUID
	conversationID uuid.UUID
}

func setupKPITestFixture(t *testing.T) *kpiTestFixture {
	t.Helper()
	_ = godotenv.Load("../../../../.env")
	if os.Getenv("POSTGRES_PORT") == "" {
		t.Skip("skipping integration test; no DB env vars found")
	}
	dsn := fmt.Sprintf("postgres://%s:%s@%s:%s/%s?sslmode=disable",
		os.Getenv("POSTGRES_USER"), os.Getenv("POSTGRES_PASSWORD"),
		os.Getenv("POSTGRES_HOST"), os.Getenv("POSTGRES_PORT"), os.Getenv("POSTGRES_DB"))
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect to db: %v", err)
	}
	t.Cleanup(pool.Close)

	suffix := uuid.New().String()[:8]
	f := &kpiTestFixture{pool: pool}

	if err := pool.QueryRow(ctx, `
		INSERT INTO studios (slug, name, contact_email) VALUES ($1, $1, 'kpi-test@example.com') RETURNING id
	`, "kpi-test-"+suffix).Scan(&f.studioID); err != nil {
		t.Fatalf("seed studio: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM studios WHERE id = $1`, f.studioID) })

	var userID uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO users (studio_id, email, password_hash, role) VALUES ($1, $2, 'x', 'studio_admin') RETURNING id
	`, f.studioID, "kpi-admin-"+suffix+"@example.com").Scan(&userID); err != nil {
		t.Fatalf("seed user: %v", err)
	}

	var campaignID uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO campaigns (studio_id, slug, name, created_by) VALUES ($1, 'general', 'General', $2) RETURNING id
	`, f.studioID, userID).Scan(&campaignID); err != nil {
		t.Fatalf("seed campaign: %v", err)
	}

	if err := pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, email, phone, fitness_plan, status, hot_lead)
		VALUES ($1, $2, 'KPI Test Lead', $3, $4, 'General', 'new', false) RETURNING id
	`, f.studioID, campaignID, "kpi-lead-"+suffix+"@example.com", "+6591"+suffix[:6]).Scan(&f.leadID); err != nil {
		t.Fatalf("seed lead: %v", err)
	}

	var channelID uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO channel_accounts (studio_id, kind, external_id, display_handle, access_token_enc, status)
		VALUES ($1, 'whatsapp_meta', $2, 'kpi-test-handle', 'not-a-real-token', 'active') RETURNING id
	`, f.studioID, "kpi-ext-"+suffix).Scan(&channelID); err != nil {
		t.Fatalf("seed channel: %v", err)
	}

	var contactID uuid.UUID
	if err := pool.QueryRow(ctx, `
		INSERT INTO contact_identities (studio_id, lead_id, kind, value, display_name)
		VALUES ($1, $2, 'phone', $3, 'KPI Test Lead') RETURNING id
	`, f.studioID, f.leadID, "+6592"+suffix[:6]).Scan(&contactID); err != nil {
		t.Fatalf("seed contact identity: %v", err)
	}

	if err := pool.QueryRow(ctx, `
		INSERT INTO conversations (studio_id, channel_account_id, contact_identity_id, external_thread_id, lead_id)
		VALUES ($1, $2, $3, $4, $5) RETURNING id
	`, f.studioID, channelID, contactID, "kpi-thread-"+suffix, f.leadID).Scan(&f.conversationID); err != nil {
		t.Fatalf("seed conversation: %v", err)
	}

	return f
}

func (f *kpiTestFixture) insertMessage(t *testing.T, direction, sourceKind string, sentAt time.Time) {
	t.Helper()
	_, err := f.pool.Exec(context.Background(), `
		INSERT INTO messages (conversation_id, studio_id, direction, source_kind, body, sent_at)
		VALUES ($1, $2, $3, $4, 'test message', $5)
	`, f.conversationID, f.studioID, direction, sourceKind, sentAt)
	if err != nil {
		t.Fatalf("insert message: %v", err)
	}
}

// seedBroadcastSend creates a full broadcast_lists -> broadcast_contacts
// -> broadcast_campaigns -> outbound_jobs -> broadcast_campaign_recipients
// chain for one send on this fixture's own conversation (so its
// conversations.lead_id is already set to f.leadID, letting
// attribution tests exercise the real join). Returns the outbound
// job's conversation id, which equals f.conversationID.
func (f *kpiTestFixture) seedBroadcastSend(t *testing.T, channelKind, recipientStatus string, sentAt time.Time) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	suffix := uuid.New().String()[:8]

	var listID uuid.UUID
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO broadcast_lists (studio_id, name) VALUES ($1, 'KPI Test List') RETURNING id
	`, f.studioID).Scan(&listID); err != nil {
		t.Fatalf("seed broadcast_lists: %v", err)
	}

	var contactID uuid.UUID
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO broadcast_contacts (broadcast_list_id, name, phone) VALUES ($1, 'KPI Contact', $2) RETURNING id
	`, listID, "+6593"+suffix[:6]).Scan(&contactID); err != nil {
		t.Fatalf("seed broadcast_contacts: %v", err)
	}

	var campaignID uuid.UUID
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO broadcast_campaigns (studio_id, broadcast_list_id, body, scheduled_for, status, channel_kind)
		VALUES ($1, $2, 'Hello!', $3, 'completed', $4) RETURNING id
	`, f.studioID, listID, sentAt, channelKind).Scan(&campaignID); err != nil {
		t.Fatalf("seed broadcast_campaigns: %v", err)
	}

	var jobID int64
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO outbound_jobs (studio_id, conversation_id, body, source_kind, status, sent_at)
		VALUES ($1, $2, 'Hello!', 'automation', 'sent', $3) RETURNING id
	`, f.studioID, f.conversationID, sentAt).Scan(&jobID); err != nil {
		t.Fatalf("seed outbound_jobs: %v", err)
	}

	if _, err := f.pool.Exec(ctx, `
		INSERT INTO broadcast_campaign_recipients (campaign_id, broadcast_contact_id, status, outbound_job_id, enqueued_at)
		VALUES ($1, $2, $3, $4, $5)
	`, campaignID, contactID, recipientStatus, jobID, sentAt); err != nil {
		t.Fatalf("seed broadcast_campaign_recipients: %v", err)
	}

	return f.conversationID
}

// TestCountOutboundMessagesBySourceKind covers task 2.1.
func TestCountOutboundMessagesBySourceKind(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	mid := bounds.Start.Add(time.Hour)
	before := bounds.Start.Add(-time.Hour)

	f.insertMessage(t, "outbound", "ai", mid)
	f.insertMessage(t, "outbound", "ai", mid.Add(time.Minute))
	f.insertMessage(t, "outbound", "studio_user", mid)
	f.insertMessage(t, "inbound", "customer", mid) // inbound — must not be counted
	f.insertMessage(t, "outbound", "ai", before)   // outside the period — must not be counted

	counts, err := f.repo().CountOutboundMessagesBySourceKind(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("CountOutboundMessagesBySourceKind: %v", err)
	}
	if counts["ai"] != 2 {
		t.Errorf("counts[ai] = %d, want 2", counts["ai"])
	}
	if counts["studio_user"] != 1 {
		t.Errorf("counts[studio_user] = %d, want 1", counts["studio_user"])
	}
	if _, ok := counts["customer"]; ok {
		t.Errorf("counts should not include inbound customer messages, got %v", counts)
	}
}

// TestHumanHandoffRate covers task 2.2.
func TestHumanHandoffRate(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	mid := bounds.Start.Add(time.Hour)

	t.Run("all-AI conversation has 0% handoff", func(t *testing.T) {
		f.insertMessage(t, "outbound", "ai", mid)
		f.insertMessage(t, "outbound", "ai", mid.Add(time.Minute))
		rate, err := f.repo().HumanHandoffRate(context.Background(), f.studioID, bounds)
		if err != nil {
			t.Fatalf("HumanHandoffRate: %v", err)
		}
		if rate != 0 {
			t.Errorf("rate = %v, want 0", rate)
		}
	})

	t.Run("adding one studio_user message makes it 100% (only one conversation)", func(t *testing.T) {
		f.insertMessage(t, "outbound", "studio_user", mid.Add(2*time.Minute))
		rate, err := f.repo().HumanHandoffRate(context.Background(), f.studioID, bounds)
		if err != nil {
			t.Fatalf("HumanHandoffRate: %v", err)
		}
		if rate != 1 {
			t.Errorf("rate = %v, want 1 (the only conversation now has a human message)", rate)
		}
	})
}

// TestHumanHandoffRate_NoActivity_ReturnsZeroNotNaN covers the
// divide-by-zero guard.
func TestHumanHandoffRate_NoActivity_ReturnsZeroNotNaN(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	rate, err := f.repo().HumanHandoffRate(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("HumanHandoffRate: %v", err)
	}
	if rate != 0 {
		t.Errorf("rate = %v, want 0 for a studio with no outbound activity in the period", rate)
	}
}

// TestCountLeadsHandledByAIOnly covers task 2.3.
func TestCountLeadsHandledByAIOnly(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	mid := bounds.Start.Add(time.Hour)

	f.insertMessage(t, "outbound", "ai", mid)
	count, err := f.repo().CountLeadsHandledByAIOnly(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("CountLeadsHandledByAIOnly: %v", err)
	}
	if count != 1 {
		t.Errorf("count = %d, want 1 (the lead's only outbound message is AI-sourced)", count)
	}

	// Adding a human message to the SAME lead's conversation should
	// remove it from "handled by AI end-to-end".
	f.insertMessage(t, "outbound", "studio_user", mid.Add(time.Minute))
	count, err = f.repo().CountLeadsHandledByAIOnly(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("CountLeadsHandledByAIOnly (after human message): %v", err)
	}
	if count != 0 {
		t.Errorf("count = %d, want 0 once a human message exists for that lead", count)
	}
}

// TestGetAIActivityKPI covers task 2.4 — the assembled response struct.
func TestGetAIActivityKPI(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	mid := bounds.Start.Add(time.Hour)

	f.insertMessage(t, "outbound", "ai", mid)
	f.insertMessage(t, "outbound", "ai", mid.Add(time.Minute))

	kpi, err := f.repo().GetAIActivityKPI(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetAIActivityKPI: %v", err)
	}
	if kpi.AIRepliesSent != 2 {
		t.Errorf("AIRepliesSent = %d, want 2", kpi.AIRepliesSent)
	}
	if kpi.LeadsHandledByAI != 1 {
		t.Errorf("LeadsHandledByAI = %d, want 1", kpi.LeadsHandledByAI)
	}
	wantHours := 2 * aiHoursSavedPerReplyMinutes / 60
	if kpi.EstimatedHoursSaved != wantHours {
		t.Errorf("EstimatedHoursSaved = %v, want %v", kpi.EstimatedHoursSaved, wantHours)
	}
	if kpi.HumanHandoffRate != 0 {
		t.Errorf("HumanHandoffRate = %v, want 0", kpi.HumanHandoffRate)
	}
}

// repo constructs a *Repo bound to this fixture's pool — a tiny helper
// so each test doesn't repeat NewRepo's two-pool signature.
func (f *kpiTestFixture) repo() *Repo {
	return NewRepo(f.pool, f.pool)
}

// TestGetAnalytics_FunnelStagesAreCumulative reproduces the lead-conversion
// funnel bug: the "Trial booked" stage count must include every lead that
// ever reached trial_booked, not just leads whose CURRENT status still is
// trial_booked. Without the fix, a lead that progresses to 'member' drops
// out of TrialBookedLeads entirely, making TrialBookedLeads < MemberLeads
// and contradicting TrialToMemberRate (which already treats "reached
// trial" as trialLeads+memberLeads).
func TestGetAnalytics_FunnelStagesAreCumulative(t *testing.T) {
	f := setupKPITestFixture(t)
	ctx := context.Background()

	// f.leadID starts as 'new' (seeded by setupKPITestFixture); move it to
	// trial_booked so it stays there (never becomes a member).
	if _, err := f.pool.Exec(ctx, `UPDATE leads SET status = 'trial_booked' WHERE id = $1`, f.leadID); err != nil {
		t.Fatalf("mark f.leadID trial_booked: %v", err)
	}

	// Three more leads that went all the way to 'member' — each of these
	// also "passed through" trial_booked on the way, even though their
	// CURRENT status is 'member'.
	for i := 0; i < 3; i++ {
		f.seedLeadWithConversation(t, false, "member", time.Now())
	}

	summary, err := f.repo().GetAnalytics(ctx, f.studioID, 0, "", "")
	if err != nil {
		t.Fatalf("GetAnalytics: %v", err)
	}

	if summary.MemberLeads != 3 {
		t.Errorf("MemberLeads = %d, want 3", summary.MemberLeads)
	}
	// Cumulative: the 1 lead whose current status is trial_booked PLUS the
	// 3 leads that passed through trial_booked on their way to member.
	if summary.TrialBookedLeads != 4 {
		t.Errorf("TrialBookedLeads = %d, want 4 (cumulative: current trial_booked + member)", summary.TrialBookedLeads)
	}
	// The funnel must never show a later stage with MORE leads than an
	// earlier one.
	if summary.TrialBookedLeads < summary.MemberLeads {
		t.Errorf("funnel is non-monotonic: TrialBookedLeads (%d) < MemberLeads (%d)", summary.TrialBookedLeads, summary.MemberLeads)
	}
	// TrialBookedLeads must stay consistent with the already-cumulative
	// TrialToMemberRate denominator (trialLeads+memberLeads).
	wantPurchased := summary.TrialBookedLeads // same "reached trial or beyond" set
	if summary.PurchasedLeads != wantPurchased {
		t.Errorf("PurchasedLeads = %d, want %d (same as cumulative TrialBookedLeads)", summary.PurchasedLeads, wantPurchased)
	}
}

// TestGetBroadcastResponseStats covers task 3.1.
func TestGetBroadcastResponseStats(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	sentAt := bounds.Start.Add(time.Hour)

	// A send that gets a reply afterward — counts as sent AND responded.
	convID := f.seedBroadcastSend(t, "whatsapp", "enqueued", sentAt)
	f.insertMessageOnConversation(t, convID, "inbound", "customer", sentAt.Add(time.Minute))

	// A pending recipient (send never actually happened) must be
	// excluded from the denominator entirely.
	f.seedBroadcastSend(t, "whatsapp", "pending", sentAt)

	stats, err := f.repo().GetBroadcastResponseStats(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetBroadcastResponseStats: %v", err)
	}
	if len(stats) != 1 {
		t.Fatalf("stats = %+v, want exactly one channel (whatsapp)", stats)
	}
	if stats[0].Channel != "whatsapp" {
		t.Errorf("Channel = %q, want %q", stats[0].Channel, "whatsapp")
	}
	if stats[0].Sent != 1 {
		t.Errorf("Sent = %d, want 1 (the pending recipient must be excluded)", stats[0].Sent)
	}
	if stats[0].Responded != 1 {
		t.Errorf("Responded = %d, want 1", stats[0].Responded)
	}
	if stats[0].ResponseRate != 1 {
		t.Errorf("ResponseRate = %v, want 1", stats[0].ResponseRate)
	}
}

// TestGetBroadcastResponseStats_NoReply_NotCountedAsResponded covers
// the non-responding case explicitly.
func TestGetBroadcastResponseStats_NoReply_NotCountedAsResponded(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	sentAt := bounds.Start.Add(time.Hour)

	f.seedBroadcastSend(t, "email", "enqueued", sentAt)

	stats, err := f.repo().GetBroadcastResponseStats(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetBroadcastResponseStats: %v", err)
	}
	if len(stats) != 1 || stats[0].Sent != 1 || stats[0].Responded != 0 || stats[0].ResponseRate != 0 {
		t.Errorf("stats = %+v, want one email row with Sent=1 Responded=0 ResponseRate=0", stats)
	}
}

// TestGetBroadcastAttributedConversions covers task 3.2.
func TestGetBroadcastAttributedConversions(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	sentAt := bounds.Start.Add(time.Hour)

	convID := f.seedBroadcastSend(t, "whatsapp", "enqueued", sentAt)
	f.insertMessageOnConversation(t, convID, "inbound", "customer", sentAt.Add(time.Minute))

	// Before marking the lead trial_booked: no conversions yet.
	conv, err := f.repo().GetBroadcastAttributedConversions(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetBroadcastAttributedConversions: %v", err)
	}
	if conv.ResponseToTrial != 0 || conv.ResponseToMember != 0 {
		t.Errorf("conv = %+v, want both 0 before the lead converts", conv)
	}

	if _, err := f.pool.Exec(context.Background(), `UPDATE leads SET status = 'trial_booked' WHERE id = $1`, f.leadID); err != nil {
		t.Fatalf("mark lead trial_booked: %v", err)
	}

	conv, err = f.repo().GetBroadcastAttributedConversions(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetBroadcastAttributedConversions (after conversion): %v", err)
	}
	if conv.ResponseToTrial != 1 {
		t.Errorf("ResponseToTrial = %d, want 1", conv.ResponseToTrial)
	}
	if conv.ResponseToMember != 0 {
		t.Errorf("ResponseToMember = %d, want 0", conv.ResponseToMember)
	}
}

// TestGetBroadcastAttributedConversions_NoLinkedLead_NotAttributed
// covers design.md's "a response whose conversation has no linked lead
// is never attributed to either" requirement directly.
func TestGetBroadcastAttributedConversions_NoLinkedLead_NotAttributed(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	sentAt := bounds.Start.Add(time.Hour)

	// Detach the conversation from any lead before seeding the send —
	// simulates a broadcast contact who was never matched to a lead.
	if _, err := f.pool.Exec(context.Background(), `UPDATE conversations SET lead_id = NULL WHERE id = $1`, f.conversationID); err != nil {
		t.Fatalf("detach lead: %v", err)
	}
	if _, err := f.pool.Exec(context.Background(), `UPDATE leads SET status = 'trial_booked' WHERE id = $1`, f.leadID); err != nil {
		t.Fatalf("mark lead trial_booked: %v", err)
	}

	convID := f.seedBroadcastSend(t, "whatsapp", "enqueued", sentAt)
	f.insertMessageOnConversation(t, convID, "inbound", "customer", sentAt.Add(time.Minute))

	conv, err := f.repo().GetBroadcastAttributedConversions(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetBroadcastAttributedConversions: %v", err)
	}
	if conv.ResponseToTrial != 0 || conv.ResponseToMember != 0 {
		t.Errorf("conv = %+v, want both 0 — the responding conversation has no linked lead", conv)
	}
}

// insertMessageOnConversation is insertMessage generalized to an
// explicit conversation id, needed once broadcast tests start caring
// about which conversation a reply lands on.
func (f *kpiTestFixture) insertMessageOnConversation(t *testing.T, conversationID uuid.UUID, direction, sourceKind string, sentAt time.Time) {
	t.Helper()
	_, err := f.pool.Exec(context.Background(), `
		INSERT INTO messages (conversation_id, studio_id, direction, source_kind, body, sent_at)
		VALUES ($1, $2, $3, $4, 'test message', $5)
	`, conversationID, f.studioID, direction, sourceKind, sentAt)
	if err != nil {
		t.Fatalf("insert message: %v", err)
	}
}

// seedLeadWithConversation creates an additional lead (distinct from
// f.leadID) plus its own conversation, so Group 4 tests can control
// hot_lead/status/updated_at per lead independently and still have a
// real conversation to attach messages to for the AI-vs-human tests.
func (f *kpiTestFixture) seedLeadWithConversation(t *testing.T, hotLead bool, status string, updatedAt time.Time) (leadID, conversationID uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	suffix := uuid.New().String()[:8]

	var campaignID uuid.UUID
	if err := f.pool.QueryRow(ctx, `SELECT campaign_id FROM leads WHERE id = $1`, f.leadID).Scan(&campaignID); err != nil {
		t.Fatalf("lookup campaign id: %v", err)
	}

	if err := f.pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, email, phone, fitness_plan, status, hot_lead)
		VALUES ($1, $2, 'KPI Extra Lead', $3, $4, 'General', $5, $6) RETURNING id
	`, f.studioID, campaignID, "kpi-extra-"+suffix+"@example.com", "+6594"+suffix[:6], status, hotLead).Scan(&leadID); err != nil {
		t.Fatalf("seed extra lead: %v", err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE leads SET updated_at = $2 WHERE id = $1`, leadID, updatedAt); err != nil {
		t.Fatalf("set extra lead updated_at: %v", err)
	}

	var channelID uuid.UUID
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO channel_accounts (studio_id, kind, external_id, display_handle, access_token_enc, status)
		VALUES ($1, 'whatsapp_meta', $2, 'kpi-extra-handle', 'not-a-real-token', 'active') RETURNING id
	`, f.studioID, "kpi-extra-ext-"+suffix).Scan(&channelID); err != nil {
		t.Fatalf("seed extra channel: %v", err)
	}

	var contactID uuid.UUID
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO contact_identities (studio_id, lead_id, kind, value, display_name)
		VALUES ($1, $2, 'phone', $3, 'KPI Extra Lead') RETURNING id
	`, f.studioID, leadID, "+6595"+suffix[:6]).Scan(&contactID); err != nil {
		t.Fatalf("seed extra contact identity: %v", err)
	}

	if err := f.pool.QueryRow(ctx, `
		INSERT INTO conversations (studio_id, channel_account_id, contact_identity_id, external_thread_id, lead_id)
		VALUES ($1, $2, $3, $4, $5) RETURNING id
	`, f.studioID, channelID, contactID, "kpi-extra-thread-"+suffix, leadID).Scan(&conversationID); err != nil {
		t.Fatalf("seed extra conversation: %v", err)
	}

	return leadID, conversationID
}

// seedCampaign creates an additional campaign for f's studio, for
// TestGetCampaignConversionBreakdown's multi-campaign coverage.
func (f *kpiTestFixture) seedCampaign(t *testing.T, slug, name string) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	var userID uuid.UUID
	if err := f.pool.QueryRow(ctx, `SELECT created_by FROM campaigns LIMIT 1`).Scan(&userID); err != nil {
		t.Fatalf("lookup an existing created_by user: %v", err)
	}
	var campaignID uuid.UUID
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO campaigns (studio_id, slug, name, created_by) VALUES ($1, $2, $3, $4) RETURNING id
	`, f.studioID, slug, name, userID).Scan(&campaignID); err != nil {
		t.Fatalf("seed campaign %q: %v", slug, err)
	}
	return campaignID
}

// seedLeadForConversion inserts a lead with explicit campaign/source/
// referrer/status/created_at, for TestGetCampaignConversionBreakdown and
// TestGetPlatformConversionBreakdown, which need control over dimensions
// setupKPITestFixture/seedLeadWithConversation don't expose.
func (f *kpiTestFixture) seedLeadForConversion(t *testing.T, campaignID uuid.UUID, source, referrer, status string, createdAt time.Time) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	suffix := uuid.New().String()[:8]
	var leadID uuid.UUID
	if err := f.pool.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, email, phone, fitness_plan, source, referrer, status, hot_lead, created_at, updated_at)
		VALUES ($1, $2, 'KPI Conv Lead', $3, $4, 'General', $5, $6, $7, false, $8, $8) RETURNING id
	`, f.studioID, campaignID, "kpi-conv-"+suffix+"@example.com", "+6596"+suffix[:6], source, referrer, status, createdAt).Scan(&leadID); err != nil {
		t.Fatalf("seed conversion lead: %v", err)
	}
	return leadID
}

// TestGetCampaignConversionBreakdown covers the per-campaign breakdown
// added to LeadConversionKPI: each of the studio's own campaigns' leads
// created within bounds, with conversions counted among them, and a
// campaign with zero leads in the period still appearing (Total 0) rather
// than being dropped.
func TestGetCampaignConversionBreakdown(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	within := bounds.Start.Add(time.Hour)
	outside := bounds.Start.Add(-24 * time.Hour)

	// f's default "general" campaign already owns f.leadID (status 'new',
	// created "now" by setupKPITestFixture, so within the period); add one
	// more converted + one more unconverted lead within the period, plus
	// one lead outside the period that must not be counted at all.
	var generalCampaignID uuid.UUID
	if err := f.pool.QueryRow(context.Background(), `SELECT campaign_id FROM leads WHERE id = $1`, f.leadID).Scan(&generalCampaignID); err != nil {
		t.Fatalf("lookup f.leadID's campaign: %v", err)
	}
	f.seedLeadForConversion(t, generalCampaignID, "public_form", "", "trial_booked", within)
	f.seedLeadForConversion(t, generalCampaignID, "public_form", "", "new", within)
	f.seedLeadForConversion(t, generalCampaignID, "public_form", "", "member", outside)

	// A second campaign with zero leads in the period at all.
	emptyCampaignID := f.seedCampaign(t, "empty-camp", "Empty Campaign")

	breakdown, err := f.repo().GetCampaignConversionBreakdown(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetCampaignConversionBreakdown: %v", err)
	}

	byName := map[string]CampaignConversion{}
	for _, c := range breakdown {
		byName[c.Name] = c
	}

	general, ok := byName["General"]
	if !ok {
		t.Fatalf("breakdown = %+v, want a row for the General campaign", breakdown)
	}
	// Total: f.leadID + the two leads created within the period (the
	// fourth lead is outside bounds.Start and must be excluded).
	if general.Total != 3 {
		t.Errorf("General.Total = %d, want 3", general.Total)
	}
	if general.Converted != 1 {
		t.Errorf("General.Converted = %d, want 1", general.Converted)
	}
	wantRate := 1.0 / 3
	if general.Rate != wantRate {
		t.Errorf("General.Rate = %v, want %v", general.Rate, wantRate)
	}

	empty, ok := byName["Empty Campaign"]
	if !ok {
		t.Fatalf("breakdown = %+v, want a zero-lead row for Empty Campaign too", breakdown)
	}
	if empty.Total != 0 || empty.Converted != 0 || empty.Rate != 0 {
		t.Errorf("Empty Campaign = %+v, want all zero", empty)
	}
	_ = emptyCampaignID
}

// TestGetPlatformConversionBreakdown covers the per-traffic-source
// breakdown added to LeadConversionKPI — same source/referrer
// classification AnalyticsSummary's ByPlatform already uses, but bounded
// to the KPI dashboard's period instead of all-time.
func TestGetPlatformConversionBreakdown(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	within := bounds.Start.Add(time.Hour)
	outside := bounds.Start.Add(-24 * time.Hour)

	var campaignID uuid.UUID
	if err := f.pool.QueryRow(context.Background(), `SELECT campaign_id FROM leads WHERE id = $1`, f.leadID).Scan(&campaignID); err != nil {
		t.Fatalf("lookup f.leadID's campaign: %v", err)
	}

	f.seedLeadForConversion(t, campaignID, "instagram_dm", "", "member", within)
	f.seedLeadForConversion(t, campaignID, "", "https://www.google.com/search", "new", within)
	f.seedLeadForConversion(t, campaignID, "instagram_dm", "", "new", outside) // outside period — excluded

	breakdown, err := f.repo().GetPlatformConversionBreakdown(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetPlatformConversionBreakdown: %v", err)
	}

	byPlatform := map[string]PlatformConversion{}
	for _, p := range breakdown {
		byPlatform[p.Platform] = p
	}

	ig, ok := byPlatform["Instagram"]
	if !ok {
		t.Fatalf("breakdown = %+v, want an Instagram row", breakdown)
	}
	if ig.Total != 1 {
		t.Errorf("Instagram.Total = %d, want 1 (the out-of-period lead must be excluded)", ig.Total)
	}
	if ig.Converted != 1 {
		t.Errorf("Instagram.Converted = %d, want 1", ig.Converted)
	}
	if ig.Rate != 1 {
		t.Errorf("Instagram.Rate = %v, want 1", ig.Rate)
	}

	google, ok := byPlatform["Google / SEO"]
	if !ok {
		t.Fatalf("breakdown = %+v, want a Google / SEO row", breakdown)
	}
	if google.Total != 1 || google.Converted != 0 {
		t.Errorf("Google / SEO = %+v, want Total 1 Converted 0", google)
	}
}

// TestGetLeadConversionKPI_IncludesByCampaignAndByPlatform covers the
// additive fields on LeadConversionKPI itself (not just the standalone
// breakdown functions) — the KPI dashboard endpoint must actually surface
// both breakdowns alongside the existing hot/cold/trial-to-member buckets.
func TestGetLeadConversionKPI_IncludesByCampaignAndByPlatform(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	within := bounds.Start.Add(time.Hour)

	var campaignID uuid.UUID
	if err := f.pool.QueryRow(context.Background(), `SELECT campaign_id FROM leads WHERE id = $1`, f.leadID).Scan(&campaignID); err != nil {
		t.Fatalf("lookup f.leadID's campaign: %v", err)
	}
	f.seedLeadForConversion(t, campaignID, "instagram_dm", "", "trial_booked", within)

	kpi, err := f.repo().GetLeadConversionKPI(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetLeadConversionKPI: %v", err)
	}
	if len(kpi.ByCampaign) == 0 {
		t.Errorf("ByCampaign is empty, want at least the studio's own campaign")
	}
	if len(kpi.ByPlatform) == 0 {
		t.Errorf("ByPlatform is empty, want at least the Instagram row")
	}
	foundInstagram := false
	for _, p := range kpi.ByPlatform {
		if p.Platform == "Instagram" {
			foundInstagram = true
			if p.Total < 1 {
				t.Errorf("Instagram.Total = %d, want >= 1", p.Total)
			}
		}
	}
	if !foundInstagram {
		t.Errorf("ByPlatform = %+v, want an Instagram row", kpi.ByPlatform)
	}
}

// TestGetLeadConversionKPI covers task 4.1.
func TestGetLeadConversionKPI(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	within := bounds.Start.Add(time.Hour)
	outside := bounds.Start.Add(-24 * time.Hour)

	// f.leadID itself: cold (hot_lead=false by default), left as 'new' —
	// contributes to ColdToTrial.Total but not .Converted.

	hotLeadID, _ := f.seedLeadWithConversation(t, true, "trial_booked", within)
	_ = hotLeadID
	coldLeadOutsideID, _ := f.seedLeadWithConversation(t, false, "trial_booked", outside)
	_ = coldLeadOutsideID
	memberLeadID, _ := f.seedLeadWithConversation(t, true, "member", within)
	_ = memberLeadID

	kpi, err := f.repo().GetLeadConversionKPI(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetLeadConversionKPI: %v", err)
	}

	// Hot bucket: f.leadID is cold, so hot total = hotLeadID + memberLeadID = 2;
	// both converted within the period (trial_booked and member both count
	// as "reached trial" per AnalyticsSummary's existing PurchasedLeads
	// convention: status IN (trial_booked, member)).
	if kpi.HotToTrial.Total != 2 {
		t.Errorf("HotToTrial.Total = %d, want 2", kpi.HotToTrial.Total)
	}
	if kpi.HotToTrial.Converted != 2 {
		t.Errorf("HotToTrial.Converted = %d, want 2", kpi.HotToTrial.Converted)
	}

	// Cold bucket: f.leadID (new) + coldLeadOutsideID (trial_booked but
	// outside the period) = 2 total, 0 converted within the period.
	if kpi.ColdToTrial.Total != 2 {
		t.Errorf("ColdToTrial.Total = %d, want 2", kpi.ColdToTrial.Total)
	}
	if kpi.ColdToTrial.Converted != 0 {
		t.Errorf("ColdToTrial.Converted = %d, want 0 (the only cold trial_booked lead is outside the period)", kpi.ColdToTrial.Converted)
	}

	// Trial-to-member: purchasedTotal = all 3 "purchased" leads
	// (hotLeadID, coldLeadOutsideID, memberLeadID); only memberLeadID
	// reached 'member' within the period.
	if kpi.TrialToMember.Total != 3 {
		t.Errorf("TrialToMember.Total = %d, want 3", kpi.TrialToMember.Total)
	}
	if kpi.TrialToMember.Converted != 1 {
		t.Errorf("TrialToMember.Converted = %d, want 1", kpi.TrialToMember.Converted)
	}
}

// TestGetAIVsHumanComparisonKPI covers task 4.2.
func TestGetAIVsHumanComparisonKPI(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodDay, time.Now())
	mid := bounds.Start.Add(time.Hour)

	// f.leadID: one AI message among several human ones — must still
	// classify as AI-assisted (any AI message is enough).
	f.insertMessage(t, "outbound", "studio_user", mid)
	f.insertMessage(t, "outbound", "ai", mid.Add(time.Minute))
	f.insertMessage(t, "outbound", "studio_user", mid.Add(2*time.Minute))
	if _, err := f.pool.Exec(context.Background(), `UPDATE leads SET status = 'trial_booked' WHERE id = $1`, f.leadID); err != nil {
		t.Fatalf("mark f.leadID trial_booked: %v", err)
	}

	// A second lead, human-only.
	humanLeadID, humanConvID := f.seedLeadWithConversation(t, false, "member", mid)
	f.insertMessageOnConversation(t, humanConvID, "outbound", "studio_user", mid)
	_ = humanLeadID

	// A third lead with zero outbound messages in the period — must be
	// excluded from the comparison entirely.
	f.seedLeadWithConversation(t, false, "new", mid)

	cmp, err := f.repo().GetAIVsHumanComparisonKPI(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetAIVsHumanComparisonKPI: %v", err)
	}
	if cmp.AIAssisted.Leads != 1 {
		t.Errorf("AIAssisted.Leads = %d, want 1", cmp.AIAssisted.Leads)
	}
	if cmp.AIAssisted.TrialBookedRate != 1 {
		t.Errorf("AIAssisted.TrialBookedRate = %v, want 1", cmp.AIAssisted.TrialBookedRate)
	}
	if cmp.HumanHandled.Leads != 1 {
		t.Errorf("HumanHandled.Leads = %d, want 1 (the zero-message lead must be excluded)", cmp.HumanHandled.Leads)
	}
	if cmp.HumanHandled.MemberRate != 1 {
		t.Errorf("HumanHandled.MemberRate = %v, want 1", cmp.HumanHandled.MemberRate)
	}
}

// TestGetAIActivityTrend covers the trend chart's bucketing: 12 buckets
// always returned, in-period messages land in the right bucket, and
// out-of-period messages never show up at all.
func TestGetAIActivityTrend(t *testing.T) {
	f := setupKPITestFixture(t)
	bounds := ComputePeriodBounds(PeriodWeek, time.Now())

	// Two AI messages near the very start of the week (bucket 0) and one
	// near the very end (last bucket) — plus a non-AI message and one
	// outside the period, both of which must never be counted.
	f.insertMessage(t, "outbound", "ai", bounds.Start.Add(time.Minute))
	f.insertMessage(t, "outbound", "ai", bounds.Start.Add(2*time.Minute))
	f.insertMessage(t, "outbound", "ai", bounds.End.Add(-time.Minute))
	f.insertMessage(t, "outbound", "studio_user", bounds.Start.Add(time.Minute))
	f.insertMessage(t, "outbound", "ai", bounds.Start.Add(-time.Hour))

	trend, err := f.repo().GetAIActivityTrend(context.Background(), f.studioID, bounds)
	if err != nil {
		t.Fatalf("GetAIActivityTrend: %v", err)
	}
	if len(trend) != 12 {
		t.Fatalf("len(trend) = %d, want 12 buckets always", len(trend))
	}
	total := 0
	for _, p := range trend {
		total += p.Value
	}
	if total != 3 {
		t.Errorf("sum of trend values = %d, want 3 (only the 3 in-period AI outbound messages)", total)
	}
	if trend[0].Value != 2 {
		t.Errorf("trend[0].Value = %d, want 2 (the two messages right at the start of the period)", trend[0].Value)
	}
	if trend[11].Value != 1 {
		t.Errorf("trend[11].Value = %d, want 1 (the message right at the end of the period)", trend[11].Value)
	}
}
