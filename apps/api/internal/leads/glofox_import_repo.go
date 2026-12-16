package leads

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// ImportIndexRow is the slice of a lead the Glofox importer needs to decide
// whether an incoming Glofox person already exists.
type ImportIndexRow struct {
	ID             uuid.UUID
	GlofoxMemberID string
	Email          string // lower-cased
	Phone          string
	FirstName      string
	Status         LeadStatus
	Tags           []string
	HasDOB         bool
}

// ListImportIndex returns every lead of the studio in the minimal shape the
// Glofox importer matches against (one query instead of one per person).
func (r *Repo) ListImportIndex(ctx context.Context, studioID uuid.UUID) ([]ImportIndexRow, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, COALESCE(glofox_member_id, ''), lower(COALESCE(email, '')), COALESCE(phone, ''),
		       COALESCE(first_name, ''), COALESCE(status, ''), COALESCE(tags, '{}'), date_of_birth IS NOT NULL
		FROM leads WHERE studio_id = $1`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list import index: %w", err)
	}
	defer rows.Close()
	var out []ImportIndexRow
	for rows.Next() {
		var x ImportIndexRow
		var st string
		if err := rows.Scan(&x.ID, &x.GlofoxMemberID, &x.Email, &x.Phone, &x.FirstName, &st, &x.Tags, &x.HasDOB); err != nil {
			return nil, fmt.Errorf("scan import index: %w", err)
		}
		x.Status = LeadStatus(st)
		out = append(out, x)
	}
	return out, rows.Err()
}

// ApplyGlofoxMatch records what Glofox said about a lead that already exists:
//   - fills in the Glofox id (never overwriting one already set);
//   - moves the status when newStatus is non-nil;
//   - fills in the date of birth ONLY when the lead has none (never overwrites);
//   - replaces the importer-owned tags (those starting "glofox") with glofoxTags,
//     leaving every tag the studio created itself untouched.
//
// This is deliberately NOT UpdateStatus: that also queues a Google Sheets export and
// pushes the lead back INTO Glofox (creating a duplicate there) and would fire for
// every one of thousands of imported rows. This writes only those columns — no
// outbox, no CRM call, no messaging.
func (r *Repo) ApplyGlofoxMatch(ctx context.Context, studioID, id uuid.UUID, glofoxID string, newStatus *LeadStatus, dob *time.Time, glofoxTags []string) error {
	var st *string
	if newStatus != nil {
		s := string(*newStatus)
		st = &s
	}
	if glofoxTags == nil {
		glofoxTags = []string{}
	}
	tag, err := r.pool.Exec(ctx, `
		UPDATE leads
		SET glofox_member_id = CASE WHEN glofox_member_id = '' THEN $3 ELSE glofox_member_id END,
		    status = COALESCE($4, status),
		    date_of_birth = COALESCE(date_of_birth, $5::date),
		    tags = ARRAY(SELECT t FROM unnest(COALESCE(tags, '{}')) t WHERE NOT (t = 'glofox' OR t LIKE 'glofox:%' OR t LIKE 'glofox-%')) || $6::text[],
		    updated_at = now()
		WHERE studio_id = $1 AND id = $2`, studioID, id, glofoxID, st, dob, glofoxTags)
	if err != nil {
		return fmt.Errorf("apply glofox match: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return nil
}

// BackfillCreatedAt moves the created_at of ONE Glofox-imported lead (source
// "glofox", matched by Glofox id) back to the date that person joined Glofox.
// It only ever moves a date EARLIER and only touches leads the importer itself
// created — a lead that came from anywhere else (sheet, WhatsApp, Meta, form) keeps
// its date. With apply=false it changes nothing and just reports whether it would.
func (r *Repo) BackfillCreatedAt(ctx context.Context, studioID uuid.UUID, glofoxID string, t time.Time, apply bool) (bool, error) {
	if !apply {
		var n int
		err := r.pool.QueryRow(ctx, `SELECT count(*) FROM leads WHERE studio_id=$1 AND glofox_member_id=$2 AND source='glofox' AND created_at > $3`,
			studioID, glofoxID, t).Scan(&n)
		return n > 0, err
	}
	tag, err := r.pool.Exec(ctx, `UPDATE leads SET created_at = $3 WHERE studio_id=$1 AND glofox_member_id=$2 AND source='glofox' AND created_at > $3`,
		studioID, glofoxID, t)
	if err != nil {
		return false, fmt.Errorf("backfill created_at: %w", err)
	}
	return tag.RowsAffected() > 0, nil
}

// ReviewLead is one existing lead shown next to a skipped Glofox person.
type ReviewLead struct {
	ID              uuid.UUID `json:"id"`
	Name            string    `json:"name"`
	FirstName       string    `json:"-"`
	LastName        string    `json:"-"`
	Email           string    `json:"email"`
	Phone           string    `json:"phone"`
	Status          string    `json:"status"`
	Source          string    `json:"source"`
	Dated           time.Time `json:"dated"`
	ContactAttempts int       `json:"contactAttempts"`
	Conversations   int       `json:"conversations"`
	// CanHide: only a lead with no conversations and no outreach history may be hidden.
	CanHide bool `json:"canHide"`
}

// ReviewDetails loads the lead facts the review screen needs.
func (r *Repo) ReviewDetails(ctx context.Context, studioID uuid.UUID, ids []uuid.UUID) ([]ReviewLead, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT l.id, COALESCE(l.name,''), COALESCE(l.first_name,''), COALESCE(l.last_name,''), COALESCE(l.email,''), COALESCE(l.phone,''),
		       l.status, COALESCE(l.source,''), l.created_at, COALESCE(l.contact_attempts,0),
		       (SELECT count(*) FROM conversations c WHERE c.lead_id = l.id)
		FROM leads l WHERE l.studio_id = $1 AND l.id = ANY($2::uuid[])`, studioID, uuidStrings(ids))
	if err != nil {
		return nil, fmt.Errorf("review details: %w", err)
	}
	defer rows.Close()
	var out []ReviewLead
	for rows.Next() {
		var x ReviewLead
		if err := rows.Scan(&x.ID, &x.Name, &x.FirstName, &x.LastName, &x.Email, &x.Phone, &x.Status, &x.Source, &x.Dated, &x.ContactAttempts, &x.Conversations); err != nil {
			return nil, fmt.Errorf("scan review lead: %w", err)
		}
		x.CanHide = x.Conversations == 0 && x.ContactAttempts == 0
		out = append(out, x)
	}
	return out, rows.Err()
}

