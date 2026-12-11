package messaging

// StructuredReply is the customer_reply feature's structured LLM
// response (ai-reply-flow-llm-design doc §4.6/task 3.2): one LLM call
// returns the reply text plus classification metadata that previously
// needed separate intent/expand/rerank calls. Only Reply is consumed by
// the send path today (the pipeline downstream of the structured call —
// strip/guard/send — is unchanged from before this task and still
// operates on plain text); Action/Language/Intent/Sentiment/FactsUsed
// are logged for now and are the fields Group 9's ai_turns persistence
// and a later guards pass consume.
type StructuredReply struct {
	Reply     string   `json:"reply"`
	Action    string   `json:"action"`
	Language  string   `json:"language"`
	Intent    string   `json:"intent"`
	Sentiment string   `json:"sentiment"`
	FactsUsed []string `json:"facts_used"`
	// ToolCalls are live actions the model wants performed before
	// finalizing its reply (ai-reply-flow-llm-design task 7.2) —
	// availability-check/booking. Implemented via this same structured
	// call rather than Bifrost's separate native tool-calling wire
	// protocol: see executeToolCalls' doc comment for why.
	ToolCalls []ToolCallRequest `json:"tool_calls,omitempty"`
}

// ToolCallRequest is one live action the model is asking the pipeline to
// perform — validated and executed by executeToolCalls, never trusted
// as already having happened.
type ToolCallRequest struct {
	Tool      string         `json:"tool"` // "check_availability" | "create_booking" | "update_lead_status"
	Arguments map[string]any `json:"arguments"`
}

// StructuredReplySchemaName identifies this schema to the provider
// (OpenAI-shaped response_format.json_schema.name).
const StructuredReplySchemaName = "customer_reply"

// StructuredReplyJSONSchema is a JSON Schema object (not a Go struct tag
// reflection — Bifrost forwards this to the provider as-is, see
// bifrost.ResponseFormatSchema's doc comment) describing StructuredReply.
// Property descriptions carry the semantic guidance a plain prompt
// instruction would otherwise need to spell out, since schema-constrained
// generation is commonly description-aware across providers.
var StructuredReplyJSONSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"reply": map[string]any{
			"type":        "string",
			"description": "The customer-facing reply text itself — exactly what should be sent, nothing else.",
		},
		"action": map[string]any{
			"type":        "string",
			"description": "What this reply is doing: \"answer\" (answered the question), \"greeting\", \"handoff\" (deferring to a human), \"booking_inquiry\", or \"clarify\" (asked a clarifying question).",
			"enum":        []string{"answer", "greeting", "handoff", "booking_inquiry", "clarify"},
		},
		"language": map[string]any{
			"type":        "string",
			"description": "The language the reply is written in, as a short code (e.g. \"en\", \"ms\", \"zh\") matching the customer's own message language.",
		},
		"intent": map[string]any{
			"type":        "string",
			"description": "A short label for what the customer was asking about (e.g. \"pricing\", \"schedule\", \"cancellation\", \"general\").",
		},
		"sentiment": map[string]any{
			"type":        "string",
			"description": "The customer's apparent sentiment in their message.",
			"enum":        []string{"positive", "neutral", "negative"},
		},
		"facts_used": map[string]any{
			"type":        "array",
			"description": "Short labels naming which facts from the context above (e.g. a specific plan name, offer name, or knowledge-base fact) were actually used to answer — empty if none were needed.",
			"items":       map[string]any{"type": "string"},
		},
		"tool_calls": map[string]any{
			"type":        "array",
			"description": "Live actions to perform before finalizing the reply — at most 2 rounds of this will ever be honored. Use \"check_availability\" (arguments: {\"from\": unix_seconds, \"to\": unix_seconds}) to look up real bookable class times by raw time range, \"check_class_schedule\" (arguments: {\"date\": \"YYYY-MM-DD\", \"class_name\": optional string}) to look up a day's classes by date and optionally filter by class name, \"create_booking\" (arguments: {\"user_id\": string, \"event_id\": string, from a prior check_availability/check_class_schedule result}) to actually book one, \"cancel_or_reschedule_booking\" (arguments: {\"booking_id\": string, \"new_event_id\": optional string}) to cancel an existing booking, or move it to new_event_id if given, \"update_lead_status\" (arguments: {\"lead_id\": string, \"target_status\": \"contacted\" | \"trial_booked\"}) to move this lead forward one step in the pipeline — only new->contacted and contacted->trial_booked are allowed; never request member, dropped, or paused — or \"send_followup_reminder\" (arguments: {\"message\": string}) to send this lead a one-off reminder outside the normal reply — at most one per lead per rolling 24 hours, so don't request this if you're unsure one was already sent recently. Leave empty if no live action is needed — most replies need none.",
			"items": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"tool": map[string]any{"type": "string", "enum": []string{"check_availability", "check_class_schedule", "create_booking", "cancel_or_reschedule_booking", "update_lead_status", "send_followup_reminder"}},
					"arguments": map[string]any{
						"type":        "object",
						"description": "check_availability: {\"from\", \"to\"} as unix-second strings. check_class_schedule: {\"date\", \"class_name\"} as strings. create_booking: {\"user_id\", \"event_id\"} as strings. cancel_or_reschedule_booking: {\"booking_id\", \"new_event_id\"} as strings. update_lead_status: {\"lead_id\", \"target_status\"} as strings. send_followup_reminder: {\"message\"} as a string. Omit fields the chosen tool doesn't use.",
						"properties": map[string]any{
							"from":          map[string]any{"type": []string{"number", "null"}, "description": "check_availability only: range start, unix seconds. null if not used."},
							"to":            map[string]any{"type": []string{"number", "null"}, "description": "check_availability only: range end, unix seconds. null if not used."},
							"date":          map[string]any{"type": []string{"string", "null"}, "description": "check_class_schedule only: the day to look up, as \"YYYY-MM-DD\". null if not used."},
							"class_name":    map[string]any{"type": []string{"string", "null"}, "description": "check_class_schedule only: optional class-name filter. null if not used."},
							"user_id":       map[string]any{"type": []string{"string", "null"}, "description": "create_booking only: the customer's Glofox member id. null if not used."},
							"event_id":      map[string]any{"type": []string{"string", "null"}, "description": "create_booking only: the event id to book, from a prior check_availability result. null if not used."},
							"booking_id":    map[string]any{"type": []string{"string", "null"}, "description": "cancel_or_reschedule_booking only: the existing booking to cancel or move. null if not used."},
							"new_event_id":  map[string]any{"type": []string{"string", "null"}, "description": "cancel_or_reschedule_booking only: if rescheduling, the event id to move the booking to; omit (null) to just cancel. null if not used."},
							"lead_id":       map[string]any{"type": []string{"string", "null"}, "description": "update_lead_status only: this conversation's own lead id. null if not used."},
							"target_status": map[string]any{"type": []string{"string", "null"}, "description": "update_lead_status only: \"contacted\" or \"trial_booked\". null if not used."},
							"message":       map[string]any{"type": []string{"string", "null"}, "description": "send_followup_reminder only: the reminder text to send. null if not used."},
						},
						"required":             []string{"from", "to", "date", "class_name", "user_id", "event_id", "booking_id", "new_event_id", "lead_id", "target_status", "message"},
						"additionalProperties": false,
					},
				},
				"required":             []string{"tool", "arguments"},
				"additionalProperties": false,
			},
		},
	},
	"required":             []string{"reply", "action", "language", "intent", "sentiment", "facts_used", "tool_calls"},
	"additionalProperties": false,
}
