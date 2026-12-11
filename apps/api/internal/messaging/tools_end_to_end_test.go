package messaging

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

// TestExecuteToolCalls_EndToEnd_AuditsAllFourNewTools is
// expand-ai-reply-tools task 5.2's real end-to-end check: it drives all
// four new tools through executeToolCalls — the actual wrapper the AI
// reply pipeline calls, audit-writing included, not just
// executeOneToolCall one layer down — against a live, migrated
// database and a stubbed Glofox server, then confirms the resulting
// tool_call_audit rows exist with the expected tool/arguments/result
// shape. This is the one task this change's prior session couldn't do
// without a live Postgres; it now runs for real.
func TestExecuteToolCalls_EndToEnd_AuditsAllFourNewTools(t *testing.T) {
	repo, pool, studioID, conversationID, leadID := setupLeadConversationTest(t)
	ctx := context.Background()

	// This lead's real current status, from the shared fixture — so
	// update_lead_status's allowlist check (new->contacted) is exercised
	// against whatever it actually is right now, not an assumption.
	var currentStatus leads.LeadStatus
	if err := pool.QueryRow(ctx, `SELECT status FROM leads WHERE id = $1`, leadID).Scan(&currentStatus); err != nil {
		t.Fatalf("read lead status: %v", err)
	}
	if currentStatus != leads.StatusNew {
		t.Skip("skipping; fixture lead is not in 'new' status, so new->contacted isn't a valid transition right now")
	}

	glofoxMemberID := "e2e-member-1"
	bookingID := "e2e-booking-1"
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.Contains(r.URL.Path, "/events"):
			_ = json.NewEncoder(w).Encode(struct {
				Data []glofox.EventSlot `json:"data"`
			}{Data: []glofox.EventSlot{{EventID: "evt1", Name: "Morning Yoga"}}})
		case r.Method == http.MethodGet && strings.Contains(r.URL.Path, "/bookings"):
			_ = json.NewEncoder(w).Encode(struct {
				Data []glofox.Booking `json:"data"`
			}{Data: []glofox.Booking{{ID: bookingID, UserID: glofoxMemberID}}})
		case r.Method == http.MethodDelete:
			_ = json.NewEncoder(w).Encode(glofox.CancelBookingResponse{Success: true})
		default:
			t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
		}
	}))
	defer stub.Close()
	gf := glofox.NewWithBaseURL("key", "token", "branch1", stub.URL)

	leadsRepo := leads.NewRepo(pool, pool)
	w := &AIWorker{msgRepo: repo, leadsRepo: leadsRepo, glofoxClient: gf, log: slog.Default()}

	lead := &leads.Lead{ID: leadID, Status: currentStatus, GlofoxMemberID: glofoxMemberID}
	calls := []ToolCallRequest{
		{Tool: "update_lead_status", Arguments: map[string]any{"lead_id": leadID.String(), "target_status": "contacted"}},
		{Tool: "check_class_schedule", Arguments: map[string]any{"date": time.Now().UTC().Format("2006-01-02")}},
		{Tool: "cancel_or_reschedule_booking", Arguments: map[string]any{"booking_id": bookingID}},
		{Tool: "send_followup_reminder", Arguments: map[string]any{"message": "e2e reminder"}},
	}

	results := w.executeToolCalls(ctx, studioID, conversationID, lead, calls, false)
	if len(results) != len(calls) {
		t.Fatalf("got %d results, want %d", len(results), len(calls))
	}
	for _, r := range results {
		if r.Err != nil {
			t.Errorf("tool %q failed: %v", r.Tool, r.Err)
		}
	}

	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `UPDATE leads SET status = 'new' WHERE id = $1`, leadID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM outbound_jobs WHERE conversation_id = $1 AND source_ref = 'followup_reminder'`, conversationID)
	})

	// The real assertion: each tool actually produced an audit row with
	// the expected shape, written by auditToolCall as part of
	// executeToolCalls — not just that executeOneToolCall returned no
	// error one layer down.
	rows, err := pool.Query(ctx, `
		SELECT tool, arguments, result, error FROM tool_call_audit
		WHERE conversation_id = $1 AND tool = ANY($2)
		ORDER BY created_at
	`, conversationID, []string{"update_lead_status", "check_class_schedule", "cancel_or_reschedule_booking", "send_followup_reminder"})
	if err != nil {
		t.Fatalf("query tool_call_audit: %v", err)
	}
	defer rows.Close()

	seen := map[string]bool{}
	for rows.Next() {
		var tool string
		var argumentsJSON, resultJSON []byte
		var errMsg *string
		if err := rows.Scan(&tool, &argumentsJSON, &resultJSON, &errMsg); err != nil {
			t.Fatalf("scan audit row: %v", err)
		}
		seen[tool] = true
		if errMsg != nil {
			t.Errorf("audit row for %q has error = %q, want none", tool, *errMsg)
		}
		if len(argumentsJSON) == 0 || string(argumentsJSON) == "{}" {
			t.Errorf("audit row for %q has empty arguments, want the real call arguments", tool)
		}
		if len(resultJSON) == 0 {
			t.Errorf("audit row for %q has no result recorded", tool)
		}
	}
	for _, tool := range []string{"update_lead_status", "check_class_schedule", "cancel_or_reschedule_booking", "send_followup_reminder"} {
		if !seen[tool] {
			t.Errorf("no tool_call_audit row found for %q", tool)
		}
	}

	// Cross-check update_lead_status's real-world effect: the lead's
	// actual status in the database moved, not just a happy return value.
	var newStatus string
	if err := pool.QueryRow(ctx, `SELECT status FROM leads WHERE id = $1`, leadID).Scan(&newStatus); err != nil {
		t.Fatalf("read updated lead status: %v", err)
	}
	if newStatus != "contacted" {
		t.Errorf("lead status in DB = %q, want %q", newStatus, "contacted")
	}
}
