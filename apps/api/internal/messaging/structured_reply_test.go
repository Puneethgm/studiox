package messaging

import (
	"encoding/json"
	"testing"
)

// TestStructuredReply_JSONRoundTrip covers task 3.6: StructuredReply
// marshals/unmarshals every field correctly — the shape CompleteStructured
// actually parses a provider's response into.
func TestStructuredReply_JSONRoundTrip(t *testing.T) {
	want := StructuredReply{
		Reply:     "Sure, S$99/month!",
		Action:    "answer",
		Language:  "en",
		Intent:    "pricing",
		Sentiment: "positive",
		FactsUsed: []string{"Monthly plan"},
	}
	data, err := json.Marshal(want)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	var got StructuredReply
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}
	if got.Reply != want.Reply || got.Action != want.Action ||
		got.Language != want.Language || got.Intent != want.Intent || got.Sentiment != want.Sentiment ||
		len(got.FactsUsed) != len(want.FactsUsed) || got.FactsUsed[0] != want.FactsUsed[0] {
		t.Errorf("round-trip mismatch: got %+v, want %+v", got, want)
	}
}

// TestStructuredReplyJSONSchema_RequiredFieldsHaveProperties confirms
// the schema is internally consistent: every field listed as "required"
// actually has a matching entry under "properties" — a schema that
// required a field it never defined would confuse (or be rejected by) a
// provider.
func TestStructuredReplyJSONSchema_RequiredFieldsHaveProperties(t *testing.T) {
	props, ok := StructuredReplyJSONSchema["properties"].(map[string]any)
	if !ok {
		t.Fatal("schema has no \"properties\" map")
	}
	required, ok := StructuredReplyJSONSchema["required"].([]string)
	if !ok {
		t.Fatal("schema has no \"required\" string slice")
	}
	if len(required) == 0 {
		t.Fatal("schema's required list is empty")
	}
	for _, field := range required {
		if _, ok := props[field]; !ok {
			t.Errorf("required field %q has no matching entry in properties", field)
		}
	}
}

// TestStructuredReplyJSONSchema_ToolCallsIncludesUpdateLeadStatus covers
// expand-ai-reply-tools task 1.3: the schema marshals successfully and
// its tool_calls.items.tool enum and nested arguments schema both know
// about update_lead_status.
func TestStructuredReplyJSONSchema_ToolCallsIncludesUpdateLeadStatus(t *testing.T) {
	if _, err := json.Marshal(StructuredReplyJSONSchema); err != nil {
		t.Fatalf("schema failed to marshal: %v", err)
	}

	props := StructuredReplyJSONSchema["properties"].(map[string]any)
	toolCalls := props["tool_calls"].(map[string]any)
	items := toolCalls["items"].(map[string]any)
	itemProps := items["properties"].(map[string]any)

	toolEnum := itemProps["tool"].(map[string]any)["enum"].([]string)
	found := false
	for _, v := range toolEnum {
		if v == "update_lead_status" {
			found = true
		}
	}
	if !found {
		t.Errorf("tool_calls.items.tool enum = %v, want it to include \"update_lead_status\"", toolEnum)
	}

	argProps := itemProps["arguments"].(map[string]any)["properties"].(map[string]any)
	for _, field := range []string{"lead_id", "target_status"} {
		if _, ok := argProps[field]; !ok {
			t.Errorf("tool_calls.items.arguments.properties is missing %q", field)
		}
	}

	argRequired := itemProps["arguments"].(map[string]any)["required"].([]string)
	for _, field := range []string{"lead_id", "target_status"} {
		gotRequired := false
		for _, r := range argRequired {
			if r == field {
				gotRequired = true
			}
		}
		if !gotRequired {
			t.Errorf("tool_calls.items.arguments.required = %v, want it to include %q (additionalProperties is false)", argRequired, field)
		}
	}
}

