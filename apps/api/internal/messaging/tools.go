package messaging

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/projectx/api/internal/integrations/glofox"
	"github.com/projectx/api/internal/leads"
)

// maxToolCallRounds bounds how many times executeToolCalls' caller will
// go back to the model with tool results and ask again — doc §4.7's
// "≤2 rounds" (task 7.2).
const maxToolCallRounds = 2

// ToolCallResult is what gets fed back into the follow-up structured
// call's prompt after executing a round of tool calls.
type ToolCallResult struct {
	Tool   string
	Result any
	Err    error
}

// executeToolCalls validates and executes each requested tool call —
// implemented at the application layer on top of CompleteStructured's
// JSON-schema output (StructuredReply.ToolCalls), not Bifrost's separate
// native tool-calling wire protocol. Bifrost's ChatTool/
// ToolFunctionParameters types require building parameter schemas via
// its own OrderedMap type, which is real additional integration surface;
// since the model requesting a tool call via a structured JSON field it's
// already being asked to populate achieves the identical observable
// behavior (model proposes, code validates and disposes — design.md's
// own phrase) this task reuses already-built, already-tested
// infrastructure instead. See
// openspec/changes/ai-reply-flow-llm-design/tasks.md task 7.2's note.
//
// Every call is validated against lead (the conversation's own
// lead/customer) before execution — a tool call isn't trusted just
// because the model asked for it (design.md's "application-level
// validation" decision) — and audited via tool_call_audit regardless of
// outcome (task 7.4).
//
// shadow (task 9.2): in shadow mode, a side-effecting call is never
// actually executed — the model's *request* is still recorded (in the
// audit log and the caller's ai_turns row) as what it would have done,
// but no real booking/cancellation/message happens. Read-only calls
// (check_availability, check_class_schedule) still run for real, since
// they have no side effect and shadow mode's whole point is validating
// the pipeline against real conditions.

// sideEffectingTools are the tools shadow mode intercepts
// (expand-ai-reply-tools design.md extends create_booking's original
// shadow-mode handling to the two other side-effecting tools this
// change adds) — kept as its own map/function so the shadow decision is
// unit-testable without touching Glofox or the database, unlike
// executeToolCalls itself.
var sideEffectingTools = map[string]bool{
	"create_booking":               true,
	"cancel_or_reschedule_booking": true,
	"send_followup_reminder":       true,
}

func shouldSkipForShadow(tool string, shadow bool) bool {
	return shadow && sideEffectingTools[tool]
}

func (w *AIWorker) executeToolCalls(ctx context.Context, studioID, conversationID uuid.UUID, lead *leads.Lead, calls []ToolCallRequest, shadow bool) []ToolCallResult {
	results := make([]ToolCallResult, 0, len(calls))
	for _, call := range calls {
		if shouldSkipForShadow(call.Tool, shadow) {
			result := map[string]any{"skipped": true, "reason": "shadow mode — not actually executed"}
			w.auditToolCall(ctx, conversationID, studioID, call, result, nil)
			results = append(results, ToolCallResult{Tool: call.Tool, Result: result})
			continue
		}
		result, err := w.executeOneToolCall(ctx, studioID, conversationID, lead, call)
		w.auditToolCall(ctx, conversationID, studioID, call, result, err)
		results = append(results, ToolCallResult{Tool: call.Tool, Result: result, Err: err})
	}
	return results
}

