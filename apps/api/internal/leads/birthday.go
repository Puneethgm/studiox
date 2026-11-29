package leads

import (
	"time"

	"github.com/google/uuid"
)

// BirthdayApprovalStatus mirrors LeadStatus's string-enum pattern.
type BirthdayApprovalStatus string

const (
	BirthdayPending  BirthdayApprovalStatus = "pending"
	BirthdayApproved BirthdayApprovalStatus = "approved"
	BirthdayRejected BirthdayApprovalStatus = "rejected"
	BirthdaySent     BirthdayApprovalStatus = "sent"
	BirthdayExpired  BirthdayApprovalStatus = "expired"
)

func (s BirthdayApprovalStatus) Valid() bool {
	switch s {
	case BirthdayPending, BirthdayApproved, BirthdayRejected, BirthdaySent, BirthdayExpired:
		return true
	}
	return false
}

// LeadBirthday is one lead's recurring birthday (month/day only, no year —
// a birthday repeats annually) for the calendar view at
// GET /leads/birthdays-calendar. Distinct from BirthdayApproval: this is the
// full year-round picture across every lead with a date_of_birth set, not
// just the narrow "tomorrow" window the approval queue tracks.
type LeadBirthday struct {
	LeadID uuid.UUID `json:"leadId"`
	Name   string    `json:"name"`
	Phone  string    `json:"phone,omitempty"`
	Month  int       `json:"month"` // 1-12
	Day    int       `json:"day"`   // 1-31
	Status string    `json:"status"`
}

// BirthdayApproval is one lead's pending/decided birthday-message send for
// a given scheduled_date — created by BirthdayApprovalWorker the day
// before, reviewed by the studio owner (approve/edit/reject), and
// dispatched by messaging.BirthdaySendWorker once approved. See migration
// 20261106010001_birthday_reminders.sql.
type BirthdayApproval struct {
	ID            uuid.UUID              `json:"id"`
	StudioID      uuid.UUID              `json:"studioId"`
	LeadID        uuid.UUID              `json:"leadId"`
	LeadName      string                 `json:"leadName,omitempty"`
	LeadPhone     string                 `json:"leadPhone,omitempty"`
	ScheduledDate time.Time              `json:"scheduledDate"`
	MessageBody   string                 `json:"messageBody"`
	ImageURL      string                 `json:"imageUrl,omitempty"`
	Status        BirthdayApprovalStatus `json:"status"`
	CreatedAt     time.Time              `json:"createdAt"`
	DecidedAt     *time.Time             `json:"decidedAt,omitempty"`
	DecidedBy     *uuid.UUID             `json:"decidedBy,omitempty"`
}