// TestStructuredReplyJSONSchema_ToolCallsIncludesCheckClassSchedule
// covers expand-ai-reply-tools task 2.3.
func TestStructuredReplyJSONSchema_ToolCallsIncludesCheckClassSchedule(t *testing.T) {
	if _, err := json.Marshal(StructuredReplyJSONSchema); err != nil {
		t.Fatalf("schema failed to marshal: %v", err)
	}

	props := StructuredReplyJSONSchema["properties"].(map[string]any)
	toolCalls := props["tool_calls"].(map[string]any)
	items := toolCalls["items"].(map[string]any)
	itemProps := items["properties"].(map[string]any)

	toolEnum := itemProps["tool"].(map[string]any)["enum"].([]string)
	found := false
	for _, v := range toolEnum {
		if v == "check_class_schedule" {
			found = true
		}
	}
	if !found {
		t.Errorf("tool_calls.items.tool enum = %v, want it to include \"check_class_schedule\"", toolEnum)
	}

	argProps := itemProps["arguments"].(map[string]any)["properties"].(map[string]any)
	argRequired := itemProps["arguments"].(map[string]any)["required"].([]string)
	for _, field := range []string{"date", "class_name"} {
		if _, ok := argProps[field]; !ok {
			t.Errorf("tool_calls.items.arguments.properties is missing %q", field)
		}
		gotRequired := false
		for _, r := range argRequired {
			if r == field {
				gotRequired = true
			}
		}
		if !gotRequired {
			t.Errorf("tool_calls.items.arguments.required = %v, want it to include %q (additionalProperties is false)", argRequired, field)
		}
	}
}

// TestStructuredReplyJSONSchema_ToolCallsIncludesCancelOrRescheduleBooking
// covers expand-ai-reply-tools task 3.5.
func TestStructuredReplyJSONSchema_ToolCallsIncludesCancelOrRescheduleBooking(t *testing.T) {
	if _, err := json.Marshal(StructuredReplyJSONSchema); err != nil {
		t.Fatalf("schema failed to marshal: %v", err)
	}

	props := StructuredReplyJSONSchema["properties"].(map[string]any)
	toolCalls := props["tool_calls"].(map[string]any)
	items := toolCalls["items"].(map[string]any)
	itemProps := items["properties"].(map[string]any)

	toolEnum := itemProps["tool"].(map[string]any)["enum"].([]string)
	found := false
	for _, v := range toolEnum {
		if v == "cancel_or_reschedule_booking" {
			found = true
		}
	}
	if !found {
		t.Errorf("tool_calls.items.tool enum = %v, want it to include \"cancel_or_reschedule_booking\"", toolEnum)
	}

	argProps := itemProps["arguments"].(map[string]any)["properties"].(map[string]any)
	argRequired := itemProps["arguments"].(map[string]any)["required"].([]string)
	for _, field := range []string{"booking_id", "new_event_id"} {
		if _, ok := argProps[field]; !ok {
			t.Errorf("tool_calls.items.arguments.properties is missing %q", field)
		}
		gotRequired := false
		for _, r := range argRequired {
			if r == field {
				gotRequired = true
			}
		}
		if !gotRequired {
			t.Errorf("tool_calls.items.arguments.required = %v, want it to include %q (additionalProperties is false)", argRequired, field)
		}
	}
}

// TestStructuredReplyJSONSchema_ToolCallsIncludesSendFollowupReminder
// covers expand-ai-reply-tools task 4.4.
func TestStructuredReplyJSONSchema_ToolCallsIncludesSendFollowupReminder(t *testing.T) {
	if _, err := json.Marshal(StructuredReplyJSONSchema); err != nil {
		t.Fatalf("schema failed to marshal: %v", err)
	}

	props := StructuredReplyJSONSchema["properties"].(map[string]any)
	toolCalls := props["tool_calls"].(map[string]any)
	items := toolCalls["items"].(map[string]any)
	itemProps := items["properties"].(map[string]any)

	toolEnum := itemProps["tool"].(map[string]any)["enum"].([]string)
	found := false
	for _, v := range toolEnum {
		if v == "send_followup_reminder" {
			found = true
		}
	}
	if !found {
		t.Errorf("tool_calls.items.tool enum = %v, want it to include \"send_followup_reminder\"", toolEnum)
	}

	argProps := itemProps["arguments"].(map[string]any)["properties"].(map[string]any)
	argRequired := itemProps["arguments"].(map[string]any)["required"].([]string)
	if _, ok := argProps["message"]; !ok {
		t.Error("tool_calls.items.arguments.properties is missing \"message\"")
	}
	gotRequired := false
	for _, r := range argRequired {
		if r == "message" {
			gotRequired = true
		}
	}
	if !gotRequired {
		t.Errorf("tool_calls.items.arguments.required = %v, want it to include \"message\" (additionalProperties is false)", argRequired)
	}
}
