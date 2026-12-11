package messaging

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

// TestRecordToolCallAudit_RealRow covers task 7.4: a real tool call
// (success and failure both) produces a queryable audit row.
func TestRecordToolCallAudit_RealRow(t *testing.T) {
	repo, pool, studioID, conversationID := setupPendingRepliesTest(t)
	ctx := context.Background()

	errMsg := "class full"
	if err := repo.RecordToolCallAudit(ctx, conversationID, studioID, "create_booking",
		[]byte(`{"user_id":"u1","event_id":"evt1"}`), nil, &errMsg); err != nil {
		t.Fatalf("RecordToolCallAudit (failure case): %v", err)
	}
	if err := repo.RecordToolCallAudit(ctx, conversationID, studioID, "check_availability",
		[]byte(`{"from":0,"to":1000}`), []byte(`[{"_id":"evt1"}]`), nil); err != nil {
		t.Fatalf("RecordToolCallAudit (success case): %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM tool_call_audit WHERE conversation_id = $1`, conversationID)
	})

	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM tool_call_audit WHERE conversation_id = $1`, conversationID).Scan(&count); err != nil {
		t.Fatalf("count rows: %v", err)
	}
	if count != 2 {
		t.Errorf("expected 2 audit rows, got %d", count)
	}

	var tool string
	var errCol *string
	if err := pool.QueryRow(ctx, `SELECT tool, error FROM tool_call_audit WHERE conversation_id = $1 AND tool = 'create_booking'`, conversationID).
		Scan(&tool, &errCol); err != nil {
		t.Fatalf("query failure row: %v", err)
	}
	if errCol == nil || *errCol != "class full" {
		t.Errorf("error column = %v, want %q", errCol, "class full")
	}
}

// setupLeadConversationTest finds (or needs) a conversation with a
// non-null lead_id — CountRecentToolCallsForLead joins through
// conversations.lead_id, so a lead-less conversation (setup
// PendingRepliesTest's "any conversation" pick) isn't suitable here.
func setupLeadConversationTest(t *testing.T) (*Repo, *pgxpool.Pool, uuid.UUID, uuid.UUID, uuid.UUID) {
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

	var studioID, conversationID, leadID uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT studio_id, id, lead_id FROM conversations WHERE lead_id IS NOT NULL LIMIT 1`).
		Scan(&studioID, &conversationID, &leadID); err != nil {
		t.Skip("skipping test; no conversation with a linked lead found in DB")
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM tool_call_audit WHERE conversation_id = $1`, conversationID)
	})

	return &Repo{pool: pool}, pool, studioID, conversationID, leadID
}

// TestCountRecentToolCallsForLead covers expand-ai-reply-tools task 4.1:
// a row inside the window counts, a row outside the window (inserted
// with an explicit, backdated created_at) does not.
func TestCountRecentToolCallsForLead(t *testing.T) {
	repo, pool, studioID, conversationID, leadID := setupLeadConversationTest(t)
	ctx := context.Background()

	// One recent send_followup_reminder row (counts) and one more than
	// 24h old (must not count), plus a different tool's recent row (must
	// not count — the filter is tool-specific).
	if _, err := pool.Exec(ctx, `
		INSERT INTO tool_call_audit (conversation_id, studio_id, tool, arguments, created_at)
		VALUES
			($1, $2, 'send_followup_reminder', '{}', now() - interval '1 hour'),
			($1, $2, 'send_followup_reminder', '{}', now() - interval '25 hours'),
			($1, $2, 'check_availability', '{}', now())
	`, conversationID, studioID); err != nil {
		t.Fatalf("seed tool_call_audit rows: %v", err)
	}

	count, err := repo.CountRecentToolCallsForLead(ctx, studioID, leadID, "send_followup_reminder", 24*time.Hour)
	if err != nil {
		t.Fatalf("CountRecentToolCallsForLead: %v", err)
	}
	if count != 1 {
		t.Errorf("count = %d, want 1 (only the 1-hour-old send_followup_reminder row should count)", count)
	}
}
