package leads

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
)

var ErrBirthdayApprovalInvalidTransition = errors.New("birthday approval is already decided or sent")

func (s *Service) ListBirthdayApprovals(ctx context.Context, studioID uuid.UUID, status BirthdayApprovalStatus) ([]BirthdayApproval, error) {
	if status != "" && !status.Valid() {
		return nil, fmt.Errorf("invalid status %q", status)
	}
	return s.repo.ListBirthdayApprovals(ctx, studioID, status)
}

func (s *Service) GetBirthdayApproval(ctx context.Context, studioID, id uuid.UUID) (*BirthdayApproval, error) {
	return s.repo.GetBirthdayApproval(ctx, studioID, id)
}

// ListLeadBirthdays powers the calendar view — every lead with a
// date_of_birth set, for the whole year, not just the approval queue's
// narrow "tomorrow" window.
func (s *Service) ListLeadBirthdays(ctx context.Context, studioID uuid.UUID) ([]LeadBirthday, error) {
	return s.repo.ListLeadBirthdays(ctx, studioID)
}

// UpdateBirthdayApprovalInput is the approval-queue review action: edit the
// message/image and/or decide (approve/reject). A nil field keeps the
// approval's current value — same "nil means unchanged" convention as
// patchLeadReq.
type UpdateBirthdayApprovalInput struct {
	MessageBody *string
	ImageURL    *string
	Status      *BirthdayApprovalStatus
	DecidedBy   uuid.UUID
}

// UpdateBirthdayApproval edits and/or decides one pending approval. Only a
// currently-pending row can move to approved/rejected — a row already
// sent/expired/decided can't be re-decided, and the owner can't approve
// something the send worker already dispatched.
func (s *Service) UpdateBirthdayApproval(ctx context.Context, studioID, id uuid.UUID, in UpdateBirthdayApprovalInput) (*BirthdayApproval, error) {
	current, err := s.repo.GetBirthdayApproval(ctx, studioID, id)
	if err != nil {
		return nil, err
	}

	if in.MessageBody != nil || in.ImageURL != nil {
		if current.Status != BirthdayPending {
			return nil, ErrBirthdayApprovalInvalidTransition
		}
		messageBody := current.MessageBody
		if in.MessageBody != nil {
			messageBody = *in.MessageBody
		}
		imageURL := current.ImageURL
		if in.ImageURL != nil {
			imageURL = *in.ImageURL
		}
		if err := s.repo.UpdateBirthdayApprovalMessage(ctx, studioID, id, messageBody, imageURL); err != nil {
			return nil, err
		}
	}

	if in.Status != nil {
		if !in.Status.Valid() {
			return nil, fmt.Errorf("invalid status %q", *in.Status)
		}
		if current.Status != BirthdayPending {
			return nil, ErrBirthdayApprovalInvalidTransition
		}
		if *in.Status != BirthdayApproved && *in.Status != BirthdayRejected {
			return nil, fmt.Errorf("owner may only set status to approved or rejected, got %q", *in.Status)
		}
		var decidedBy *uuid.UUID
		if in.DecidedBy != uuid.Nil {
			decidedBy = &in.DecidedBy
		}
		if err := s.repo.DecideBirthdayApproval(ctx, studioID, id, *in.Status, decidedBy); err != nil {
			return nil, err
		}
	}

	return s.repo.GetBirthdayApproval(ctx, studioID, id)
}
