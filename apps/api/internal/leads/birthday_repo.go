package leads

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// FindLeadsWithBirthdayOn returns every lead in studioID whose date_of_birth
// falls on the given month/day (any year), excluding one already notified
// this calendar year (birthday_last_notified_year) — mirrors
// ListRemindersDueWithin's "consumed once" shape, just keyed by year
// instead of a notified_at timestamp since a birthday recurs annually.
func (r *Repo) FindLeadsWithBirthdayOn(ctx context.Context, studioID uuid.UUID, month, day, year int) ([]Lead, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, COALESCE(name, ''), COALESCE(first_name, ''), COALESCE(phone, ''), date_of_birth
		FROM leads
		WHERE studio_id = $1
		  AND date_of_birth IS NOT NULL
		  AND EXTRACT(MONTH FROM date_of_birth) = $2
		  AND EXTRACT(DAY FROM date_of_birth) = $3
		  AND (birthday_last_notified_year IS NULL OR birthday_last_notified_year < $4)
	`, studioID, month, day, year)
	if err != nil {
		return nil, fmt.Errorf("find leads with birthday on: %w", err)
	}
	defer rows.Close()

	out := []Lead{}
	for rows.Next() {
		var l Lead
		l.StudioID = studioID
		if err := rows.Scan(&l.ID, &l.Name, &l.FirstName, &l.Phone, &l.DateOfBirth); err != nil {
			return nil, fmt.Errorf("scan birthday lead: %w", err)
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// ListLeadBirthdays returns every lead in studioID that has a date_of_birth
// set, for the full year-round calendar view — unlike
// FindLeadsWithBirthdayOn this is not scoped to a single day and ignores
// birthday_last_notified_year entirely (the calendar shows every birthday,
// notified or not).
func (r *Repo) ListLeadBirthdays(ctx context.Context, studioID uuid.UUID) ([]LeadBirthday, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, COALESCE(name, ''), COALESCE(phone, ''),
		       EXTRACT(MONTH FROM date_of_birth)::int, EXTRACT(DAY FROM date_of_birth)::int, status
		FROM leads
		WHERE studio_id = $1 AND date_of_birth IS NOT NULL
		ORDER BY EXTRACT(MONTH FROM date_of_birth), EXTRACT(DAY FROM date_of_birth)
	`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list lead birthdays: %w", err)
	}
	defer rows.Close()

	out := []LeadBirthday{}
	for rows.Next() {
		var b LeadBirthday
		if err := rows.Scan(&b.LeadID, &b.Name, &b.Phone, &b.Month, &b.Day, &b.Status); err != nil {
			return nil, fmt.Errorf("scan lead birthday: %w", err)
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

// CreateBirthdayApproval inserts a pending approval row for leadID's
// scheduledDate. Returns created=false (no error) if one already exists
// for this lead/date — the (lead_id, scheduled_date) unique constraint
// makes this safe to call repeatedly across worker restarts without ever
// duplicating a pending approval.
func (r *Repo) CreateBirthdayApproval(ctx context.Context, studioID, leadID uuid.UUID, scheduledDate time.Time, messageBody, imageURL string) (created bool, err error) {
	tag, err := r.pool.Exec(ctx, `
		INSERT INTO birthday_approvals (studio_id, lead_id, scheduled_date, message_body, image_url, status)
		VALUES ($1, $2, $3, $4, $5, 'pending')
		ON CONFLICT (lead_id, scheduled_date) DO NOTHING
	`, studioID, leadID, scheduledDate, messageBody, nullIfEmptyBirthday(imageURL))
	if err != nil {
		return false, fmt.Errorf("create birthday approval: %w", err)
	}
	return tag.RowsAffected() > 0, nil
}

func scanBirthdayApproval(row pgx.Row) (*BirthdayApproval, error) {
	var a BirthdayApproval
	var imageURL *string
	if err := row.Scan(&a.ID, &a.StudioID, &a.LeadID, &a.LeadName, &a.LeadPhone, &a.ScheduledDate,
		&a.MessageBody, &imageURL, &a.Status, &a.CreatedAt, &a.DecidedAt, &a.DecidedBy); err != nil {
		return nil, err
	}
	if imageURL != nil {
		a.ImageURL = *imageURL
	}
	return &a, nil
}

const birthdayApprovalSelect = `
	SELECT ba.id, ba.studio_id, ba.lead_id, COALESCE(l.name, ''), COALESCE(l.phone, ''), ba.scheduled_date,
	       ba.message_body, ba.image_url, ba.status, ba.created_at, ba.decided_at, ba.decided_by
	FROM birthday_approvals ba
	JOIN leads l ON l.id = ba.lead_id
`

// ListBirthdayApprovals lists a studio's approval-queue rows, optionally
// filtered by status ("" means every status) — newest first.
func (r *Repo) ListBirthdayApprovals(ctx context.Context, studioID uuid.UUID, status BirthdayApprovalStatus) ([]BirthdayApproval, error) {
	query := birthdayApprovalSelect + ` WHERE ba.studio_id = $1`
	args := []any{studioID}
	if status != "" {
		query += ` AND ba.status = $2`
		args = append(args, status)
	}
	query += ` ORDER BY ba.scheduled_date DESC, ba.created_at DESC`

	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list birthday approvals: %w", err)
	}
	defer rows.Close()

	out := []BirthdayApproval{}
	for rows.Next() {
		a, err := scanBirthdayApproval(rows)
		if err != nil {
			return nil, fmt.Errorf("scan birthday approval: %w", err)
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

var ErrBirthdayApprovalNotFound = errors.New("birthday approval not found")

func (r *Repo) GetBirthdayApproval(ctx context.Context, studioID, id uuid.UUID) (*BirthdayApproval, error) {
	row := r.pool.QueryRow(ctx, birthdayApprovalSelect+` WHERE ba.studio_id = $1 AND ba.id = $2`, studioID, id)
	a, err := scanBirthdayApproval(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrBirthdayApprovalNotFound
		}
		return nil, fmt.Errorf("get birthday approval: %w", err)
	}
	return a, nil
}

// UpdateBirthdayApprovalMessage edits a pending approval's message/image
// without deciding it — decided_at/decided_by are untouched (see
// DecideBirthdayApproval for the actual approve/reject step, which is
// deliberately separate so a plain edit never stamps a decision).
func (r *Repo) UpdateBirthdayApprovalMessage(ctx context.Context, studioID, id uuid.UUID, messageBody, imageURL string) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE birthday_approvals SET message_body = $3, image_url = $4
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, messageBody, nullIfEmptyBirthday(imageURL))
	if err != nil {
		return fmt.Errorf("update birthday approval message: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrBirthdayApprovalNotFound
	}
	return nil
}

// DecideBirthdayApproval records the owner's approve/reject decision.
func (r *Repo) DecideBirthdayApproval(ctx context.Context, studioID, id uuid.UUID, status BirthdayApprovalStatus, decidedBy *uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE birthday_approvals SET status = $3, decided_at = now(), decided_by = $4
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, status, decidedBy)
	if err != nil {
		return fmt.Errorf("decide birthday approval: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrBirthdayApprovalNotFound
	}
	return nil
}

// ListApprovedBirthdayApprovalsDue returns every approved row across all
// studios that's actually ready to dispatch right now:
//   - scheduled_date before today always qualifies — this is outage
//     catch-up (a send-worker gap shouldn't silently lose an approved
//     message), so it ignores the studio's send-time window entirely and
//     goes out as soon as the worker is back.
//   - scheduled_date == today only qualifies once the studio's local wall
//     clock (studios.availability_timezone, defaulting to UTC when unset)
//     has reached studios.birthday_send_hour:birthday_send_minute —
//     BirthdaySendWorker polls every ~15min (see messaging package), so
//     this is evaluated fresh on every tick rather than cached; dedup
//     against re-sending is the existing 'approved' -> 'sent' status flip
//     plus the (lead_id, scheduled_date) unique constraint, not a new
//     per-tick guard.
func (r *Repo) ListApprovedBirthdayApprovalsDue(ctx context.Context, today time.Time) ([]BirthdayApproval, error) {
	rows, err := r.pool.Query(ctx, birthdayApprovalSelect+`
		JOIN studios s ON s.id = ba.studio_id
		WHERE ba.status = 'approved'
		  AND (
		    ba.scheduled_date < $1
		    OR (
		      ba.scheduled_date = $1
		      AND (now() AT TIME ZONE COALESCE(NULLIF(s.availability_timezone, ''), 'UTC'))::time
		          >= make_time(s.birthday_send_hour::int, s.birthday_send_minute::int, 0)
		    )
		  )
	`, today)
	if err != nil {
		return nil, fmt.Errorf("list approved birthday approvals due: %w", err)
	}
	defer rows.Close()

	out := []BirthdayApproval{}
	for rows.Next() {
		a, err := scanBirthdayApproval(rows)
		if err != nil {
			return nil, fmt.Errorf("scan birthday approval: %w", err)
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

func (r *Repo) MarkBirthdayApprovalSent(ctx context.Context, id uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `UPDATE birthday_approvals SET status = 'sent' WHERE id = $1`, id)
	return err
}

// ExpireStalePendingBirthdayApprovals flips any 'pending' row whose
// scheduled_date has already passed to 'expired' — the owner didn't act in
// time, so it must never be auto-sent later. Returns how many rows were
// expired, purely for logging.
func (r *Repo) ExpireStalePendingBirthdayApprovals(ctx context.Context, today time.Time) (int64, error) {
	tag, err := r.pool.Exec(ctx, `
		UPDATE birthday_approvals SET status = 'expired' WHERE status = 'pending' AND scheduled_date < $1
	`, today)
	if err != nil {
		return 0, fmt.Errorf("expire stale birthday approvals: %w", err)
	}
	return tag.RowsAffected(), nil
}

// MarkLeadBirthdayNotifiedYear records that leadID got its birthday message
// for calendar year `year`, so FindLeadsWithBirthdayOn skips it until next
// year.
func (r *Repo) MarkLeadBirthdayNotifiedYear(ctx context.Context, leadID uuid.UUID, year int) error {
	_, err := r.pool.Exec(ctx, `UPDATE leads SET birthday_last_notified_year = $2 WHERE id = $1`, leadID, year)
	return err
}

func nullIfEmptyBirthday(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