// executeOneToolCall takes conversationID (expand-ai-reply-tools task
// 4.2) so send_followup_reminder knows which conversation to enqueue
// the reminder on — the other tools don't need it, but it's cheap to
// thread through uniformly rather than add a second entry point.
func (w *AIWorker) executeOneToolCall(ctx context.Context, studioID, conversationID uuid.UUID, lead *leads.Lead, call ToolCallRequest) (any, error) {
	switch call.Tool {
	case "check_availability":
		if w.glofoxClient == nil {
			return nil, fmt.Errorf("glofox is not configured for this deployment")
		}
		from, fok := call.Arguments["from"].(float64)
		to, tok := call.Arguments["to"].(float64)
		if !fok || !tok {
			return nil, fmt.Errorf("check_availability requires numeric \"from\" and \"to\" arguments")
		}
		slots, err := w.glofoxClient.CheckAvailability(ctx, int64(from), int64(to))
		if err != nil {
			// Explicit nil, not the zero []glofox.EventSlot wrapped in an
			// any — same typed-nil-in-interface reasoning as create_booking
			// below.
			return nil, err
		}
		return slots, nil

	case "update_lead_status":
		leadIDStr, lok := call.Arguments["lead_id"].(string)
		targetStr, tok := call.Arguments["target_status"].(string)
		if !lok || !tok || leadIDStr == "" || targetStr == "" {
			return nil, fmt.Errorf("update_lead_status requires string \"lead_id\" and \"target_status\" arguments")
		}
		// Validate lead_id against THIS conversation's own lead, same
		// ownership check create_booking does for user_id — never let the
		// model move an arbitrary lead's status just because it named one.
		if lead == nil {
			return nil, fmt.Errorf("update_lead_status: no lead linked to this conversation")
		}
		leadID, err := uuid.Parse(leadIDStr)
		if err != nil || leadID != lead.ID {
			return nil, fmt.Errorf("update_lead_status: lead_id %q does not match this conversation's own lead", leadIDStr)
		}
		target := leads.LeadStatus(targetStr)
		if !leads.IsAllowedAIStatusTransition(lead.Status, target) {
			return nil, fmt.Errorf("update_lead_status: %q -> %q is not an allowed AI-initiated transition", lead.Status, target)
		}
		if err := w.leadsRepo.UpdateStatus(ctx, studioID, lead.ID, target); err != nil {
			return nil, err
		}
		return map[string]any{"status": string(target)}, nil

	case "check_class_schedule":
		if w.glofoxClient == nil {
			return nil, fmt.Errorf("glofox is not configured for this deployment")
		}
		dateStr, dok := call.Arguments["date"].(string)
		if !dok || dateStr == "" {
			return nil, fmt.Errorf("check_class_schedule requires a string \"date\" argument (YYYY-MM-DD)")
		}
		className, _ := call.Arguments["class_name"].(string) // optional — "" means no filter
		slots, err := w.checkClassSchedule(ctx, dateStr, className)
		if err != nil {
			return nil, err
		}
		return slots, nil

	case "create_booking":
		if w.glofoxClient == nil {
			return nil, fmt.Errorf("glofox is not configured for this deployment")
		}
		userID, uok := call.Arguments["user_id"].(string)
		eventID, eok := call.Arguments["event_id"].(string)
		if !uok || !eok || userID == "" || eventID == "" {
			return nil, fmt.Errorf("create_booking requires string \"user_id\" and \"event_id\" arguments")
		}
		// Validate the requested user_id actually belongs to THIS
		// conversation's lead — never book on behalf of an arbitrary
		// Glofox member id the model happened to produce. A conversation
		// with no linked lead, or a lead with no known Glofox member id
		// yet, can never pass this check — matches design.md's "the
		// gateway has no concept of this conversation's studio/customer;
		// that boundary belongs in the caller that already knows it."
		if lead == nil || lead.GlofoxMemberID == "" || lead.GlofoxMemberID != userID {
			return nil, fmt.Errorf("create_booking: user_id %q does not match this conversation's own lead", userID)
		}
		booking, err := w.glofoxClient.CreateBooking(ctx, glofox.CreateBookingInput{UserID: userID, EventID: eventID})
		if err != nil {
			// Explicit nil, not the (*glofox.CreateBookingResponse)(nil)
			// CreateBooking returns alongside its error — a typed nil
			// pointer wrapped in this function's `any` return is NOT
			// itself nil to a caller doing `result != nil`, which would
			// silently look like "got a result" even though the booking
			// actually failed. This is exactly the false-confirmation bug
			// task 7.5 exists to prevent — caught by
			// TestExecuteOneToolCall_CreateBooking_GlofoxFails_NeverFalseConfirms.
			return nil, err
		}
		return booking, nil

	case "cancel_or_reschedule_booking":
		if w.glofoxClient == nil {
			return nil, fmt.Errorf("glofox is not configured for this deployment")
		}
		bookingID, bok := call.Arguments["booking_id"].(string)
		if !bok || bookingID == "" {
			return nil, fmt.Errorf("cancel_or_reschedule_booking requires a string \"booking_id\" argument")
		}
		newEventID, _ := call.Arguments["new_event_id"].(string) // optional — "" means cancel-only, no reschedule
		if lead == nil || lead.GlofoxMemberID == "" {
			return nil, fmt.Errorf("cancel_or_reschedule_booking: no Glofox member linked to this conversation's lead")
		}
		return w.cancelOrRescheduleBooking(ctx, lead.GlofoxMemberID, bookingID, newEventID)

	case "send_followup_reminder":
		message, mok := call.Arguments["message"].(string)
		if !mok || strings.TrimSpace(message) == "" {
			return nil, fmt.Errorf("send_followup_reminder requires a non-empty string \"message\" argument")
		}
		if lead == nil {
			return nil, fmt.Errorf("send_followup_reminder: no lead linked to this conversation")
		}
		// Rate limit (design.md: "at most one per lead per rolling 24h") —
		// checked against the audit table rather than a separate counter,
		// since every tool call (this one included, once executed) is
		// already written there.
		recent, err := w.msgRepo.CountRecentToolCallsForLead(ctx, studioID, lead.ID, "send_followup_reminder", 24*time.Hour)
		if err != nil {
			return nil, err
		}
		if recent > 0 {
			return nil, fmt.Errorf("send_followup_reminder: lead %s already received a reminder within the last 24 hours", lead.ID)
		}
		jobID, err := w.msgRepo.EnqueueOutbound(ctx, OutboundJob{
			StudioID:       studioID,
			ConversationID: conversationID,
			Body:           message,
			SourceKind:     SourceAI,
			SourceRef:      "followup_reminder",
			ScheduledFor:   time.Now().UTC(),
		})
		if err != nil {
			return nil, err
		}
		return map[string]any{"enqueued": true, "job_id": jobID}, nil

	default:
		return nil, fmt.Errorf("unknown tool %q", call.Tool)
	}
}

