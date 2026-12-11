package messaging

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// RecordToolCallAudit writes one tool_call_audit row (task 7.4) —
// regardless of success/failure, since a failed call is exactly as
// important to have a record of as a successful one.
//
// JSON values are passed as string, not []byte — pgx binds a []byte
// parameter against a jsonb column as bytea, not jsonb, and errors; see
// Repo.RecordAlert's identical note on this gotcha.
func (r *Repo) RecordToolCallAudit(ctx context.Context, conversationID, studioID uuid.UUID, tool string, argumentsJSON, resultJSON []byte, errMsg *string) error {
	if len(argumentsJSON) == 0 {
		argumentsJSON = []byte("{}")
	}
	var resultArg any
	if len(resultJSON) > 0 {
		resultArg = string(resultJSON)
	}
	_, err := r.pool.Exec(ctx, `
		INSERT INTO tool_call_audit (conversation_id, studio_id, tool, arguments, result, error)
		VALUES ($1, $2, $3, $4, $5, $6)
	`, conversationID, studioID, tool, string(argumentsJSON), resultArg, errMsg)
	if err != nil {
		return fmt.Errorf("record tool call audit: %w", err)
	}
	return nil
}

// CountRecentToolCallsForLead counts tool_call_audit rows for the given
// tool, scoped to leadID's own conversation(s) within studioID, created
// in the trailing window (expand-ai-reply-tools task 4.1's
// send_followup_reminder rate limit: "at most one per lead per rolling
// 24h"). Joins through conversations rather than reading a lead_id
// column directly on tool_call_audit, since that table only has
// conversation_id — a lead can have more than one conversation over
// time, and all of them count toward the same limit.
func (r *Repo) CountRecentToolCallsForLead(ctx context.Context, studioID, leadID uuid.UUID, tool string, window time.Duration) (int, error) {
	// window as whole seconds, not window.String() ("24h0m0s") — Postgres
	// interval input doesn't parse Go's duration format, only units like
	// "24 hours" or a plain number of seconds.
	windowSeconds := window.Seconds()
	var count int
	err := r.pool.QueryRow(ctx, `
		SELECT count(*)
		FROM tool_call_audit a
		JOIN conversations c ON c.id = a.conversation_id
		WHERE a.studio_id = $1
		  AND c.lead_id = $2
		  AND a.tool = $3
		  AND a.created_at > now() - make_interval(secs => $4)
	`, studioID, leadID, tool, windowSeconds).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("count recent tool calls for lead: %w", err)
	}
	return count, nil
}
