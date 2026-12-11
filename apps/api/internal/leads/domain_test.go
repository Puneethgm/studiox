package leads

import "testing"

// TestIsAllowedAIStatusTransition covers expand-ai-reply-tools task 1.1:
// only new->contacted and contacted->trial_booked are allowed for the
// AI-initiated update_lead_status tool; every other pair is rejected,
// including member/dropped/paused as a target from any current status.
func TestIsAllowedAIStatusTransition(t *testing.T) {
	allStatuses := []LeadStatus{StatusNew, StatusContacted, StatusTrialBooked, StatusMember, StatusDropped, StatusPaused}

	allowed := map[[2]LeadStatus]bool{
		{StatusNew, StatusContacted}:         true,
		{StatusContacted, StatusTrialBooked}: true,
	}

	for _, current := range allStatuses {
		for _, target := range allStatuses {
			want := allowed[[2]LeadStatus{current, target}]
			got := IsAllowedAIStatusTransition(current, target)
			if got != want {
				t.Errorf("IsAllowedAIStatusTransition(%q, %q) = %v, want %v", current, target, got, want)
			}
		}
	}
}

// TestIsAllowedAIStatusTransition_NeverAllowsHumanOnlyTargets is a more
// explicit regression guard for the human-only statuses specifically,
// independent of the exhaustive sweep above.
func TestIsAllowedAIStatusTransition_NeverAllowsHumanOnlyTargets(t *testing.T) {
	humanOnlyTargets := []LeadStatus{StatusMember, StatusDropped, StatusPaused}
	allStatuses := []LeadStatus{StatusNew, StatusContacted, StatusTrialBooked, StatusMember, StatusDropped, StatusPaused}

	for _, current := range allStatuses {
		for _, target := range humanOnlyTargets {
			if IsAllowedAIStatusTransition(current, target) {
				t.Errorf("IsAllowedAIStatusTransition(%q, %q) = true, want false: %q is human-only", current, target, target)
			}
		}
	}
}
