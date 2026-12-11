package messaging

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

func newTestWorkerWithGlofoxStub(t *testing.T, handler http.HandlerFunc) (*AIWorker, *httptest.Server) {
	t.Helper()
	stub := httptest.NewServer(handler)
	t.Cleanup(stub.Close)
	gf := glofox.NewWithBaseURL("key", "token", "branch1", stub.URL)
	return &AIWorker{glofoxClient: gf, msgRepo: &Repo{pool: (*pgxpool.Pool)(nil)}}, stub
}

// TestExecuteOneToolCall_CreateBooking_RejectsMismatchedLead covers task
// 7.3: a create_booking call for a user_id that doesn't match the
// conversation's own lead is rejected WITHOUT calling Glofox at all —
// the validation must happen before the HTTP call, not after.
func TestExecuteOneToolCall_CreateBooking_RejectsMismatchedLead(t *testing.T) {
	called := false
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		called = true
		_ = json.NewEncoder(rw).Encode(glofox.CreateBookingResponse{Success: true})
	})
	lead := &leads.Lead{GlofoxMemberID: "real-member-123"}

	_, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "create_booking",
		Arguments: map[string]any{"user_id": "attacker-supplied-456", "event_id": "evt1"},
	})
	if err == nil {
		t.Fatal("expected an error when user_id doesn't match the conversation's lead")
	}
	if called {
		t.Error("Glofox should never be called for a rejected tool call")
	}
}

// TestExecuteOneToolCall_CreateBooking_NoLead_Rejected covers the
// no-lead-linked-to-this-conversation case — must also reject, not
// silently allow because there's nothing to compare against.
func TestExecuteOneToolCall_CreateBooking_NoLead_Rejected(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		t.Error("Glofox should never be called when there's no lead to validate against")
	})

	_, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, nil, ToolCallRequest{
		Tool:      "create_booking",
		Arguments: map[string]any{"user_id": "some-user", "event_id": "evt1"},
	})
	if err == nil {
		t.Fatal("expected an error when the conversation has no linked lead")
	}
}

// TestExecuteOneToolCall_CreateBooking_MatchingLead_Succeeds covers task
// 7.5: a correctly-scoped booking call succeeds and returns a real result
// only when the underlying Glofox call actually succeeds.
func TestExecuteOneToolCall_CreateBooking_MatchingLead_Succeeds(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(rw).Encode(glofox.CreateBookingResponse{Success: true, BookingID: "bk1"})
	})
	lead := &leads.Lead{GlofoxMemberID: "member-123"}

	result, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "create_booking",
		Arguments: map[string]any{"user_id": "member-123", "event_id": "evt1"},
	})
	if err != nil {
		t.Fatalf("executeOneToolCall: %v", err)
	}
	booking, ok := result.(*glofox.CreateBookingResponse)
	if !ok || booking.BookingID != "bk1" {
		t.Errorf("result = %+v, want a successful CreateBookingResponse with BookingID=bk1", result)
	}
}

// TestExecuteOneToolCall_CreateBooking_GlofoxFails_NeverFalseConfirms
// covers task 7.5's "a failed tool call never produces a false 'booked'
// confirmation" — the caller (ai_worker.go, via the follow-up prompt) can
// only know the booking failed if executeOneToolCall itself returns an
// error, which this confirms it does.
func TestExecuteOneToolCall_CreateBooking_GlofoxFails_NeverFalseConfirms(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(rw).Encode(glofox.CreateBookingResponse{Success: false, Message: "class full"})
	})
	lead := &leads.Lead{GlofoxMemberID: "member-123"}

	result, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "create_booking",
		Arguments: map[string]any{"user_id": "member-123", "event_id": "evt1"},
	})
	if err == nil {
		t.Fatal("expected an error when Glofox reports the booking failed")
	}
	if result != nil {
		t.Error("expected a nil result alongside the error")
	}
}