// cancelOrRescheduleBooking is cancel_or_reschedule_booking's
// implementation (task 3.3). It validates the booking actually belongs
// to memberID (the conversation's own lead's Glofox member id) before
// cancelling — never trusting booking_id alone, the same ownership
// principle create_booking applies to user_id — then, if newEventID is
// non-empty, creates the replacement booking (task 3.1/design.md:
// Glofox has no confirmed distinct reschedule endpoint, so a reschedule
// is modeled as cancel-then-recreate rather than one call). A cancel
// that succeeds but whose recreate then fails is reported as an error
// (never a false "rescheduled" confirmation) — the lead keeps no
// booking in that case, same as if the whole operation had failed, and
// the caller/model must retry or hand off rather than assume success.
func (w *AIWorker) cancelOrRescheduleBooking(ctx context.Context, memberID, bookingID, newEventID string) (any, error) {
	bookings, err := w.glofoxClient.ListBookings(ctx)
	if err != nil {
		return nil, err
	}
	var owned bool
	for _, b := range bookings {
		if b.ID == bookingID {
			owned = b.UserID == memberID
			break
		}
	}
	if !owned {
		return nil, fmt.Errorf("cancel_or_reschedule_booking: booking %q does not belong to this conversation's own lead", bookingID)
	}

	if _, err := w.glofoxClient.CancelBooking(ctx, bookingID); err != nil {
		return nil, err
	}
	if newEventID == "" {
		return map[string]any{"cancelled": true, "booking_id": bookingID}, nil
	}

	rebooked, err := w.glofoxClient.CreateBooking(ctx, glofox.CreateBookingInput{UserID: memberID, EventID: newEventID})
	if err != nil {
		return nil, fmt.Errorf("cancel_or_reschedule_booking: old booking %q was cancelled but rebooking %q failed: %w", bookingID, newEventID, err)
	}
	return map[string]any{"cancelled": true, "rebooked": rebooked}, nil
}

