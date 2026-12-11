package messaging

import (
	"context"
	"testing"

	"github.com/google/uuid"

	"github.com/projectx/api/internal/leads"
)

// TestExecuteOneToolCall_SendFollowupReminder_RateLimited_RejectsWithoutEnqueueing
// covers expand-ai-reply-tools task 4.2: a lead that already received a
// reminder within the last 24 hours must be rejected, and the rejection
// must not enqueue a real outbound job.
func TestExecuteOneToolCall_SendFollowupReminder_RateLimited_RejectsWithoutEnqueueing(t *testing.T) {
	repo, pool, studioID, conversationID, leadID := setupLeadConversationTest(t)
	ctx := context.Background()

	if _, err := pool.Exec(ctx, `
		INSERT INTO tool_call_audit (conversation_id, studio_id, tool, arguments, created_at)
		VALUES ($1, $2, 'send_followup_reminder', '{}', now() - interval '1 hour')
	`, conversationID, studioID); err != nil {
		t.Fatalf("seed prior reminder audit row: %v", err)
	}

	var before int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM outbound_jobs WHERE conversation_id = $1`, conversationID).Scan(&before); err != nil {
		t.Fatalf("count outbound_jobs before: %v", err)
	}

	w := &AIWorker{msgRepo: repo}
	_, err := w.executeOneToolCall(ctx, studioID, conversationID, &leads.Lead{ID: leadID}, ToolCallRequest{
		Tool:      "send_followup_reminder",
		Arguments: map[string]any{"message": "Don't forget your trial tomorrow!"},
	})
	if err == nil {
		t.Fatal("expected an error when the lead already received a reminder within 24 hours")
	}

	var after int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM outbound_jobs WHERE conversation_id = $1`, conversationID).Scan(&after); err != nil {
		t.Fatalf("count outbound_jobs after: %v", err)
	}
	if after != before {
		t.Errorf("outbound_jobs count went from %d to %d, want no change — a rejected call must never enqueue a send", before, after)
	}
}

// TestExecuteOneToolCall_SendFollowupReminder_NoRecentReminder_Enqueues
// covers the success path: no reminder in the last 24 hours means the
// call enqueues a real outbound job with SourceKind=SourceAI.
func TestExecuteOneToolCall_SendFollowupReminder_NoRecentReminder_Enqueues(t *testing.T) {
	repo, pool, studioID, conversationID, leadID := setupLeadConversationTest(t)
	ctx := context.Background()

	// Make sure this conversation genuinely has no recent
	// send_followup_reminder row — shared test DB state from other runs
	// shouldn't make this test flaky either way.
	if _, err := pool.Exec(ctx, `DELETE FROM tool_call_audit WHERE conversation_id = $1 AND tool = 'send_followup_reminder'`, conversationID); err != nil {
		t.Fatalf("clear prior reminder audit rows: %v", err)
	}

	w := &AIWorker{msgRepo: repo}
	result, err := w.executeOneToolCall(ctx, studioID, conversationID, &leads.Lead{ID: leadID}, ToolCallRequest{
		Tool:      "send_followup_reminder",
		Arguments: map[string]any{"message": "Don't forget your trial tomorrow!"},
	})
	if err != nil {
		t.Fatalf("executeOneToolCall: %v", err)
	}
	m, ok := result.(map[string]any)
	if !ok || m["enqueued"] != true {
		t.Errorf("result = %+v, want a map with enqueued=true", result)
	}

	jobID, _ := m["job_id"].(int64)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM outbound_jobs WHERE id = $1`, jobID)
	})

	var sourceKind, body string
	if err := pool.QueryRow(ctx, `SELECT source_kind, body FROM outbound_jobs WHERE id = $1`, jobID).Scan(&sourceKind, &body); err != nil {
		t.Fatalf("read enqueued job: %v", err)
	}
	if sourceKind != "ai" {
		t.Errorf("source_kind = %q, want %q", sourceKind, "ai")
	}
	if body != "Don't forget your trial tomorrow!" {
		t.Errorf("body = %q, want the reminder message", body)
	}
}

// TestExecuteOneToolCall_SendFollowupReminder_MissingMessage_Rejected
// covers malformed/missing arguments failing closed without needing a
// DB round-trip at all.
func TestExecuteOneToolCall_SendFollowupReminder_MissingMessage_Rejected(t *testing.T) {
	w := &AIWorker{}
	if _, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, &leads.Lead{}, ToolCallRequest{
		Tool:      "send_followup_reminder",
		Arguments: map[string]any{},
	}); err == nil {
		t.Fatal("expected an error when \"message\" is missing")
	}
}

// TestExecuteOneToolCall_SendFollowupReminder_NoLead_Rejected mirrors the
// other tools' no-linked-lead handling, and needs no DB round-trip
// either since the nil-lead check happens before any query.
func TestExecuteOneToolCall_SendFollowupReminder_NoLead_Rejected(t *testing.T) {
	w := &AIWorker{}
	if _, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, nil, ToolCallRequest{
		Tool:      "send_followup_reminder",
		Arguments: map[string]any{"message": "hi"},
	}); err == nil {
		t.Fatal("expected an error when there's no lead linked to this conversation")
	}
}