// TestExecuteOneToolCall_UpdateLeadStatus_RejectsMismatchedLead covers
// expand-ai-reply-tools task 1.2: a lead_id that doesn't match the
// conversation's own lead must be rejected before leadsRepo is ever
// touched — if it weren't, this would panic on the nil leadsRepo below.
func TestExecuteOneToolCall_UpdateLeadStatus_RejectsMismatchedLead(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		t.Error("Glofox should never be called for update_lead_status")
	})
	lead := &leads.Lead{ID: uuid.MustParse("11111111-1111-1111-1111-111111111111"), Status: leads.StatusNew}

	_, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "update_lead_status",
		Arguments: map[string]any{"lead_id": "22222222-2222-2222-2222-222222222222", "target_status": "contacted"},
	})
	if err == nil {
		t.Fatal("expected an error when lead_id doesn't match the conversation's lead")
	}
}

// TestExecuteOneToolCall_UpdateLeadStatus_NoLead_Rejected mirrors the
// create_booking no-lead-linked case.
func TestExecuteOneToolCall_UpdateLeadStatus_NoLead_Rejected(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		t.Error("Glofox should never be called for update_lead_status")
	})

	_, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, nil, ToolCallRequest{
		Tool:      "update_lead_status",
		Arguments: map[string]any{"lead_id": "11111111-1111-1111-1111-111111111111", "target_status": "contacted"},
	})
	if err == nil {
		t.Fatal("expected an error when the conversation has no linked lead")
	}
}

// TestExecuteOneToolCall_UpdateLeadStatus_RejectsDisallowedTransition
// covers the forward-progress-only allowlist: a correctly-scoped lead_id
// is not enough on its own if the requested transition isn't one of the
// two allowed ones (e.g. jumping straight to member).
func TestExecuteOneToolCall_UpdateLeadStatus_RejectsDisallowedTransition(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		t.Error("Glofox should never be called for update_lead_status")
	})
	leadID := uuid.MustParse("11111111-1111-1111-1111-111111111111")
	lead := &leads.Lead{ID: leadID, Status: leads.StatusNew}

	_, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "update_lead_status",
		Arguments: map[string]any{"lead_id": leadID.String(), "target_status": "member"},
	})
	if err == nil {
		t.Fatal("expected an error when the model requests a human-only transition")
	}
}

// TestExecuteOneToolCall_UpdateLeadStatus_MissingArguments_Rejected
// covers malformed/missing arguments failing closed before any lookup.
func TestExecuteOneToolCall_UpdateLeadStatus_MissingArguments_Rejected(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		t.Error("Glofox should never be called for update_lead_status")
	})
	lead := &leads.Lead{ID: uuid.MustParse("11111111-1111-1111-1111-111111111111"), Status: leads.StatusNew}

	if _, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "update_lead_status",
		Arguments: map[string]any{"lead_id": lead.ID.String()},
	}); err == nil {
		t.Fatal("expected an error when target_status is missing")
	}
}

func TestExecuteOneToolCall_CheckAvailability_Succeeds(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(rw).Encode(struct {
			Data []glofox.EventSlot `json:"data"`
		}{Data: []glofox.EventSlot{{EventID: "evt1", SpotsAvailable: 3}}})
	})

	result, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, nil, ToolCallRequest{
		Tool:      "check_availability",
		Arguments: map[string]any{"from": float64(0), "to": float64(1000)},
	})
	if err != nil {
		t.Fatalf("executeOneToolCall: %v", err)
	}
	slots, ok := result.([]glofox.EventSlot)
	if !ok || len(slots) != 1 || slots[0].EventID != "evt1" {
		t.Errorf("result = %+v, want one evt1 slot", result)
	}
}