// HideLeads hides duplicate leads: it sets deleted_at, and the restrictive
// row-level policy then removes them from every query. Nothing is deleted. A lead
// is hidden ONLY if it has no conversation and no contact attempts (so no inbox
// thread or outreach history disappears), and only within the given studio.
// Returns how many were actually hidden.
func (r *Repo) HideLeads(ctx context.Context, studioID uuid.UUID, ids []uuid.UUID, actor *uuid.UUID) (int, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// The hide policy is also applied to the row AS UPDATED, so the update that sets
	// deleted_at would be refused. This transaction (and only this one) opts in to
	// seeing hidden rows, exactly as UnhideLead does.
	if _, err := tx.Exec(ctx, `SELECT set_config('app.show_hidden', 'true', true)`); err != nil {
		return 0, fmt.Errorf("show hidden: %w", err)
	}
	tag, err := tx.Exec(ctx, `
		UPDATE leads l SET deleted_at = now(), deleted_by = $3, updated_at = now(),
		       tags = array_append(COALESCE(l.tags, '{}'), 'hidden:glofox-duplicate')
		WHERE l.studio_id = $1 AND l.id = ANY($2::uuid[]) AND l.deleted_at IS NULL
		  AND COALESCE(l.contact_attempts, 0) = 0
		  AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.lead_id = l.id)`, studioID, uuidStrings(ids), actor)
	if err != nil {
		return 0, fmt.Errorf("hide leads: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, fmt.Errorf("commit: %w", err)
	}
	return int(tag.RowsAffected()), nil
}

// UnhideLead restores a hidden lead. It needs to SEE the hidden row, so it opts in
// to app.show_hidden for its own transaction only.
func (r *Repo) UnhideLead(ctx context.Context, studioID, id uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `SELECT set_config('app.show_hidden', 'true', true)`); err != nil {
		return fmt.Errorf("show hidden: %w", err)
	}
	// Only a lead the Glofox review hid (it carries our marker tag) can be restored here.
	tag, err := tx.Exec(ctx, `UPDATE leads SET deleted_at = NULL, deleted_by = NULL, updated_at = now(),
		tags = array_remove(COALESCE(tags,'{}'), 'hidden:glofox-duplicate')
		WHERE studio_id = $1 AND id = $2 AND deleted_at IS NOT NULL AND 'hidden:glofox-duplicate' = ANY(COALESCE(tags,'{}'))`, studioID, id)
	if err != nil {
		return fmt.Errorf("unhide: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return tx.Commit(ctx)
}

// IgnoredGlofoxIDs returns the skipped Glofox people the studio chose to ignore.
func (r *Repo) IgnoredGlofoxIDs(ctx context.Context, studioID uuid.UUID) (map[string]bool, error) {
	rows, err := r.pool.Query(ctx, `SELECT glofox_id FROM glofox_review_ignored WHERE studio_id = $1`, studioID)
	if err != nil {
		return nil, fmt.Errorf("ignored ids: %w", err)
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// IgnoreGlofoxID records that the studio does not want this Glofox person reviewed.
func (r *Repo) IgnoreGlofoxID(ctx context.Context, studioID uuid.UUID, glofoxID string, actor *uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO glofox_review_ignored (studio_id, glofox_id, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, studioID, glofoxID, actor)
	if err != nil {
		return fmt.Errorf("ignore glofox id: %w", err)
	}
	return nil
}

// HiddenLead is a duplicate the Glofox review hid, shown so it can be restored.
type HiddenLead struct {
	ID       uuid.UUID `json:"id"`
	Name     string    `json:"name"`
	Email    string    `json:"email"`
	Phone    string    `json:"phone"`
	Status   string    `json:"status"`
	Source   string    `json:"source"`
	Dated    time.Time `json:"dated"`
	HiddenAt time.Time `json:"hiddenAt"`
}

// ListHiddenLeads returns the leads the Glofox review hid for this studio, newest
// hidden first. Hidden rows are invisible to every normal query, so this reads in a
// transaction that opts in to seeing them.
func (r *Repo) ListHiddenLeads(ctx context.Context, studioID uuid.UUID) ([]HiddenLead, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `SELECT set_config('app.show_hidden', 'true', true)`); err != nil {
		return nil, fmt.Errorf("show hidden: %w", err)
	}
	rows, err := tx.Query(ctx, `
		SELECT id, COALESCE(name,''), COALESCE(email,''), COALESCE(phone,''), status, COALESCE(source,''), created_at, deleted_at
		FROM leads
		WHERE studio_id = $1 AND deleted_at IS NOT NULL AND 'hidden:glofox-duplicate' = ANY(COALESCE(tags,'{}'))
		ORDER BY deleted_at DESC LIMIT 500`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list hidden: %w", err)
	}
	defer rows.Close()
	var out []HiddenLead
	for rows.Next() {
		var h HiddenLead
		if err := rows.Scan(&h.ID, &h.Name, &h.Email, &h.Phone, &h.Status, &h.Source, &h.Dated, &h.HiddenAt); err != nil {
			return nil, fmt.Errorf("scan hidden: %w", err)
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// uuidStrings converts ids to text for use as an `$n::uuid[]` parameter. Production
// reaches Postgres through PgBouncer in simple-protocol mode, where pgx cannot encode
// a []uuid.UUID; a []string cast in SQL works in every mode.
func uuidStrings(ids []uuid.UUID) []string {
	out := make([]string, len(ids))
	for i, id := range ids {
		out[i] = id.String()
	}
	return out
}