// checkClassSchedule is check_class_schedule's implementation (task
// 2.1) — a friendlier, date/class-name-aware view over the same Glofox
// event data check_availability already reads, rather than a second
// parallel read path. dateStr is "YYYY-MM-DD"; per-studio timezone
// handling is out of scope here (same as check_availability, which
// also takes raw unix seconds with no timezone awareness) — the day
// boundary is computed in UTC. className, if non-empty, filters
// the day's slots to names containing it (case-insensitive) — never nil
// on a zero match, so callers can always range over the result safely.
func (w *AIWorker) checkClassSchedule(ctx context.Context, dateStr, className string) ([]glofox.EventSlot, error) {
	day, err := time.Parse("2006-01-02", dateStr)
	if err != nil {
		return nil, fmt.Errorf("check_class_schedule: invalid \"date\" %q, want YYYY-MM-DD: %w", dateStr, err)
	}
	fromUnix := day.UTC().Unix()
	toUnix := day.UTC().AddDate(0, 0, 1).Unix()

	slots, err := w.glofoxClient.CheckAvailability(ctx, fromUnix, toUnix)
	if err != nil {
		return nil, err
	}
	if className == "" {
		if slots == nil {
			slots = []glofox.EventSlot{}
		}
		return slots, nil
	}

	filtered := make([]glofox.EventSlot, 0, len(slots))
	needle := strings.ToLower(className)
	for _, s := range slots {
		if strings.Contains(strings.ToLower(s.Name), needle) {
			filtered = append(filtered, s)
		}
	}
	return filtered, nil
}

// appendToolResultsToPrompt builds the follow-up prompt for round 2
// (task 7.2) — the original prompt plus each executed tool call's
// outcome, so the model can incorporate real results instead of
// continuing to speculate.
func appendToolResultsToPrompt(originalPrompt string, calls []ToolCallRequest, results []ToolCallResult) string {
	var b []byte
	b = append(b, originalPrompt...)
	b = append(b, "\n\nTOOL CALL RESULTS (use these, don't re-request the same tools):\n"...)
	for i, r := range results {
		argsJSON, _ := json.Marshal(calls[i].Arguments)
		if r.Err != nil {
			b = append(b, []byte(fmt.Sprintf("- %s(%s) FAILED: %s\n", r.Tool, argsJSON, r.Err.Error()))...)
			continue
		}
		resultJSON, _ := json.Marshal(r.Result)
		b = append(b, []byte(fmt.Sprintf("- %s(%s) succeeded: %s\n", r.Tool, argsJSON, resultJSON))...)
	}
	return string(b)
}

func (w *AIWorker) auditToolCall(ctx context.Context, conversationID, studioID uuid.UUID, call ToolCallRequest, result any, callErr error) {
	argsJSON, _ := json.Marshal(call.Arguments)
	var resultJSON []byte
	if result != nil {
		resultJSON, _ = json.Marshal(result)
	}
	var errMsg *string
	if callErr != nil {
		s := callErr.Error()
		errMsg = &s
	}
	if err := w.msgRepo.RecordToolCallAudit(ctx, conversationID, studioID, call.Tool, argsJSON, resultJSON, errMsg); err != nil {
		w.log.Warn("tool call audit write failed", "tool", call.Tool, "conversation_id", conversationID, "err", err)
	}
}