// TestCheckClassSchedule_NoFilter_ReturnsAllSlots covers task 2.1: with
// no class_name filter, every slot Glofox returns for the day comes
// back unfiltered.
func TestCheckClassSchedule_NoFilter_ReturnsAllSlots(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(rw).Encode(struct {
			Data []glofox.EventSlot `json:"data"`
		}{Data: []glofox.EventSlot{{EventID: "evt1", Name: "Yoga"}, {EventID: "evt2", Name: "Spin"}}})
	})

	slots, err := w.checkClassSchedule(context.Background(), "2026-12-10", "")
	if err != nil {
		t.Fatalf("checkClassSchedule: %v", err)
	}
	if len(slots) != 2 {
		t.Errorf("slots = %+v, want both evt1 and evt2", slots)
	}
}

// TestCheckClassSchedule_WithFilter_ReturnsOnlyMatching covers task 2.1's
// class-name filter — case-insensitive, substring match.
func TestCheckClassSchedule_WithFilter_ReturnsOnlyMatching(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(rw).Encode(struct {
			Data []glofox.EventSlot `json:"data"`
		}{Data: []glofox.EventSlot{{EventID: "evt1", Name: "Morning Yoga"}, {EventID: "evt2", Name: "Spin"}}})
	})

	slots, err := w.checkClassSchedule(context.Background(), "2026-12-10", "yoga")
	if err != nil {
		t.Fatalf("checkClassSchedule: %v", err)
	}
	if len(slots) != 1 || slots[0].EventID != "evt1" {
		t.Errorf("slots = %+v, want only evt1 (case-insensitive \"yoga\" match)", slots)
	}
}

// TestCheckClassSchedule_NoMatches_ReturnsEmptyNotNil covers task 2.1's
// "zero slots returns an empty (not nil-panicking) result" requirement.
func TestCheckClassSchedule_NoMatches_ReturnsEmptyNotNil(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(rw).Encode(struct {
			Data []glofox.EventSlot `json:"data"`
		}{Data: nil})
	})

	slots, err := w.checkClassSchedule(context.Background(), "2026-12-10", "")
	if err != nil {
		t.Fatalf("checkClassSchedule: %v", err)
	}
	if slots == nil {
		t.Error("expected an empty slice, not nil, for a day with zero slots")
	}
	if len(slots) != 0 {
		t.Errorf("slots = %+v, want empty", slots)
	}

	filtered, err := w.checkClassSchedule(context.Background(), "2026-12-10", "yoga")
	if err != nil {
		t.Fatalf("checkClassSchedule: %v", err)
	}
	if filtered == nil {
		t.Error("expected an empty slice, not nil, when the filter matches nothing")
	}
}

// TestCheckClassSchedule_InvalidDate_Rejected covers malformed date
// input failing closed with a clear error rather than a panic.
func TestCheckClassSchedule_InvalidDate_Rejected(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		t.Error("Glofox should never be called for an invalid date")
	})
	if _, err := w.checkClassSchedule(context.Background(), "not-a-date", ""); err == nil {
		t.Fatal("expected an error for an invalid date")
	}
}

// TestExecuteOneToolCall_CheckClassSchedule_GlofoxFails_PropagatesError
// covers task 2.2: a Glofox error must come back as a real error, not a
// false success, mirroring check_availability's own error handling.
func TestExecuteOneToolCall_CheckClassSchedule_GlofoxFails_PropagatesError(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		rw.WriteHeader(http.StatusInternalServerError)
		_, _ = rw.Write([]byte("boom"))
	})

	result, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, nil, ToolCallRequest{
		Tool:      "check_class_schedule",
		Arguments: map[string]any{"date": "2026-12-10"},
	})
	if err == nil {
		t.Fatal("expected an error when Glofox returns a server error")
	}
	if result != nil {
		t.Error("expected a nil result alongside the error")
	}
}

// TestExecuteOneToolCall_CancelBooking_RejectsBookingNotOwnedByLead
// covers task 3.3: a booking_id that belongs to a different Glofox
// member must be rejected without ever calling CancelBooking (the
// handler only ever issues GET requests here, never DELETE).
func TestExecuteOneToolCall_CancelBooking_RejectsBookingNotOwnedByLead(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			t.Errorf("method = %s, want GET (never DELETE for a rejected call)", r.Method)
		}
		_ = json.NewEncoder(rw).Encode(struct {
			Data []glofox.Booking `json:"data"`
		}{Data: []glofox.Booking{{ID: "bk1", UserID: "someone-else"}}})
	})
	lead := &leads.Lead{GlofoxMemberID: "member-123"}

	_, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "cancel_or_reschedule_booking",
		Arguments: map[string]any{"booking_id": "bk1"},
	})
	if err == nil {
		t.Fatal("expected an error when the booking doesn't belong to this conversation's lead")
	}
}

// TestExecuteOneToolCall_CancelBooking_UnknownBookingID_Rejected covers
// a booking_id that doesn't exist at all in the branch's booking list.
func TestExecuteOneToolCall_CancelBooking_UnknownBookingID_Rejected(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(rw).Encode(struct {
			Data []glofox.Booking `json:"data"`
		}{Data: []glofox.Booking{{ID: "other-booking", UserID: "member-123"}}})
	})
	lead := &leads.Lead{GlofoxMemberID: "member-123"}

	_, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "cancel_or_reschedule_booking",
		Arguments: map[string]any{"booking_id": "does-not-exist"},
	})
	if err == nil {
		t.Fatal("expected an error for a booking_id not found among this lead's bookings")
	}
}

// TestExecuteOneToolCall_CancelBooking_NoGlofoxMember_Rejected covers
// the no-linked-Glofox-member case, mirroring create_booking's no-lead
// handling.
func TestExecuteOneToolCall_CancelBooking_NoGlofoxMember_Rejected(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		t.Error("Glofox should never be called when the lead has no Glofox member id")
	})

	_, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, &leads.Lead{}, ToolCallRequest{
		Tool:      "cancel_or_reschedule_booking",
		Arguments: map[string]any{"booking_id": "bk1"},
	})
	if err == nil {
		t.Fatal("expected an error when the lead has no Glofox member id")
	}
}

// TestExecuteOneToolCall_CancelBooking_OwnedBooking_CancelsSuccessfully
// covers the success path: a booking owned by this lead's own member id
// is cancelled (DELETE issued) without a reschedule.
func TestExecuteOneToolCall_CancelBooking_OwnedBooking_CancelsSuccessfully(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			_ = json.NewEncoder(rw).Encode(struct {
				Data []glofox.Booking `json:"data"`
			}{Data: []glofox.Booking{{ID: "bk1", UserID: "member-123"}}})
		case http.MethodDelete:
			_ = json.NewEncoder(rw).Encode(glofox.CancelBookingResponse{Success: true})
		default:
			t.Errorf("unexpected method %s", r.Method)
		}
	})
	lead := &leads.Lead{GlofoxMemberID: "member-123"}

	result, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "cancel_or_reschedule_booking",
		Arguments: map[string]any{"booking_id": "bk1"},
	})
	if err != nil {
		t.Fatalf("executeOneToolCall: %v", err)
	}
	m, ok := result.(map[string]any)
	if !ok || m["cancelled"] != true {
		t.Errorf("result = %+v, want a map with cancelled=true", result)
	}
}

// TestExecuteOneToolCall_RescheduleBooking_CancelThenRecreate_Succeeds
// covers the reschedule path: new_event_id present means cancel the old
// booking then create a new one for the same member.
func TestExecuteOneToolCall_RescheduleBooking_CancelThenRecreate_Succeeds(t *testing.T) {
	var sawCreateBody map[string]any
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet:
			_ = json.NewEncoder(rw).Encode(struct {
				Data []glofox.Booking `json:"data"`
			}{Data: []glofox.Booking{{ID: "bk1", UserID: "member-123"}}})
		case r.Method == http.MethodDelete:
			_ = json.NewEncoder(rw).Encode(glofox.CancelBookingResponse{Success: true})
		case r.Method == http.MethodPost:
			_ = json.NewDecoder(r.Body).Decode(&sawCreateBody)
			_ = json.NewEncoder(rw).Encode(glofox.CreateBookingResponse{Success: true, BookingID: "bk2"})
		}
	})
	lead := &leads.Lead{GlofoxMemberID: "member-123"}

	result, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, lead, ToolCallRequest{
		Tool:      "cancel_or_reschedule_booking",
		Arguments: map[string]any{"booking_id": "bk1", "new_event_id": "evt2"},
	})
	if err != nil {
		t.Fatalf("executeOneToolCall: %v", err)
	}
	if sawCreateBody["user_id"] != "member-123" || sawCreateBody["event_id"] != "evt2" {
		t.Errorf("recreate request body = %+v, want user_id=member-123 event_id=evt2", sawCreateBody)
	}
	m, ok := result.(map[string]any)
	if !ok || m["cancelled"] != true {
		t.Errorf("result = %+v, want a map with cancelled=true", result)
	}
}

func TestExecuteOneToolCall_UnknownTool_Rejected(t *testing.T) {
	w, _ := newTestWorkerWithGlofoxStub(t, func(rw http.ResponseWriter, r *http.Request) {
		t.Error("Glofox should never be called for an unknown tool")
	})
	if _, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, nil, ToolCallRequest{Tool: "delete_studio"}); err == nil {
		t.Fatal("expected an error for an unrecognized tool name")
	}
}

func TestExecuteOneToolCall_NoGlofoxClient_FailsClosed(t *testing.T) {
	w := &AIWorker{}
	if _, err := w.executeOneToolCall(context.Background(), uuid.Nil, uuid.Nil, nil, ToolCallRequest{Tool: "check_availability", Arguments: map[string]any{"from": float64(0), "to": float64(1)}}); err == nil {
		t.Fatal("expected an error when Glofox isn't configured, not a panic or silent success")
	}
}

// TestShouldSkipForShadow covers expand-ai-reply-tools task 3.4/4.3:
// cancel_or_reschedule_booking and send_followup_reminder are
// side-effecting and must be skipped in shadow mode exactly like
// create_booking already is; read-only tools and non-shadow calls must
// never be skipped.
func TestShouldSkipForShadow(t *testing.T) {
	cases := []struct {
		tool   string
		shadow bool
		want   bool
	}{
		{"create_booking", true, true},
		{"cancel_or_reschedule_booking", true, true},
		{"send_followup_reminder", true, true},
		{"create_booking", false, false},
		{"cancel_or_reschedule_booking", false, false},
		{"send_followup_reminder", false, false},
		{"check_availability", true, false},
		{"check_class_schedule", true, false},
		{"update_lead_status", true, false},
	}
	for _, c := range cases {
		if got := shouldSkipForShadow(c.tool, c.shadow); got != c.want {
			t.Errorf("shouldSkipForShadow(%q, %v) = %v, want %v", c.tool, c.shadow, got, c.want)
		}
	}
}

func TestAppendToolResultsToPrompt_IncludesSuccessAndFailure(t *testing.T) {
	calls := []ToolCallRequest{
		{Tool: "check_availability", Arguments: map[string]any{"from": float64(0)}},
		{Tool: "create_booking", Arguments: map[string]any{"user_id": "u1"}},
	}
	results := []ToolCallResult{
		{Tool: "check_availability", Result: []glofox.EventSlot{{EventID: "evt1"}}},
		{Tool: "create_booking", Err: context.DeadlineExceeded},
	}
	got := appendToolResultsToPrompt("ORIGINAL PROMPT", calls, results)
	if !contains(got, "ORIGINAL PROMPT") {
		t.Error("follow-up prompt should still contain the original prompt")
	}
	if !contains(got, "evt1") {
		t.Error("follow-up prompt should include the successful tool's result")
	}
	if !contains(got, "FAILED") {
		t.Error("follow-up prompt should flag the failed tool call as failed")
	}
}

func contains(s, substr string) bool {
	return len(s) >= len(substr) && (func() bool {
		for i := 0; i+len(substr) <= len(s); i++ {
			if s[i:i+len(substr)] == substr {
				return true
			}
		}
		return false
	})()
}
