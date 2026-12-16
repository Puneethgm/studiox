package leads

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/projectx/api/internal/integrations/crm"
	"github.com/projectx/api/internal/integrations/glofox"
)

type Repo struct {
	pool *pgxpool.Pool
	// readPool serves read-heavy queries that can tolerate replica lag
	// (currently just Stats — see init.md §4.5's read-replica requirement).
	// Defaults to pool itself when no replica is configured (see NewRepo),
	// so every other method keeps using pool and never has to nil-check.
	readPool *pgxpool.Pool
	glofox   *glofox.Client
	crmRepo  *crm.Repo
}

// NewRepo wires the primary pool and, optionally, a read-replica pool.
// Pass the same pool for both (or nil for readPool) when no replica is
// configured — behavior is then identical to before the replica existed.
func NewRepo(pool *pgxpool.Pool, readPool *pgxpool.Pool) *Repo {
	if readPool == nil {
		readPool = pool
	}
	return &Repo{pool: pool, readPool: readPool}
}

// SetGlofoxClient wires up Glofox CRM sync for leads created/updated through
// this repo directly (the automated sheet-import and AI/automation status
// paths) — separate from the Service-level sync used by the manual "edit
// lead" HTTP flow. Nil-safe: sync is skipped entirely if never set (e.g. in
// tests, or when Glofox isn't configured).
func (r *Repo) SetGlofoxClient(gf *glofox.Client) { r.glofox = gf }

// SetCRMRepo wires the generic CRM connector (crm_connections/crm_providers
// — the same store studios use to connect Mindbody, and that the
// Attendance worker already reads from) so lead-conversion sync can prefer
// a studio's OWN connected Glofox account over the platform-wide
// GLOFOX_API_KEY/API_TOKEN/BRANCH_ID client. Nil-safe: leaving this unset
// keeps the old single-studio/env-configured behavior exactly as it was.
func (r *Repo) SetCRMRepo(cr *crm.Repo) { r.crmRepo = cr }

// glofoxClientForStudio resolves which Glofox client a given studio's lead
// sync should use: that studio's own connected Glofox CRM connection if it
// has one, falling back to fallback (the platform-wide client) otherwise.
// Any lookup/decrypt/build failure along the way just falls back too —
// this must never block or fail a lead write over a CRM-connection
// problem.
func glofoxClientForStudio(ctx context.Context, crmRepo *crm.Repo, studioID uuid.UUID, fallback *glofox.Client) *glofox.Client {
	if crmRepo == nil {
		return fallback
	}
	provider, err := crmRepo.GetProviderByName(ctx, "Glofox")
	if err != nil {
		return fallback
	}
	conn, err := crmRepo.GetActiveConnection(ctx, studioID, provider.ID)
	if err != nil {
		return fallback
	}
	creds, err := crmRepo.DecryptCredentials(conn)
	if err != nil {
		slog.Warn("Glofox | failed to decrypt studio's CRM connection, falling back to platform-wide Glofox client",
			"component", "glofox", "studio_id", studioID, "error", err.Error())
		return fallback
	}
	// Field keys match crm_providers.auth_field_defs for Glofox — the same
	// header names glofox.Client.addAuth sets on every request (see
	// attendance.Worker.tickStudio, the existing per-studio Glofox client
	// built this exact way).
	// A studio connected with its Glofox LOGIN is read-only: the import and the
	// booking sync pull from Glofox, but nothing the platform does is ever pushed
	// back (no create-lead on conversion). Returns nil — deliberately NOT the
	// platform-wide fallback, which would push this studio's leads into a
	// different Glofox account.
	if crm.IsGlofoxSession(creds) {
		return nil
	}
	if gf := crmRepo.GlofoxClient(conn, creds); gf != nil {
		return gf
	}
	return fallback
}

// syncLeadToGlofoxAsync fires the Glofox CRM sync in the background and never
// blocks or fails the caller — mirrors the fire-and-forget sync used by the
// manual lead-edit flow (Service.UpdateLead), but shared here so the
// automated paths (sheet import, AI/automation status changes) get the same
// behavior instead of silently skipping Glofox entirely.
func (r *Repo) syncLeadToGlofoxAsync(ctx context.Context, l *Lead, status LeadStatus) {
	if l == nil {
		return
	}
	gf := glofoxClientForStudio(ctx, r.crmRepo, l.StudioID, r.glofox)
	if gf == nil {
		return
	}
	if status != StatusTrialBooked && status != StatusMember {
		return
	}
	gfStatus := glofox.GlofoxStatusTrial
	if status == StatusMember {
		gfStatus = glofox.GlofoxStatusMember
	}
	leadID := l.ID
	leadName := strings.TrimSpace(l.FirstName + " " + l.LastName)
	if leadName == "" {
		leadName = l.Name
	}
	leadEmail := l.Email
	leadPhone := l.Phone
	firstName := l.FirstName
	lastName := l.LastName
	if lastName == "" {
		// Glofox rejects the request outright without a last name — many
		// WhatsApp leads only ever give a first name.
		lastName = "-"
	}
	gender := l.Gender
	birthDate := ""
	if l.DateOfBirth != nil {
		birthDate = l.DateOfBirth.Format("2006-01-02")
	}
	go func() {
		gCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		out, err := gf.CreateLead(gCtx, glofox.CreateLeadInput{
			Email:         leadEmail,
			FirstName:     firstName,
			LastName:      lastName,
			Phone:         leadPhone,
			LeadStatus:    gfStatus,
			ContactSource: l.Source,
			Gender:        gender,
			BirthDate:     birthDate,
		})
		if err != nil {
			slog.Warn("Glofox | Lead sync failed — lead conversion not reflected in Glofox CRM",
				"component", "glofox",
				"lead_id", leadID,
				"lead_name", leadName,
				"lead_email", leadEmail,
				"new_status", string(status),
				"glofox_status", string(gfStatus),
				"error", err.Error(),
			)
		} else {
			slog.Info("Glofox | Lead synced to Glofox CRM",
				"component", "glofox",
				"lead_id", leadID,
				"lead_name", leadName,
				"lead_email", leadEmail,
				"new_status", string(status),
				"glofox_status", string(gfStatus),
				"glofox_id", out.Entity.ID,
			)
		}
	}()
}

// ----- campaigns -----

func (r *Repo) CreateCampaign(ctx context.Context, c *Campaign) error {
	row := r.pool.QueryRow(ctx, `
		INSERT INTO campaigns (studio_id, slug, name, description, fitness_plans, active, created_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7)
		RETURNING id, created_at, updated_at
	`, c.StudioID, c.Slug, c.Name, c.Description, c.FitnessPlans, c.Active, c.CreatedBy)
	if err := row.Scan(&c.ID, &c.CreatedAt, &c.UpdatedAt); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ErrSlugTaken
		}
		return fmt.Errorf("insert campaign: %w", err)
	}
	return nil
}

func (r *Repo) ListCampaigns(ctx context.Context, studioID uuid.UUID, limit, offset int) ([]Campaign, int, error) {
	var total int
	var err error
	if studioID == uuid.Nil {
		err = r.pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM campaigns
		`).Scan(&total)
	} else {
		err = r.pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM campaigns WHERE studio_id = $1
		`, studioID).Scan(&total)
	}
	if err != nil {
		return nil, 0, fmt.Errorf("count campaigns: %w", err)
	}

	if limit <= 0 {
		limit = 50
	}

	var rows pgx.Rows
	if studioID == uuid.Nil {
		rows, err = r.pool.Query(ctx, `
			SELECT c.id, c.studio_id, s.slug, s.name, c.slug, c.name, c.description, c.fitness_plans,
			       c.active, c.created_by, c.created_at, c.updated_at,
			       COALESCE(l.cnt, 0)
			FROM campaigns c
			JOIN studios s ON s.id = c.studio_id
			LEFT JOIN (SELECT campaign_id, COUNT(*) AS cnt FROM leads GROUP BY campaign_id) l
			  ON l.campaign_id = c.id
			ORDER BY c.created_at DESC
			LIMIT $1 OFFSET $2
		`, limit, offset)
	} else {
		rows, err = r.pool.Query(ctx, `
			SELECT c.id, c.studio_id, s.slug, s.name, c.slug, c.name, c.description, c.fitness_plans,
			       c.active, c.created_by, c.created_at, c.updated_at,
			       COALESCE(l.cnt, 0)
			FROM campaigns c
			JOIN studios s ON s.id = c.studio_id
			LEFT JOIN (SELECT campaign_id, COUNT(*) AS cnt FROM leads GROUP BY campaign_id) l
			  ON l.campaign_id = c.id
			WHERE c.studio_id = $1
			ORDER BY c.created_at DESC
			LIMIT $2 OFFSET $3
		`, studioID, limit, offset)
	}
	if err != nil {
		return nil, 0, fmt.Errorf("list campaigns: %w", err)
	}
	defer rows.Close()
	out := make([]Campaign, 0)
	for rows.Next() {
		var c Campaign
		if err := rows.Scan(&c.ID, &c.StudioID, &c.StudioSlug, &c.StudioName, &c.Slug, &c.Name, &c.Description,
			&c.FitnessPlans, &c.Active, &c.CreatedBy, &c.CreatedAt, &c.UpdatedAt, &c.LeadCount); err != nil {
			return nil, 0, fmt.Errorf("scan campaign: %w", err)
		}
		out = append(out, c)
	}
	return out, total, rows.Err()
}

func (r *Repo) GetCampaign(ctx context.Context, studioID, id uuid.UUID) (*Campaign, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT c.id, c.studio_id, s.slug, s.name, c.slug, c.name, c.description, c.fitness_plans,
		       c.active, c.created_by, c.created_at, c.updated_at,
		       COALESCE(l.cnt, 0)
		FROM campaigns c
		JOIN studios s ON s.id = c.studio_id
		LEFT JOIN (SELECT campaign_id, COUNT(*) AS cnt FROM leads GROUP BY campaign_id) l
		  ON l.campaign_id = c.id
		WHERE c.studio_id = $1 AND c.id = $2
	`, studioID, id)
	var c Campaign
	if err := row.Scan(&c.ID, &c.StudioID, &c.StudioSlug, &c.StudioName, &c.Slug, &c.Name, &c.Description,
		&c.FitnessPlans, &c.Active, &c.CreatedBy, &c.CreatedAt, &c.UpdatedAt, &c.LeadCount); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrCampaignNotFound
		}
		return nil, fmt.Errorf("get campaign: %w", err)
	}
	return &c, nil
}

// GetActiveCampaignByStudioAndSlug is the public-facing lookup.
func (r *Repo) GetActiveCampaignByStudioAndSlug(ctx context.Context, studioSlug, campaignSlug string) (*Campaign, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT c.id, c.studio_id, s.slug, s.name, c.slug, c.name, c.description, c.fitness_plans,
		       c.active, c.created_by, c.created_at, c.updated_at
		FROM campaigns c
		JOIN studios s ON s.id = c.studio_id
		WHERE s.slug = $1 AND c.slug = $2 AND c.active AND s.active
	`, studioSlug, campaignSlug)
	var c Campaign
	if err := row.Scan(&c.ID, &c.StudioID, &c.StudioSlug, &c.StudioName, &c.Slug, &c.Name, &c.Description,
		&c.FitnessPlans, &c.Active, &c.CreatedBy, &c.CreatedAt, &c.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrCampaignNotFound
		}
		return nil, fmt.Errorf("get public campaign: %w", err)
	}
	return &c, nil
}

func (r *Repo) SetCampaignActive(ctx context.Context, studioID, id uuid.UUID, active bool) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE campaigns SET active = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, active)
	if err != nil {
		return fmt.Errorf("set active: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrCampaignNotFound
	}
	return nil
}

func (r *Repo) UpdateCampaignFitnessPlans(ctx context.Context, studioID, id uuid.UUID, fitnessPlans []string) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE campaigns
		SET fitness_plans = $3,
		    updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, fitnessPlans)
	if err != nil {
		return fmt.Errorf("update campaign fitness plans: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrCampaignNotFound
	}
	return nil
}

// ----- leads -----

// ExistsLeadByPhone reports whether a lead with this phone number already
// exists for the studio. Used by the external-sheet importer to avoid
// creating (and auto-messaging) a duplicate lead when the same person
// appears in multiple rows of a third-party sheet (e.g. re-captured by an
// older, unrelated automation and then again via a newer one).
func (r *Repo) ExistsLeadByPhone(ctx context.Context, studioID uuid.UUID, phone string) (bool, error) {
	var exists bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM leads WHERE studio_id = $1 AND phone = $2)
	`, studioID, phone).Scan(&exists)
	if err != nil {
		return false, fmt.Errorf("check existing lead by phone: %w", err)
	}
	return exists, nil
}

// CreateLeadWithOutbox writes the lead and a matching outbox row in a single
// transaction so we can never have a lead in DB without a queued export, or
// vice versa.
func (r *Repo) CreateLeadWithOutbox(ctx context.Context, l *Lead, destination string, skipAutoContact bool) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if l.Status == "" {
		l.Status = StatusNew
	}

	if l.FirstName == "" && l.LastName == "" && l.Name != "" {
		parts := strings.SplitN(l.Name, " ", 2)
		l.FirstName = parts[0]
		if len(parts) > 1 {
			l.LastName = parts[1]
		}
	} else if l.Name == "" {
		l.Name = strings.TrimSpace(l.FirstName + " " + l.LastName)
	}

	if l.AutoContactStage == "" {
		l.AutoContactStage = "initial"
	}
	if l.Currency == "" {
		l.Currency = "SGD"
	}

	row := tx.QueryRow(ctx, `
		INSERT INTO leads (studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan,
		                   goals, source, status, currency, notes, contact_made, hot_lead, trial_purchased, auto_contact_stage,
		                   assigned_to, trial_attended, member_sold, monthly_fee, offer, further_notes, referrer, user_agent, ip_address,
		                   glofox_member_id, date_of_birth, external_sheet_id, created_at, tags)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29, COALESCE($30::timestamptz, now()), COALESCE($31::text[], '{}'))
		RETURNING id, status, contact_attempts, last_contacted_at, contact_made, hot_lead, trial_purchased, auto_contact_stage,
		          assigned_to, trial_attended, member_sold, monthly_fee, currency, offer, further_notes, created_at, updated_at
	`, l.StudioID, l.CampaignID, l.Name, l.FirstName, l.LastName, l.Email, l.Phone, l.FitnessPlan,
		l.Goals, l.Source, l.Status, l.Currency, l.Notes, l.ContactMade, l.HotLead, l.TrialPurchased, l.AutoContactStage,
		l.AssignedTo, l.TrialAttended, l.MemberSold, l.MonthlyFee, l.Offer, l.FurtherNotes, l.Referrer, l.UserAgent, ipText(l.IPAddress),
		l.GlofoxMemberID, l.DateOfBirth, l.ExternalSheetID, l.ImportCreatedAt, l.Tags)
	if err := row.Scan(&l.ID, &l.Status, &l.ContactAttempts, &l.LastContactedAt, &l.ContactMade, &l.HotLead, &l.TrialPurchased, &l.AutoContactStage,
		&l.AssignedTo, &l.TrialAttended, &l.MemberSold, &l.MonthlyFee, &l.Currency, &l.Offer, &l.FurtherNotes, &l.CreatedAt, &l.UpdatedAt); err != nil {
		return fmt.Errorf("insert lead: %w", err)
	}

	payload, err := json.Marshal(leadAutoContactPayload{
		ID: l.ID.String(), StudioID: l.StudioID.String(), CampaignID: l.CampaignID.String(),
		Name: l.Name, FirstName: l.FirstName, LastName: l.LastName,
		Email: l.Email, Phone: l.Phone, FitnessPlan: l.FitnessPlan,
		Goals: l.Goals, Source: l.Source, Status: string(l.Status),
		StudioName: l.StudioName, CampaignName: l.CampaignName,
		StudioSlug: l.StudioSlug, CampaignSlug: l.CampaignSlug,
	})
	if err != nil {
		return fmt.Errorf("marshal lead payload: %w", err)
	}
	if !skipAutoContact {
		if _, err := tx.Exec(ctx, `
			INSERT INTO outbox (aggregate_type, aggregate_id, event_type, destination, payload)
			VALUES ('lead', $1, 'lead.created', $2, $3)
		`, l.ID, destination, string(payload)); err != nil {
			return fmt.Errorf("insert outbox: %w", err)
		}

		// Also enqueue an autocontact job so the auto-contact worker can pick
		// it up — unless destination is already "lead_autocontact", in which
		// case the insert above already is that job; inserting it again would
		// duplicate the greeting and every scheduled follow-up.
		if destination != "lead_autocontact" {
			if _, err := tx.Exec(ctx, `
				INSERT INTO outbox (aggregate_type, aggregate_id, event_type, destination, payload)
				VALUES ('lead', $1, 'lead.created', 'lead_autocontact', $2)
			`, l.ID, string(payload)); err != nil {
				return fmt.Errorf("insert autocontact outbox: %w", err)
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	// Sync to Glofox CRM when the lead is created already at trial/member
	// status (e.g. a sheet-imported lead with Trial Purchased = YES) — this
	// path skips the AI worker's status-change flow entirely, so without
	// this it would never reach Glofox.
	r.syncLeadToGlofoxAsync(ctx, l, l.Status)

	return nil
}

// leadAutoContactPayload is the subset of a lead's fields the auto-contact worker needs
// (json.Unmarshaled straight into a leads.Lead). Shared by CreateLeadWithOutbox and
// EnqueueAutoContactForLeadsByStatus.
type leadAutoContactPayload struct {
	ID           string `json:"id"`
	StudioID     string `json:"studioId"`
	CampaignID   string `json:"campaignId"`
	Name         string `json:"name"`
	FirstName    string `json:"firstName"`
	LastName     string `json:"lastName"`
	Email        string `json:"email"`
	Phone        string `json:"phone"`
	FitnessPlan  string `json:"fitnessPlan"`
	Goals        string `json:"goals"`
	Source       string `json:"source"`
	Status       string `json:"status"`
	StudioName   string `json:"studioName"`
	CampaignName string `json:"campaignName"`
	StudioSlug   string `json:"studioSlug"`
	CampaignSlug string `json:"campaignSlug"`
}

// EnqueueAutoContactForLeadsByStatus hands every existing lead at the given status over to
// the AI auto-contact worker. Only never-contacted leads (contact_attempts = 0,
// last_contacted_at IS NULL) without an already-queued job are eligible, so this is safe
// to run more than once without double-messaging anyone.
func (r *Repo) EnqueueAutoContactForLeadsByStatus(ctx context.Context, studioID uuid.UUID, status LeadStatus) (int, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	rows, err := tx.Query(ctx, `
		SELECT l.id, l.studio_id, l.campaign_id, l.name, COALESCE(l.first_name, ''), COALESCE(l.last_name, ''),
		       l.email, l.phone, l.fitness_plan, l.goals, l.source, l.status,
		       s.name, c.name, s.slug, c.slug
		FROM leads l
		JOIN studios s ON s.id = l.studio_id
		JOIN campaigns c ON c.id = l.campaign_id
		WHERE l.studio_id = $1 AND l.status = $2
		  AND l.contact_attempts = 0 AND l.last_contacted_at IS NULL
		  AND NOT EXISTS (
		    SELECT 1 FROM outbox o
		    WHERE o.aggregate_type = 'lead' AND o.aggregate_id = l.id
		      AND o.destination = 'lead_autocontact' AND o.status != 'dead'
		  )
	`, studioID, status)
	if err != nil {
		return 0, fmt.Errorf("select leads for bulk auto-contact: %w", err)
	}

	type scannedLead struct {
		id      uuid.UUID
		payload leadAutoContactPayload
	}
	var leads []scannedLead
	for rows.Next() {
		var sl scannedLead
		if err := rows.Scan(&sl.id, &sl.payload.StudioID, &sl.payload.CampaignID, &sl.payload.Name, &sl.payload.FirstName, &sl.payload.LastName,
			&sl.payload.Email, &sl.payload.Phone, &sl.payload.FitnessPlan, &sl.payload.Goals, &sl.payload.Source, &sl.payload.Status,
			&sl.payload.StudioName, &sl.payload.CampaignName, &sl.payload.StudioSlug, &sl.payload.CampaignSlug); err != nil {
			rows.Close()
			return 0, fmt.Errorf("scan lead for bulk auto-contact: %w", err)
		}
		sl.payload.ID = sl.id.String()
		leads = append(leads, sl)
	}
	if err := rows.Err(); err != nil {
		return 0, fmt.Errorf("iterate leads for bulk auto-contact: %w", err)
	}
	rows.Close()

	for _, sl := range leads {
		payload, err := json.Marshal(sl.payload)
		if err != nil {
			return 0, fmt.Errorf("marshal lead payload: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO outbox (aggregate_type, aggregate_id, event_type, destination, payload)
			VALUES ('lead', $1, 'lead.created', 'lead_autocontact', $2)
		`, sl.id, string(payload)); err != nil {
			return 0, fmt.Errorf("insert autocontact outbox: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, fmt.Errorf("commit: %w", err)
	}
	return len(leads), nil
}

type ListLeadsFilter struct {
	CampaignID   *uuid.UUID
	Status       *LeadStatus
	Statuses     []LeadStatus
	MaxAttempts  *int
	StartDate    string
	EndDate      string
	DurationDays int
	Source       string
	// Tag filters to leads carrying this exact tag (array containment, not
	// substring) — single-tag for now, matching Source's own single-value
	// filter shape rather than a multi-select with no existing UI
	// precedent anywhere in this codebase.
	Tag string
	// ReminderDue restricts to leads with a manual follow-up reminder set
	// and due (reminder_at <= now()) — powers the dashboard's "Reminders
	// Due" stat card and the Leads tab's reminderDue filter.
	ReminderDue    bool
	HotLead        *bool
	ContactMade    *bool
	TrialPurchased *bool
	Limit          int
	Offset         int
	Search         string
}

// ReminderUpcoming is the minimal shape FollowupDigestWorker needs for a
// lead whose reminder is about to fire — not the full Lead type, since this
// is a tight poll query, not a user-facing list.
type ReminderUpcoming struct {
	ID           uuid.UUID
	Name         string
	Phone        string
	ReminderNote string
}

// ListRemindersDueWithin returns every lead in studioID whose reminder_at
// falls within [now, now+window] and hasn't been notified yet for the
// current reminder_at value (reminder_notified_at IS NULL) — the "warn N
// minutes before" counterpart to ReminderDue above ("already overdue").
// Deliberately separate from ListLeads/ListLeadsFilter: that method backs
// the in-app Dashboard/Leads "due now" views and must keep returning every
// still-due reminder on every call, whereas this one is consumed exactly
// once per reminder (see MarkReminderNotified) by FollowupDigestWorker's
// poll loop.
func (r *Repo) ListRemindersDueWithin(ctx context.Context, studioID uuid.UUID, window time.Duration) ([]ReminderUpcoming, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, COALESCE(name, ''), COALESCE(phone, ''), COALESCE(reminder_note, '')
		FROM leads
		WHERE studio_id = $1
		  AND reminder_at IS NOT NULL
		  AND reminder_notified_at IS NULL
		  AND reminder_at BETWEEN now() AND now() + make_interval(secs => $2)
	`, studioID, int(window.Seconds()))
	if err != nil {
		return nil, fmt.Errorf("list reminders due within: %w", err)
	}
	defer rows.Close()

	out := []ReminderUpcoming{}
	for rows.Next() {
		var l ReminderUpcoming
		if err := rows.Scan(&l.ID, &l.Name, &l.Phone, &l.ReminderNote); err != nil {
			return nil, fmt.Errorf("scan reminder: %w", err)
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// MarkReminderNotified records that the 10-minutes-before email has gone
// out for leadID's current reminder — so ListRemindersDueWithin won't
// return it again on the next poll. UpdateLead resets this back to NULL
// whenever reminder_at is changed to a new value, so an edited/rescheduled
// reminder always gets notified again.
func (r *Repo) MarkReminderNotified(ctx context.Context, studioID, leadID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE leads SET reminder_notified_at = now() WHERE studio_id = $1 AND id = $2
	`, studioID, leadID)
	return err
}

func (r *Repo) ListLeads(ctx context.Context, studioID uuid.UUID, f ListLeadsFilter) ([]Lead, int, error) {
	if f.Limit <= 0 || f.Limit > 200 {
		f.Limit = 50
	}

	conds := []string{}
	args := []any{}
	if studioID != uuid.Nil {
		conds = append(conds, "l.studio_id = $1")
		args = append(args, studioID)
	}
	if f.CampaignID != nil {
		args = append(args, *f.CampaignID)
		conds = append(conds, fmt.Sprintf("l.campaign_id = $%d", len(args)))
	}
	if len(f.Statuses) > 0 {
		placeholders := make([]string, len(f.Statuses))
		for i, s := range f.Statuses {
			args = append(args, string(s))
			placeholders[i] = fmt.Sprintf("$%d", len(args))
		}
		conds = append(conds, fmt.Sprintf("l.status IN (%s)", strings.Join(placeholders, ",")))
	} else if f.Status != nil {
		args = append(args, string(*f.Status))
		conds = append(conds, fmt.Sprintf("l.status = $%d", len(args)))
	}
	if f.MaxAttempts != nil {
		args = append(args, *f.MaxAttempts)
		conds = append(conds, fmt.Sprintf("l.contact_attempts < $%d", len(args)))
	}
	if f.Source != "" {
		args = append(args, f.Source)
		conds = append(conds, fmt.Sprintf("l.source = $%d", len(args)))
	}
	if f.Tag != "" {
		args = append(args, f.Tag)
		conds = append(conds, fmt.Sprintf("l.tags @> ARRAY[$%d]::text[]", len(args)))
	}
	if f.ReminderDue {
		conds = append(conds, "l.reminder_at IS NOT NULL AND l.reminder_at <= now()")
	}

	var dateFilter string
	if f.StartDate != "" && f.EndDate != "" {
		dateFilter = fmt.Sprintf("l.created_at >= '%s'::timestamp AND l.created_at <= '%s 23:59:59'::timestamp", sanitizeDate(f.StartDate), sanitizeDate(f.EndDate))
	} else if f.DurationDays > 0 {
		if f.DurationDays == 1 {
			dateFilter = "l.created_at >= CURRENT_DATE - INTERVAL '1 day'"
		} else {
			dateFilter = fmt.Sprintf("l.created_at >= CURRENT_DATE - INTERVAL '%d days'", f.DurationDays)
		}
	}
	if dateFilter != "" {
		conds = append(conds, dateFilter)
	}

	if f.HotLead != nil {
		args = append(args, *f.HotLead)
		conds = append(conds, fmt.Sprintf("l.hot_lead = $%d", len(args)))
	}
	if f.ContactMade != nil {
		args = append(args, *f.ContactMade)
		conds = append(conds, fmt.Sprintf("l.contact_made = $%d", len(args)))
	}
	if f.TrialPurchased != nil {
		args = append(args, *f.TrialPurchased)
		conds = append(conds, fmt.Sprintf("l.trial_purchased = $%d", len(args)))
	}
	if f.Search != "" {
		args = append(args, "%"+strings.ToLower(f.Search)+"%")
		conds = append(conds, fmt.Sprintf("(LOWER(l.name) LIKE $%d OR LOWER(COALESCE(l.first_name, '')) LIKE $%d OR LOWER(COALESCE(l.last_name, '')) LIKE $%d OR LOWER(l.email) LIKE $%d OR l.phone LIKE $%d)", len(args), len(args), len(args), len(args), len(args)))
	}
	where := "1=1"
	if len(conds) > 0 {
		where = strings.Join(conds, " AND ")
	}

	var total int
	if err := r.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM leads l WHERE `+where, args...).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count leads: %w", err)
	}

	args = append(args, f.Limit, f.Offset)
	q := `
		SELECT l.id, l.studio_id, s.name, s.slug, l.campaign_id, c.name, c.slug,
		       l.name, COALESCE(l.first_name, ''), COALESCE(l.last_name, ''), l.email, l.phone, l.fitness_plan, l.goals,
		       l.source, l.status, l.currency, l.notes, l.contact_attempts, l.last_contacted_at, l.contact_made, l.hot_lead, l.trial_purchased, l.auto_contact_stage,
		       COALESCE(l.assigned_to, ''), l.trial_attended, l.member_sold, l.monthly_fee, COALESCE(l.offer, ''), COALESCE(l.further_notes, ''),
		       l.dnd_enabled, l.needs_manual_followup, l.created_at, l.updated_at, l.glofox_member_id, l.tags, l.reminder_at, l.reminder_note
		FROM leads l
		JOIN campaigns c ON c.id = l.campaign_id
		JOIN studios s ON s.id = l.studio_id
		WHERE ` + where + `
		ORDER BY l.created_at DESC
		LIMIT $` + fmt.Sprint(len(args)-1) + ` OFFSET $` + fmt.Sprint(len(args))

	rows, err := r.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("list leads: %w", err)
	}
	defer rows.Close()

	out := make([]Lead, 0)
	for rows.Next() {
		var l Lead
		if err := rows.Scan(&l.ID, &l.StudioID, &l.StudioName, &l.StudioSlug, &l.CampaignID, &l.CampaignName, &l.CampaignSlug,
			&l.Name, &l.FirstName, &l.LastName, &l.Email, &l.Phone, &l.FitnessPlan, &l.Goals,
			&l.Source, &l.Status, &l.Currency, &l.Notes, &l.ContactAttempts, &l.LastContactedAt, &l.ContactMade, &l.HotLead, &l.TrialPurchased, &l.AutoContactStage,
			&l.AssignedTo, &l.TrialAttended, &l.MemberSold, &l.MonthlyFee, &l.Offer, &l.FurtherNotes, &l.DNDEnabled, &l.NeedsManualFollowup, &l.CreatedAt, &l.UpdatedAt, &l.GlofoxMemberID, &l.Tags, &l.ReminderAt, &l.ReminderNote); err != nil {
			return nil, 0, fmt.Errorf("scan lead: %w", err)
		}
		out = append(out, l)
	}
	return out, total, rows.Err()
}

func (r *Repo) GetLead(ctx context.Context, studioID, id uuid.UUID) (*Lead, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT l.id, l.studio_id, s.name, s.slug, l.campaign_id, c.name, c.slug,
		       l.name, COALESCE(l.first_name, ''), COALESCE(l.last_name, ''), l.email, l.phone, l.fitness_plan, l.goals,
		       l.source, l.status, l.currency, l.notes, l.contact_attempts, l.last_contacted_at, l.contact_made, l.hot_lead, l.trial_purchased, l.auto_contact_stage,
		       COALESCE(l.assigned_to, ''), l.trial_attended, l.member_sold, l.monthly_fee, COALESCE(l.offer, ''), COALESCE(l.further_notes, ''),
		       l.dnd_enabled, l.needs_manual_followup, l.created_at, l.updated_at, COALESCE(l.gender, ''), l.date_of_birth, l.glofox_member_id, l.tags, l.reminder_at, l.reminder_note
		FROM leads l
		JOIN campaigns c ON c.id = l.campaign_id
		JOIN studios s ON s.id = l.studio_id
		WHERE l.studio_id = $1 AND l.id = $2
	`, studioID, id)
	var l Lead
	if err := row.Scan(&l.ID, &l.StudioID, &l.StudioName, &l.StudioSlug, &l.CampaignID, &l.CampaignName, &l.CampaignSlug,
		&l.Name, &l.FirstName, &l.LastName, &l.Email, &l.Phone, &l.FitnessPlan, &l.Goals,
		&l.Source, &l.Status, &l.Currency, &l.Notes, &l.ContactAttempts, &l.LastContactedAt, &l.ContactMade, &l.HotLead, &l.TrialPurchased, &l.AutoContactStage,
		&l.AssignedTo, &l.TrialAttended, &l.MemberSold, &l.MonthlyFee, &l.Offer, &l.FurtherNotes, &l.DNDEnabled, &l.NeedsManualFollowup, &l.CreatedAt, &l.UpdatedAt, &l.Gender, &l.DateOfBirth, &l.GlofoxMemberID, &l.Tags, &l.ReminderAt, &l.ReminderNote); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrLeadNotFound
		}
		return nil, fmt.Errorf("get lead: %w", err)
	}
	return &l, nil
}

// DeleteLead permanently removes a lead. Refuses (ErrLeadHasPayments)
// rather than deleting if the lead has any payment/subscription history —
// user_subscriptions.lead_id is ON DELETE CASCADE, so deleting the lead row
// directly would silently destroy those financial records too. Every other
// table referencing leads(id) is ON DELETE SET NULL (conversations,
// contact_identities, knowledge_gaps, etc.), so this just detaches the
// lead from its conversation/chat history rather than deleting that too.
func (r *Repo) DeleteLead(ctx context.Context, studioID, id uuid.UUID) error {
	var hasPayments bool
	if err := r.pool.QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM user_subscriptions WHERE lead_id = $1)
	`, id).Scan(&hasPayments); err != nil {
		return fmt.Errorf("check payment history: %w", err)
	}
	if hasPayments {
		return ErrLeadHasPayments
	}
	tag, err := r.pool.Exec(ctx, `DELETE FROM leads WHERE studio_id = $1 AND id = $2`, studioID, id)
	if err != nil {
		return fmt.Errorf("delete lead: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return nil
}

func (r *Repo) GetLeadTx(ctx context.Context, tx pgx.Tx, studioID, id uuid.UUID) (*Lead, error) {
	row := tx.QueryRow(ctx, `
		SELECT l.id, l.studio_id, s.name, s.slug, l.campaign_id, c.name, c.slug,
		       l.name, COALESCE(l.first_name, ''), COALESCE(l.last_name, ''), l.email, l.phone, l.fitness_plan, l.goals,
		       l.source, l.status, l.currency, l.notes, l.contact_attempts, l.last_contacted_at, l.contact_made, l.hot_lead, l.trial_purchased, l.auto_contact_stage,
		       COALESCE(l.assigned_to, ''), l.trial_attended, l.member_sold, l.monthly_fee, COALESCE(l.offer, ''), COALESCE(l.further_notes, ''),
		       l.dnd_enabled, l.needs_manual_followup, l.created_at, l.updated_at, COALESCE(l.gender, ''), l.date_of_birth, l.glofox_member_id, l.tags, l.reminder_at, l.reminder_note
		FROM leads l
		JOIN campaigns c ON c.id = l.campaign_id
		JOIN studios s ON s.id = l.studio_id
		WHERE l.studio_id = $1 AND l.id = $2
	`, studioID, id)
	var l Lead
	if err := row.Scan(&l.ID, &l.StudioID, &l.StudioName, &l.StudioSlug, &l.CampaignID, &l.CampaignName, &l.CampaignSlug,
		&l.Name, &l.FirstName, &l.LastName, &l.Email, &l.Phone, &l.FitnessPlan, &l.Goals,
		&l.Source, &l.Status, &l.Currency, &l.Notes, &l.ContactAttempts, &l.LastContactedAt, &l.ContactMade, &l.HotLead, &l.TrialPurchased, &l.AutoContactStage,
		&l.AssignedTo, &l.TrialAttended, &l.MemberSold, &l.MonthlyFee, &l.Offer, &l.FurtherNotes, &l.DNDEnabled, &l.NeedsManualFollowup, &l.CreatedAt, &l.UpdatedAt, &l.Gender, &l.DateOfBirth, &l.GlofoxMemberID, &l.Tags, &l.ReminderAt, &l.ReminderNote); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrLeadNotFound
		}
		return nil, fmt.Errorf("get lead tx: %w", err)
	}
	return &l, nil
}

// GetLeadPublic is a minimal, auth-free lookup for the pre-payment trial
// details page — returns only what's safe to expose without a session (no
// notes, no assigned staff, no contact history).
func (r *Repo) GetLeadPublic(ctx context.Context, id uuid.UUID) (*Lead, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT l.id, l.studio_id, s.name, s.slug, l.campaign_id,
		       l.name, COALESCE(l.first_name,''), COALESCE(l.last_name,''), l.phone,
		       l.status, l.trial_purchased, COALESCE(l.gender,''), l.date_of_birth
		FROM leads l
		JOIN studios s ON s.id = l.studio_id
		WHERE l.id = $1
	`, id)
	var l Lead
	if err := row.Scan(&l.ID, &l.StudioID, &l.StudioName, &l.StudioSlug, &l.CampaignID,
		&l.Name, &l.FirstName, &l.LastName, &l.Phone,
		&l.Status, &l.TrialPurchased, &l.Gender, &l.DateOfBirth); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrLeadNotFound
		}
		return nil, fmt.Errorf("get lead public: %w", err)
	}
	return &l, nil
}

// SaveTrialCheckoutDetails saves the full name/gender/date-of-birth collected
// on the pre-payment trial details page, right before Stripe checkout is
// created. Public-facing (no studio_id scoping needed — the lead id itself,
// a UUID, is the only thing an outsider could possibly have).
func (r *Repo) SaveTrialCheckoutDetails(ctx context.Context, id uuid.UUID, fullName, gender string, dob *time.Time) error {
	fullName = strings.TrimSpace(fullName)
	parts := strings.SplitN(fullName, " ", 2)
	firstName := parts[0]
	lastName := ""
	if len(parts) > 1 {
		lastName = parts[1]
	}
	tag, err := r.pool.Exec(ctx, `
		UPDATE leads
		SET name = $2, first_name = $3, last_name = $4, gender = $5, date_of_birth = $6, updated_at = now()
		WHERE id = $1
	`, id, fullName, firstName, lastName, gender, dob)
	if err != nil {
		return fmt.Errorf("save trial checkout details: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return nil
}

// LeadStats is a tiny aggregate used by the studio overview widgets and by
// the pipeline view's column counts. One round-trip, one tiny grouped query.
type LeadStats struct {
	Total    int                `json:"total"`
	ByStatus map[LeadStatus]int `json:"byStatus"`
	Trend    LeadStatsTrend     `json:"trend"`
}

// LeadStatsTrend is a period-over-period comparison (last 30 days vs the
// 30 days before that) backing the Business Overview stat cards' trend
// badges — see AppShell... no, DashboardClient.tsx's StatCard `trend` prop.
// Approximated from created_at (there's no lead-status-history table), so
// "TrialBookings"/"ActiveMembers" really mean "leads created in that window
// that are *currently* at that status", not "transitioned to that status
// in that window" — close enough for a directional trend arrow, not exact.
type LeadStatsTrend struct {
	TotalLeads    TrendPoint `json:"totalLeads"`
	NewLeads      TrendPoint `json:"newLeads"`
	TrialBookings TrendPoint `json:"trialBookings"`
	ActiveMembers TrendPoint `json:"activeMembers"`
}

type TrendPoint struct {
	Current   int     `json:"current"`
	Previous  int     `json:"previous"`
	PctChange float64 `json:"pctChange"`
}

func newTrendPoint(current, previous int) TrendPoint {
	pct := 0.0
	if previous > 0 {
		pct = (float64(current-previous) / float64(previous)) * 100
	} else if current > 0 {
		pct = 100
	}
	return TrendPoint{Current: current, Previous: previous, PctChange: pct}
}

func (r *Repo) Stats(ctx context.Context, studioID uuid.UUID) (*LeadStats, error) {
	var rows pgx.Rows
	var err error
	// Read-scaled: runs against the read-replica pool when one is
	// configured (falls back to the primary pool otherwise — see NewRepo).
	if studioID == uuid.Nil {
		rows, err = r.readPool.Query(ctx, `
			SELECT status, COUNT(*) FROM leads GROUP BY status
		`)
	} else {
		rows, err = r.readPool.Query(ctx, `
			SELECT status, COUNT(*) FROM leads WHERE studio_id = $1 GROUP BY status
		`, studioID)
	}
	if err != nil {
		return nil, fmt.Errorf("stats: %w", err)
	}
	defer rows.Close()

	out := &LeadStats{ByStatus: make(map[LeadStatus]int, 6)}
	// Seed all six statuses so the response always has the same shape.
	for _, s := range []LeadStatus{StatusNew, StatusContacted, StatusTrialBooked, StatusMember, StatusDropped, StatusPaused} {
		out.ByStatus[s] = 0
	}
	for rows.Next() {
		var status string
		var count int
		if err := rows.Scan(&status, &count); err != nil {
			return nil, fmt.Errorf("scan stats: %w", err)
		}
		out.ByStatus[LeadStatus(status)] = count
		out.Total += count
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	trend, err := r.statsTrend(ctx, studioID)
	if err != nil {
		return nil, fmt.Errorf("stats trend: %w", err)
	}
	out.Trend = *trend
	return out, nil
}

// statsTrend compares leads created in the last 30 days against the 30
// days before that, for the four counts the Business Overview stat cards
// show a trend badge for. One query per window (not a single GROUP BY, so
// each window's missing statuses still come back as explicit zeros).
func (r *Repo) statsTrend(ctx context.Context, studioID uuid.UUID) (*LeadStatsTrend, error) {
	countIn := func(ctx context.Context, since, until time.Time, status *LeadStatus) (int, error) {
		var count int
		var err error
		switch {
		case studioID == uuid.Nil && status == nil:
			err = r.readPool.QueryRow(ctx, `SELECT COUNT(*) FROM leads WHERE created_at >= $1 AND created_at < $2`, since, until).Scan(&count)
		case studioID == uuid.Nil:
			err = r.readPool.QueryRow(ctx, `SELECT COUNT(*) FROM leads WHERE created_at >= $1 AND created_at < $2 AND status = $3`, since, until, *status).Scan(&count)
		case status == nil:
			err = r.readPool.QueryRow(ctx, `SELECT COUNT(*) FROM leads WHERE studio_id = $1 AND created_at >= $2 AND created_at < $3`, studioID, since, until).Scan(&count)
		default:
			err = r.readPool.QueryRow(ctx, `SELECT COUNT(*) FROM leads WHERE studio_id = $1 AND created_at >= $2 AND created_at < $3 AND status = $4`, studioID, since, until, *status).Scan(&count)
		}
		return count, err
	}

	now := time.Now()
	currentStart, prevStart, prevEnd := now.AddDate(0, 0, -30), now.AddDate(0, 0, -60), now.AddDate(0, 0, -30)

	newStatus, trialStatus, memberStatus := StatusNew, StatusTrialBooked, StatusMember
	trend := &LeadStatsTrend{}
	specs := []struct {
		status *LeadStatus
		target *TrendPoint
	}{
		{nil, &trend.TotalLeads},
		{&newStatus, &trend.NewLeads},
		{&trialStatus, &trend.TrialBookings},
		{&memberStatus, &trend.ActiveMembers},
	}

	for _, spec := range specs {
		current, err := countIn(ctx, currentStart, now, spec.status)
		if err != nil {
			return nil, err
		}
		previous, err := countIn(ctx, prevStart, prevEnd, spec.status)
		if err != nil {
			return nil, err
		}
		*spec.target = newTrendPoint(current, previous)
	}
	return trend, nil
}

func (r *Repo) UpdateLead(ctx context.Context, studioID, id uuid.UUID, status LeadStatus, currency string, notes string, contactMade, hotLead, trialPurchased bool, firstName, lastName, fitnessPlan, assignedTo string, trialAttended, memberSold bool, monthlyFee float64, offer, furtherNotes string, tags []string, reminderAt *time.Time, reminderNote string, phone, email string) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var oldStatus, oldNotes, oldFirstName, oldLastName, oldFitnessPlan, oldAssignedTo, oldOffer, oldFurtherNotes, oldCurrency, oldPhone, oldEmail string
	var oldContactMade, oldHotLead, oldTrialPurchased, oldTrialAttended, oldMemberSold bool
	var oldMonthlyFee float64
	var oldTags []string
	var oldReminderAt *time.Time
	var oldReminderNote string
	err = tx.QueryRow(ctx, `
		SELECT status, COALESCE(notes, ''), COALESCE(first_name, ''), COALESCE(last_name, ''), COALESCE(fitness_plan, ''),
		       contact_made, hot_lead, trial_purchased,
		       COALESCE(assigned_to, ''), trial_attended, member_sold, monthly_fee, currency,
		       COALESCE(offer, ''), COALESCE(further_notes, ''), tags, reminder_at, reminder_note, COALESCE(phone, ''), COALESCE(email, '')
		FROM leads WHERE studio_id = $1 AND id = $2
	`, studioID, id).Scan(&oldStatus, &oldNotes, &oldFirstName, &oldLastName, &oldFitnessPlan,
		&oldContactMade, &oldHotLead, &oldTrialPurchased,
		&oldAssignedTo, &oldTrialAttended, &oldMemberSold, &oldMonthlyFee, &oldCurrency,
		&oldOffer, &oldFurtherNotes, &oldTags, &oldReminderAt, &oldReminderNote, &oldPhone, &oldEmail)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrLeadNotFound
		}
		return fmt.Errorf("select old details: %w", err)
	}

	if currency == "" {
		currency = "SGD"
	}

	name := strings.TrimSpace(firstName + " " + lastName)
	// Computed before the UPDATE so the same statement can reset
	// reminder_notified_at in one trip whenever reminder_at is actually
	// changing to a new value — otherwise FollowupDigestWorker's "warn 10
	// minutes before" poll would skip a rescheduled reminder, thinking it
	// already notified for the (stale) old time.
	reminderAtChangedForReset := (reminderAt == nil) != (oldReminderAt == nil) ||
		(reminderAt != nil && oldReminderAt != nil && !reminderAt.Equal(*oldReminderAt))
	tag, err := tx.Exec(ctx, `
		UPDATE leads
		SET status = $3, notes = $4, contact_made = $5, hot_lead = $6, trial_purchased = $7,
		    first_name = $8, last_name = $9, fitness_plan = $10, name = $11,
		    assigned_to = $12, trial_attended = $13, member_sold = $14, monthly_fee = $15,
		    currency = $16, offer = $17, further_notes = $18, tags = $19,
		    reminder_at = $20, reminder_note = $21, phone = $22, email = $23, updated_at = now(),
		    reminder_notified_at = CASE WHEN $24 THEN NULL ELSE reminder_notified_at END
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, string(status), notes, contactMade, hotLead, trialPurchased, firstName, lastName, fitnessPlan, name,
		assignedTo, trialAttended, memberSold, monthlyFee, currency, offer, furtherNotes, tags, reminderAt, reminderNote, phone, email,
		reminderAtChangedForReset)
	if err != nil {
		return fmt.Errorf("update lead: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}

	reminderAtChanged := (reminderAt == nil) != (oldReminderAt == nil) ||
		(reminderAt != nil && oldReminderAt != nil && !reminderAt.Equal(*oldReminderAt))
	changed := string(status) != oldStatus || notes != oldNotes || firstName != oldFirstName || lastName != oldLastName || fitnessPlan != oldFitnessPlan ||
		contactMade != oldContactMade || hotLead != oldHotLead || trialPurchased != oldTrialPurchased ||
		assignedTo != oldAssignedTo || trialAttended != oldTrialAttended || memberSold != oldMemberSold ||
		monthlyFee != oldMonthlyFee || currency != oldCurrency || offer != oldOffer || furtherNotes != oldFurtherNotes ||
		!slices.Equal(tags, oldTags) || reminderAtChanged || reminderNote != oldReminderNote || phone != oldPhone || email != oldEmail

	if changed {
		l, err := r.GetLeadTx(ctx, tx, studioID, id)
		if err != nil {
			return fmt.Errorf("get updated lead: %w", err)
		}
		payload, err := json.Marshal(l)
		if err != nil {
			return fmt.Errorf("marshal lead: %w", err)
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO outbox (aggregate_type, aggregate_id, event_type, destination, payload)
			VALUES ('lead', $1, 'lead.updated', 'google_sheets', $2)
		`, l.ID, string(payload))
		if err != nil {
			return fmt.Errorf("enqueue update outbox: %w", err)
		}
	}

	if trialAttended && !oldTrialAttended {
		var convID uuid.UUID
		err = tx.QueryRow(ctx, `
			SELECT id FROM conversations
			WHERE studio_id = $1 AND lead_id = $2
			ORDER BY updated_at DESC
			LIMIT 1
		`, studioID, id).Scan(&convID)
		if err == nil {
			msgBody := "Hi {{contact.first_name}}, we hope you're enjoying your trial! Are you ready to take the next step and become a member? Please select an option:\n1. Yes, I am ready!\n2. Not right now"
			_, err = tx.Exec(ctx, `
				INSERT INTO outbound_jobs (studio_id, conversation_id, body, attachments,
				                           source_kind, source_ref, scheduled_for, next_attempt_at)
				VALUES ($1, $2, $3, '[]'::jsonb, 'automation', $4, now(), now())
			`, studioID, convID, msgBody, fmt.Sprintf("lead:%s:trial_followup", id.String()))
			if err != nil {
				return fmt.Errorf("enqueue trial followup: %w", err)
			}

			// Enqueue future reminders for Phase 5
			delays := []time.Duration{24 * time.Hour, 72 * time.Hour}
			for i, d := range delays {
				body := "Hi {{contact.first_name}}, just checking in! Are you still interested in becoming a member at {{studio.name}}? Let us know if you have any questions!"
				if i == 1 {
					body = "Hi {{contact.first_name}}, we'd love to have you back at {{studio.name}}! Our membership spots are filling up fast. Ready to join us?"
				}
				_, err = tx.Exec(ctx, `
					INSERT INTO outbound_jobs (studio_id, conversation_id, body, attachments,
					                           source_kind, source_ref, scheduled_for, next_attempt_at)
					VALUES ($1, $2, $3, '[]'::jsonb, 'automation', $4, now() + ($5 * INTERVAL '1 second'), now() + ($5 * INTERVAL '1 second'))
				`, studioID, convID, body, fmt.Sprintf("lead:%s:trial_reminder:%d", id.String(), i+1), d.Seconds())
				if err != nil {
					return fmt.Errorf("enqueue trial reminder %d: %w", i, err)
				}
			}
		}
	}

	// Cancel any pending automated follow-ups if the lead became a member
	if string(status) == "member" && oldStatus != "member" {
		_, _ = tx.Exec(ctx, `
			DELETE FROM outbound_jobs
			WHERE studio_id = $1 AND conversation_id IN (
				SELECT id FROM conversations WHERE lead_id = $2
			) AND source_kind = 'automation' AND status = 'pending'
		`, studioID, id)
	}

	return tx.Commit(ctx)
}

// UpdateStatus updates only the lead status (used by AI worker for auto-status updates)
func (r *Repo) UpdateStatus(ctx context.Context, studioID, id uuid.UUID, status LeadStatus) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var oldStatus string
	err = tx.QueryRow(ctx, `SELECT status FROM leads WHERE studio_id = $1 AND id = $2`, studioID, id).Scan(&oldStatus)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrLeadNotFound
		}
		return fmt.Errorf("select old status: %w", err)
	}

	tag, err := tx.Exec(ctx, `
		UPDATE leads SET status = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, string(status))
	if err != nil {
		return fmt.Errorf("update status: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}

	var updatedLead *Lead
	if string(status) != oldStatus {
		l, err := r.GetLeadTx(ctx, tx, studioID, id)
		if err == nil {
			updatedLead = l
			payload, err := json.Marshal(l)
			if err == nil {
				_, _ = tx.Exec(ctx, `
					INSERT INTO outbox (aggregate_type, aggregate_id, event_type, destination, payload)
					VALUES ('lead', $1, 'lead.updated', 'google_sheets', $2)
				`, l.ID, string(payload))
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}

	// Sync to Glofox CRM when the status transition lands on trial/member —
	// covers status changes made by the AI worker or automation, which
	// (unlike the manual "edit lead" HTTP flow) don't otherwise sync.
	if string(status) != oldStatus {
		r.syncLeadToGlofoxAsync(ctx, updatedLead, status)
	}

	return nil
}

// SetDNDEnabled toggles Do Not Disturb for a lead — silencing all automated
// messaging without touching pipeline status. Returns ErrLeadNotFound if the
// lead doesn't exist for this studio.
func (r *Repo) SetDNDEnabled(ctx context.Context, studioID, id uuid.UUID, enabled bool) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE leads SET dnd_enabled = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, enabled)
	if err != nil {
		return fmt.Errorf("set dnd enabled: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return nil
}

// SetNeedsManualFollowup toggles the flag that surfaces on a lead's detail
// page (and the Leads list) when a trial booking hit a studio with trial
// payment collection disabled. Set true by the AI worker when that happens;
// cleared true→false whenever a studio_user replies to that lead — see
// ClearNeedsManualFollowupOnHumanReply.
func (r *Repo) SetNeedsManualFollowup(ctx context.Context, id uuid.UUID, needsFollowup bool) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE leads SET needs_manual_followup = $2, updated_at = now()
		WHERE id = $1
	`, id, needsFollowup)
	if err != nil {
		return fmt.Errorf("set needs manual followup: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return nil
}

// MarkLeadContacted increments contact attempts, sets last_contacted_at, and marks status=contacted.
func (r *Repo) MarkLeadContacted(ctx context.Context, id uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE leads
		SET contact_attempts = contact_attempts + 1,
			last_contacted_at = now(),
			status = 'contacted',
			updated_at = now()
		WHERE id = $1
	`, id)
	if err != nil {
		return fmt.Errorf("mark lead contacted: %w", err)
	}
	return nil
}

// ----- outbox helpers -----

type OutboxItem struct {
	ID            int64
	AggregateID   uuid.UUID
	EventType     string
	Destination   string
	Payload       []byte
	Attempts      int
	NextAttemptAt time.Time
}

func (r *Repo) ClaimOutboxBatch(ctx context.Context, destination string, n int) ([]OutboxItem, error) {
	rows, err := r.pool.Query(ctx, `
		WITH picked AS (
			SELECT id FROM outbox
			WHERE status = 'pending'
			  AND destination = $1
			  AND next_attempt_at <= now()
			ORDER BY id
			LIMIT $2
			FOR UPDATE SKIP LOCKED
		)
		UPDATE outbox o
		SET next_attempt_at = now() + INTERVAL '1 minute'
		FROM picked
		WHERE o.id = picked.id
		RETURNING o.id, o.aggregate_id, o.event_type, o.destination, o.payload, o.attempts, o.next_attempt_at
	`, destination, n)
	if err != nil {
		return nil, fmt.Errorf("claim outbox: %w", err)
	}
	defer rows.Close()

	out := make([]OutboxItem, 0)
	for rows.Next() {
		var it OutboxItem
		if err := rows.Scan(&it.ID, &it.AggregateID, &it.EventType, &it.Destination, &it.Payload, &it.Attempts, &it.NextAttemptAt); err != nil {
			return nil, fmt.Errorf("scan outbox: %w", err)
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

func (r *Repo) MarkOutboxSent(ctx context.Context, id int64) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE outbox SET status = 'sent', sent_at = now(), last_error = ''
		WHERE id = $1
	`, id)
	if err != nil {
		return fmt.Errorf("mark sent: %w", err)
	}
	return nil
}

func (r *Repo) MarkOutboxFailed(ctx context.Context, id int64, errMsg string, backoff time.Duration, dead bool) error {
	status := "pending"
	if dead {
		status = "dead"
	}
	_, err := r.pool.Exec(ctx, `
		UPDATE outbox
		SET attempts = attempts + 1,
		    next_attempt_at = now() + ($3 * INTERVAL '1 second'),
		    last_error = $2,
		    status = $4
		WHERE id = $1
	`, id, errMsg, backoff.Seconds(), status)
	if err != nil {
		return fmt.Errorf("mark failed: %w", err)
	}
	return nil
}

// ----- helpers -----

func ipText(ip *net.IP) any {
	if ip == nil {
		return nil
	}
	return ip.String()
}

// ----- studio sheets settings -----

func (r *Repo) GetSheetsSettings(ctx context.Context, studioID uuid.UUID) (*StudioSheetsSettings, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, spreadsheet_id, tab_name, active, created_at, updated_at
		FROM studio_sheets_settings
		WHERE studio_id = $1
	`, studioID)
	var s StudioSheetsSettings
	if err := row.Scan(&s.ID, &s.StudioID, &s.SpreadsheetID, &s.TabName, &s.Active, &s.CreatedAt, &s.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil // Return nil, nil if no settings exist yet
		}
		return nil, fmt.Errorf("get sheets settings: %w", err)
	}
	return &s, nil
}

// GetOldestActiveCampaign resolves the "default" campaign for a studio when
// importing leads from a source (like a Google Sheet) that doesn't specify one.
func (r *Repo) GetOldestActiveCampaign(ctx context.Context, studioID uuid.UUID) (*Campaign, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, slug, name, description, fitness_plans, active, created_by, created_at, updated_at
		FROM campaigns
		WHERE studio_id = $1 AND active = true
		ORDER BY created_at ASC
		LIMIT 1
	`, studioID)
	var c Campaign
	if err := row.Scan(&c.ID, &c.StudioID, &c.Slug, &c.Name, &c.Description, &c.FitnessPlans,
		&c.Active, &c.CreatedBy, &c.CreatedAt, &c.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrCampaignNotFound
		}
		return nil, fmt.Errorf("get oldest active campaign: %w", err)
	}
	return &c, nil
}

// GetOldestActiveCampaignByStudioSlug is the same "default campaign" lookup
// as GetOldestActiveCampaign, but resolved directly from a public studio
// slug — used by the studio-wide (no-lead-attached) trial signup link.
func (r *Repo) GetOldestActiveCampaignByStudioSlug(ctx context.Context, studioSlug string) (*Campaign, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT c.id, c.studio_id, s.slug, s.name, c.slug, c.name, c.description, c.fitness_plans,
		       c.active, c.created_by, c.created_at, c.updated_at
		FROM campaigns c
		JOIN studios s ON s.id = c.studio_id
		WHERE s.slug = $1 AND c.active = true AND s.active = true
		ORDER BY c.created_at ASC
		LIMIT 1
	`, studioSlug)
	var c Campaign
	if err := row.Scan(&c.ID, &c.StudioID, &c.StudioSlug, &c.StudioName, &c.Slug, &c.Name, &c.Description,
		&c.FitnessPlans, &c.Active, &c.CreatedBy, &c.CreatedAt, &c.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrCampaignNotFound
		}
		return nil, fmt.Errorf("get oldest active campaign by studio slug: %w", err)
	}
	return &c, nil
}

func (r *Repo) SaveSheetsSettings(ctx context.Context, s *StudioSheetsSettings) error {
	row := r.pool.QueryRow(ctx, `
		INSERT INTO studio_sheets_settings (studio_id, spreadsheet_id, tab_name, active)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (studio_id) DO UPDATE
		SET spreadsheet_id = EXCLUDED.spreadsheet_id,
		    tab_name = EXCLUDED.tab_name,
		    active = EXCLUDED.active,
		    updated_at = now()
		RETURNING id, created_at, updated_at
	`, s.StudioID, s.SpreadsheetID, s.TabName, s.Active)
	if err := row.Scan(&s.ID, &s.CreatedAt, &s.UpdatedAt); err != nil {
		return fmt.Errorf("save sheets settings: %w", err)
	}
	return nil
}

// ----- external leads sheet settings (read-only, third-party sheets) -----
// A studio can have several (one per spreadsheet + tab), each polled independently.

const externalSheetColumns = `id, studio_id, spreadsheet_id, tab_name, name_column, first_name_column, last_name_column,
		       email_column, phone_column, source_column, notes_column, date_column, hot_lead_column,
		       trial_purchased_column, continue_ai_after_greeting, auto_contact_enabled, landing_page_url,
		       landing_page_name, active, created_at, updated_at`

func scanExternalSheet(row pgx.Row) (*ExternalLeadsSheetSettings, error) {
	var s ExternalLeadsSheetSettings
	if err := row.Scan(&s.ID, &s.StudioID, &s.SpreadsheetID, &s.TabName, &s.NameColumn, &s.FirstNameColumn,
		&s.LastNameColumn, &s.EmailColumn, &s.PhoneColumn, &s.SourceColumn, &s.NotesColumn, &s.DateColumn,
		&s.HotLeadColumn, &s.TrialPurchasedColumn, &s.ContinueAIAfterGreeting, &s.AutoContactEnabled,
		&s.LandingPageURL, &s.LandingPageName, &s.Active,
		&s.CreatedAt, &s.UpdatedAt); err != nil {
		return nil, err
	}
	return &s, nil
}

// ListExternalLeadsSheets returns every external sheet the studio imports from, oldest first.
func (r *Repo) ListExternalLeadsSheets(ctx context.Context, studioID uuid.UUID) ([]ExternalLeadsSheetSettings, error) {
	rows, err := r.pool.Query(ctx, `SELECT `+externalSheetColumns+`
		FROM studio_external_leads_sheet_settings
		WHERE studio_id = $1
		ORDER BY created_at ASC, id ASC
	`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list external leads sheets: %w", err)
	}
	defer rows.Close()
	out := make([]ExternalLeadsSheetSettings, 0)
	for rows.Next() {
		s, err := scanExternalSheet(rows)
		if err != nil {
			return nil, fmt.Errorf("scan external leads sheet: %w", err)
		}
		out = append(out, *s)
	}
	return out, rows.Err()
}

// CreateExternalLeadsSheet adds a sheet. ErrExternalSheetExists if this studio already
// imports from that spreadsheet + tab.
func (r *Repo) CreateExternalLeadsSheet(ctx context.Context, s *ExternalLeadsSheetSettings) error {
	row := r.pool.QueryRow(ctx, `
		INSERT INTO studio_external_leads_sheet_settings
			(studio_id, spreadsheet_id, tab_name, name_column, first_name_column, last_name_column,
			 email_column, phone_column, source_column, notes_column, date_column, hot_lead_column,
			 trial_purchased_column, continue_ai_after_greeting, auto_contact_enabled, landing_page_url,
			 landing_page_name, active)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
		RETURNING id, created_at, updated_at
	`, s.StudioID, s.SpreadsheetID, s.TabName, s.NameColumn, s.FirstNameColumn, s.LastNameColumn,
		s.EmailColumn, s.PhoneColumn, s.SourceColumn, s.NotesColumn, s.DateColumn,
		s.HotLeadColumn, s.TrialPurchasedColumn, s.ContinueAIAfterGreeting, s.AutoContactEnabled,
		s.LandingPageURL, s.LandingPageName, s.Active)
	if err := row.Scan(&s.ID, &s.CreatedAt, &s.UpdatedAt); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ErrExternalSheetExists
		}
		return fmt.Errorf("create external leads sheet: %w", err)
	}
	return nil
}

// UpdateExternalLeadsSheet replaces one sheet's settings (scoped to the studio).
// ErrExternalSheetNotFound if it isn't this studio's; ErrExternalSheetExists if the new
// spreadsheet + tab duplicates another of the studio's sheets.
func (r *Repo) UpdateExternalLeadsSheet(ctx context.Context, s *ExternalLeadsSheetSettings) error {
	row := r.pool.QueryRow(ctx, `
		UPDATE studio_external_leads_sheet_settings
		SET spreadsheet_id = $3, tab_name = $4, name_column = $5, first_name_column = $6,
		    last_name_column = $7, email_column = $8, phone_column = $9, source_column = $10,
		    notes_column = $11, date_column = $12, hot_lead_column = $13, trial_purchased_column = $14,
		    continue_ai_after_greeting = $15, auto_contact_enabled = $16, landing_page_url = $17,
		    landing_page_name = $18, active = $19, updated_at = now()
		WHERE id = $1 AND studio_id = $2
		RETURNING created_at, updated_at
	`, s.ID, s.StudioID, s.SpreadsheetID, s.TabName, s.NameColumn, s.FirstNameColumn, s.LastNameColumn,
		s.EmailColumn, s.PhoneColumn, s.SourceColumn, s.NotesColumn, s.DateColumn,
		s.HotLeadColumn, s.TrialPurchasedColumn, s.ContinueAIAfterGreeting, s.AutoContactEnabled,
		s.LandingPageURL, s.LandingPageName, s.Active)
	if err := row.Scan(&s.CreatedAt, &s.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrExternalSheetNotFound
		}
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ErrExternalSheetExists
		}
		return fmt.Errorf("update external leads sheet: %w", err)
	}
	return nil
}

// DeleteExternalLeadsSheet removes a sheet (scoped to the studio). Leads already imported
// from it are kept; only the polling configuration is removed.
func (r *Repo) DeleteExternalLeadsSheet(ctx context.Context, studioID, id uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `DELETE FROM studio_external_leads_sheet_settings WHERE id = $1 AND studio_id = $2`, id, studioID)
	if err != nil {
		return fmt.Errorf("delete external leads sheet: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrExternalSheetNotFound
	}
	return nil
}

// GetExternalLeadsSheetSettings returns the studio's oldest external sheet, or nil if it has
// none. Kept for the original single-sheet endpoints; new code uses ListExternalLeadsSheets.
func (r *Repo) GetExternalLeadsSheetSettings(ctx context.Context, studioID uuid.UUID) (*ExternalLeadsSheetSettings, error) {
	s, err := scanExternalSheet(r.pool.QueryRow(ctx, `SELECT `+externalSheetColumns+`
		FROM studio_external_leads_sheet_settings
		WHERE studio_id = $1
		ORDER BY created_at ASC, id ASC
		LIMIT 1
	`, studioID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("get external leads sheet settings: %w", err)
	}
	return s, nil
}

// SaveExternalLeadsSheetSettings is the original single-sheet save: it updates the studio's
// oldest external sheet, or creates the first one. Kept so older clients keep working.
func (r *Repo) SaveExternalLeadsSheetSettings(ctx context.Context, s *ExternalLeadsSheetSettings) error {
	existing, err := r.GetExternalLeadsSheetSettings(ctx, s.StudioID)
	if err != nil {
		return err
	}
	if existing == nil {
		return r.CreateExternalLeadsSheet(ctx, s)
	}
	s.ID = existing.ID
	return r.UpdateExternalLeadsSheet(ctx, s)
}

// ListActiveExternalLeadsSheetSettings returns every studio's external-sheet
// config where polling is enabled. Used by the inbound import worker to know
// which spreadsheets to poll.
func (r *Repo) ListActiveExternalLeadsSheetSettings(ctx context.Context) ([]ExternalLeadsSheetSettings, error) {
	rows, err := r.pool.Query(ctx, `SELECT `+externalSheetColumns+`
		FROM studio_external_leads_sheet_settings
		WHERE active = true AND spreadsheet_id != ''
	`)
	if err != nil {
		return nil, fmt.Errorf("list active external leads sheet settings: %w", err)
	}
	defer rows.Close()

	var out []ExternalLeadsSheetSettings
	for rows.Next() {
		s, err := scanExternalSheet(rows)
		if err != nil {
			return nil, fmt.Errorf("scan external leads sheet settings: %w", err)
		}
		out = append(out, *s)
	}
	return out, rows.Err()
}

// GetExternalSheetImportWatermark returns the last row number already
// imported for a given spreadsheet+tab (1 if never polled before, i.e. start
// at the first data row).
func (r *Repo) GetExternalSheetImportWatermark(ctx context.Context, studioID uuid.UUID, spreadsheetID, tabName string) (int, error) {
	var lastRow int
	err := r.pool.QueryRow(ctx, `
		SELECT last_row_imported FROM external_sheet_import_log
		WHERE studio_id = $1 AND spreadsheet_id = $2 AND tab_name = $3
	`, studioID, spreadsheetID, tabName).Scan(&lastRow)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 1, nil
		}
		return 0, fmt.Errorf("get external sheet import watermark: %w", err)
	}
	return lastRow, nil
}

func (r *Repo) SetExternalSheetImportWatermark(ctx context.Context, spreadsheetID, tabName string, studioID uuid.UUID, rowNum int) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO external_sheet_import_log (spreadsheet_id, tab_name, last_row_imported, studio_id)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (studio_id, spreadsheet_id, tab_name) DO UPDATE
		SET last_row_imported = EXCLUDED.last_row_imported, updated_at = now()
	`, spreadsheetID, tabName, rowNum, studioID)
	if err != nil {
		return fmt.Errorf("set external sheet import watermark: %w", err)
	}
	return nil
}

func (r *Repo) UpdateAutoContactStage(ctx context.Context, studioID, id uuid.UUID, stage string) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE leads SET auto_contact_stage = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, stage)
	if err != nil {
		return fmt.Errorf("update auto_contact_stage: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return nil
}

func (r *Repo) UpdateAutoContactStageTx(ctx context.Context, tx pgx.Tx, studioID, id uuid.UUID, stage string) error {
	tag, err := tx.Exec(ctx, `
		UPDATE leads SET auto_contact_stage = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, id, stage)
	if err != nil {
		return fmt.Errorf("update auto_contact_stage tx: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return nil
}

func sanitizeDate(d string) string {
	matched, _ := regexp.MatchString(`^\d{4}-\d{2}-\d{2}$`, d)
	if !matched {
		return "1970-01-01"
	}
	return d
}

func (r *Repo) GetAnalytics(ctx context.Context, studioID uuid.UUID, durationDays int, startDate, endDate string) (*AnalyticsSummary, error) {
	// Parse duration interval
	var dateFilter string
	if startDate != "" && endDate != "" {
		dateFilter = fmt.Sprintf("AND created_at >= '%s'::timestamp AND created_at <= '%s 23:59:59'::timestamp", sanitizeDate(startDate), sanitizeDate(endDate))
	} else if durationDays > 0 {
		if durationDays == 1 {
			dateFilter = "AND created_at >= CURRENT_DATE - INTERVAL '1 day'"
		} else {
			dateFilter = fmt.Sprintf("AND created_at >= CURRENT_DATE - INTERVAL '%d days'", durationDays)
		}
	}

	var args []any
	var cond string
	if studioID != uuid.Nil {
		cond = "WHERE studio_id = $1"
		args = append(args, studioID)
	} else {
		cond = "WHERE 1=1"
	}

	// 1. Lead counts by status
	qStatus := fmt.Sprintf(`
		SELECT status, COUNT(*) 
		FROM leads 
		%s %s 
		GROUP BY status`, cond, dateFilter)
	rows, err := r.pool.Query(ctx, qStatus, args...)
	if err != nil {
		return nil, fmt.Errorf("analytics status counts: %w", err)
	}
	defer rows.Close()

	var totalLeads, newLeads, trialLeads, memberLeads, droppedLeads, pausedLeads int
	for rows.Next() {
		var status string
		var count int
		if err := rows.Scan(&status, &count); err != nil {
			return nil, err
		}
		totalLeads += count
		switch status {
		case "new":
			newLeads = count
		case "trial_booked":
			trialLeads = count
		case "member":
			memberLeads = count
		case "dropped":
			droppedLeads = count
		case "paused":
			pausedLeads = count
		}
	}

	// 2. Unresponded messages
	var unresponded int
	var qUnresponded string
	if studioID != uuid.Nil {
		qUnresponded = "SELECT COUNT(*) FROM conversations WHERE studio_id = $1 AND status = 'open' AND last_message_direction = 'inbound'"
	} else {
		qUnresponded = "SELECT COUNT(*) FROM conversations WHERE status = 'open' AND last_message_direction = 'inbound'"
	}
	err = r.pool.QueryRow(ctx, qUnresponded, args...).Scan(&unresponded)
	if err != nil {
		return nil, fmt.Errorf("analytics unresponded: %w", err)
	}

	// 3. Followups required
	var qFollowups string
	if studioID != uuid.Nil {
		qFollowups = fmt.Sprintf("SELECT COUNT(*) FROM leads WHERE studio_id = $1 AND status IN ('new', 'contacted') AND contact_attempts < 3 %s", dateFilter)
	} else {
		qFollowups = fmt.Sprintf("SELECT COUNT(*) FROM leads WHERE status IN ('new', 'contacted') AND contact_attempts < 3 %s", dateFilter)
	}
	var followups int
	err = r.pool.QueryRow(ctx, qFollowups, args...).Scan(&followups)
	if err != nil {
		return nil, fmt.Errorf("analytics followups: %w", err)
	}

	// 4. Avg response time lapse
	var avgResponseTime float64
	var studioMsgCond string
	if studioID != uuid.Nil {
		studioMsgCond = "AND m1.studio_id = $1"
	} else {
		studioMsgCond = ""
	}
	qResponseTime := fmt.Sprintf(`
		WITH msg_pairs AS (
			SELECT 
				m1.created_at as inbound_time,
				MIN(m2.created_at) as outbound_time
			FROM messages m1
			JOIN messages m2 ON m1.conversation_id = m2.conversation_id 
				AND m2.direction = 'outbound' 
				AND m2.created_at > m1.created_at
			WHERE m1.direction = 'inbound'
			  %s
			  %s
			GROUP BY m1.id, m1.created_at
		)
		SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (outbound_time - inbound_time))), 0) FROM msg_pairs`,
		studioMsgCond,
		strings.ReplaceAll(dateFilter, "created_at", "m1.created_at"))
	err = r.pool.QueryRow(ctx, qResponseTime, args...).Scan(&avgResponseTime)
	if err != nil {
		return nil, fmt.Errorf("analytics response time: %w", err)
	}

	// 5. Lead to trial time lapse
	var leadToTrialTime float64
	var qLeadToTrial string
	if studioID != uuid.Nil {
		qLeadToTrial = fmt.Sprintf("SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (updated_at - created_at))), 0) FROM leads WHERE studio_id = $1 AND status IN ('trial_booked', 'member') %s", dateFilter)
	} else {
		qLeadToTrial = fmt.Sprintf("SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (updated_at - created_at))), 0) FROM leads WHERE status IN ('trial_booked', 'member') %s", dateFilter)
	}
	err = r.pool.QueryRow(ctx, qLeadToTrial, args...).Scan(&leadToTrialTime)
	if err != nil {
		return nil, fmt.Errorf("analytics lead to trial: %w", err)
	}

	// 6. Trial to member time lapse
	var trialToMemberTime float64
	var qTrialToMember string
	if studioID != uuid.Nil {
		qTrialToMember = fmt.Sprintf("SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (updated_at - COALESCE(last_contacted_at, created_at)))), 0) FROM leads WHERE studio_id = $1 AND status = 'member' %s", dateFilter)
	} else {
		qTrialToMember = fmt.Sprintf("SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (updated_at - COALESCE(last_contacted_at, created_at)))), 0) FROM leads WHERE status = 'member' %s", dateFilter)
	}
	err = r.pool.QueryRow(ctx, qTrialToMember, args...).Scan(&trialToMemberTime)
	if err != nil {
		return nil, fmt.Errorf("analytics trial to member: %w", err)
	}

	// 7. Campaign metrics
	var campaignCond string
	if studioID != uuid.Nil {
		campaignCond = "WHERE c.studio_id = $1"
	} else {
		campaignCond = ""
	}
	qCampaigns := fmt.Sprintf(`
		SELECT 
			c.id, c.name, c.slug,
			COUNT(l.id) as total_leads,
			COUNT(CASE WHEN l.status IN ('trial_booked', 'member') THEN 1 END) as converted_leads
		FROM campaigns c
		LEFT JOIN leads l ON l.campaign_id = c.id %s
		%s
		GROUP BY c.id, c.name, c.slug
		ORDER BY total_leads DESC`, strings.ReplaceAll(dateFilter, "created_at", "l.created_at"), campaignCond)
	rowsC, err := r.pool.Query(ctx, qCampaigns, args...)
	if err != nil {
		return nil, fmt.Errorf("analytics campaigns: %w", err)
	}
	defer rowsC.Close()

	byCampaign := []CampaignAnalytics{}
	for rowsC.Next() {
		var ca CampaignAnalytics
		var total, converted int
		if err := rowsC.Scan(&ca.ID, &ca.Name, &ca.Slug, &total, &converted); err != nil {
			return nil, err
		}
		ca.TotalLeads = total
		ca.ConvertedLeads = converted
		if total > 0 {
			ca.ConversionRate = float64(converted) / float64(total) * 100
		}
		byCampaign = append(byCampaign, ca)
	}

	// 8. Platform metrics
	var platformCond string
	if studioID != uuid.Nil {
		platformCond = "WHERE l.studio_id = $1"
	} else {
		platformCond = "WHERE 1=1"
	}
	qPlatforms := fmt.Sprintf(`
		SELECT 
			CASE 
				WHEN lower(l.source) LIKE '%%instagram%%' OR lower(l.referrer) LIKE '%%instagram.com%%' OR lower(l.referrer) LIKE '%%ig.me%%' THEN 'Instagram'
				WHEN lower(l.source) LIKE '%%tiktok%%' OR lower(l.referrer) LIKE '%%tiktok.com%%' THEN 'TikTok'
				WHEN lower(l.source) LIKE '%%youtube%%' OR lower(l.referrer) LIKE '%%youtube.com%%' OR lower(l.referrer) LIKE '%%youtu.be%%' THEN 'YouTube'
				WHEN lower(l.source) LIKE '%%facebook%%' OR lower(l.referrer) LIKE '%%facebook.com%%' OR lower(l.source) LIKE '%%messenger%%' OR lower(l.referrer) LIKE '%%m.me%%' THEN 'Facebook'
				WHEN lower(l.source) LIKE '%%google%%' OR lower(l.referrer) LIKE '%%google.com%%' OR lower(l.source) LIKE '%%seo%%' THEN 'Google / SEO'
				WHEN lower(l.source) LIKE '%%ad%%' OR lower(l.referrer) LIKE '%%ad%%' OR lower(l.referrer) LIKE '%%gclid%%' OR l.source = 'public_form' THEN 'Paid Ads'
				ELSE 'Direct / Organic'
			END as platform,
			COUNT(l.id) as total_leads,
			COUNT(CASE WHEN l.status IN ('trial_booked', 'member') THEN 1 END) as converted_leads
		FROM leads l
		%s %s
		GROUP BY platform
		ORDER BY total_leads DESC`, platformCond, dateFilter)
	rowsP, err := r.pool.Query(ctx, qPlatforms, args...)
	if err != nil {
		return nil, fmt.Errorf("analytics platforms: %w", err)
	}
	defer rowsP.Close()

	byPlatform := []PlatformAnalytics{}
	for rowsP.Next() {
		var pa PlatformAnalytics
		var total, converted int
		if err := rowsP.Scan(&pa.Platform, &total, &converted); err != nil {
			return nil, err
		}
		pa.TotalLeads = total
		pa.ConvertedLeads = converted
		if total > 0 {
			pa.ConversionRate = float64(converted) / float64(total) * 100
		}
		byPlatform = append(byPlatform, pa)
	}

	// 9. Outbound messages sent (messages carries its own studio_id, like the
	// response-time query above, so no join needed).
	var outboundCond string
	if studioID != uuid.Nil {
		outboundCond = "AND m.studio_id = $1"
	}
	qOutbound := fmt.Sprintf(`SELECT COUNT(*) FROM messages m WHERE m.direction = 'outbound' %s %s`,
		outboundCond, strings.ReplaceAll(dateFilter, "created_at", "m.created_at"))
	var outboundMessagesSent int
	if err := r.pool.QueryRow(ctx, qOutbound, args...).Scan(&outboundMessagesSent); err != nil {
		return nil, fmt.Errorf("analytics outbound messages: %w", err)
	}

	// 10. Connection rate: of leads actually contacted (contact_attempts > 0),
	// what fraction ever sent a single inbound reply.
	qConnection := fmt.Sprintf(`
		SELECT
			COUNT(*) FILTER (WHERE l.contact_attempts > 0) AS contacted,
			COUNT(*) FILTER (WHERE l.contact_attempts > 0 AND EXISTS (
				SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
				WHERE c.lead_id = l.id AND m.direction = 'inbound'
			)) AS connected
		FROM leads l
		%s %s`, cond, dateFilter)
	var contactedLeads, connectedLeads int
	if err := r.pool.QueryRow(ctx, qConnection, args...).Scan(&contactedLeads, &connectedLeads); err != nil {
		return nil, fmt.Errorf("analytics connection rate: %w", err)
	}
	connectionRate := 0.0
	if contactedLeads > 0 {
		connectionRate = float64(connectedLeads) / float64(contactedLeads) * 100
	}

	purchasedLeads := trialLeads + memberLeads
	conversionRate := 0.0
	if totalLeads > 0 {
		conversionRate = float64(purchasedLeads) / float64(totalLeads) * 100
	}

	trialToMemberRate := 0.0
	if (trialLeads + memberLeads) > 0 {
		trialToMemberRate = float64(memberLeads) / float64(trialLeads+memberLeads) * 100
	}

	droppedRate := 0.0
	if totalLeads > 0 {
		droppedRate = float64(droppedLeads) / float64(totalLeads) * 100
	}

	pausedRate := 0.0
	if totalLeads > 0 {
		pausedRate = float64(pausedLeads) / float64(totalLeads) * 100
	}

	return &AnalyticsSummary{
		TotalLeads: totalLeads,
		NewLeads:   newLeads,
		// TrialBookedLeads is the funnel-stage count: everyone who ever reached
		// (or passed) trial_booked, not just leads whose CURRENT status is
		// trial_booked. A lead that booked a trial and later became a member
		// now has status='member', so the raw snapshot trialLeads undercounts
		// this stage — it must include memberLeads too, consistent with
		// trialToMemberRate's denominator (trialLeads+memberLeads) below.
		TrialBookedLeads:           trialLeads + memberLeads,
		MemberLeads:                memberLeads,
		DroppedLeads:               droppedLeads,
		PausedLeads:                pausedLeads,
		TrialToMemberRate:          trialToMemberRate,
		DroppedRate:                droppedRate,
		PausedRate:                 pausedRate,
		FollowupsRequired:          followups,
		UnrespondedMessages:        unresponded,
		AvgResponseTimeLapseSecs:   avgResponseTime,
		LeadToTrialTimeLapseSecs:   leadToTrialTime,
		TrialToMemberTimeLapseSecs: trialToMemberTime,
		OutboundMessagesSent:       outboundMessagesSent,
		PurchasedLeads:             purchasedLeads,
		ConnectionRate:             connectionRate,
		ConversionRate:             conversionRate,
		ByCampaign:                 byCampaign,
		ByPlatform:                 byPlatform,
	}, nil
}

// GetConvertedLeads returns the row-level list behind GetAnalytics'
// ConversionRate figure — every lead created in the same duration/startDate/
// endDate window (same date-filter semantics as GetAnalytics' own queries,
// filtered on created_at) that reached trial_booked or member — for the
// dashboard's "Download Report" CSV export.
func (r *Repo) GetConvertedLeads(ctx context.Context, studioID uuid.UUID, durationDays int, startDate, endDate string) ([]ConvertedLead, error) {
	var dateFilter string
	if startDate != "" && endDate != "" {
		dateFilter = fmt.Sprintf("AND created_at >= '%s'::timestamp AND created_at <= '%s 23:59:59'::timestamp", sanitizeDate(startDate), sanitizeDate(endDate))
	} else if durationDays > 0 {
		if durationDays == 1 {
			dateFilter = "AND created_at >= CURRENT_DATE - INTERVAL '1 day'"
		} else {
			dateFilter = fmt.Sprintf("AND created_at >= CURRENT_DATE - INTERVAL '%d days'", durationDays)
		}
	}

	var args []any
	var cond string
	if studioID != uuid.Nil {
		cond = "WHERE studio_id = $1"
		args = append(args, studioID)
	} else {
		cond = "WHERE 1=1"
	}

	q := fmt.Sprintf(`
		SELECT name, email, phone, status, updated_at
		FROM leads
		%s AND status IN ('trial_booked', 'member') %s
		ORDER BY updated_at DESC`, cond, dateFilter)
	rows, err := r.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, fmt.Errorf("converted leads: %w", err)
	}
	defer rows.Close()

	out := []ConvertedLead{}
	for rows.Next() {
		var cl ConvertedLead
		if err := rows.Scan(&cl.Name, &cl.Email, &cl.Phone, &cl.Status, &cl.ConvertedAt); err != nil {
			return nil, err
		}
		out = append(out, cl)
	}
	return out, rows.Err()
}

// StudioHeader is the minimal studio identity the converted-leads PDF report
// needs for its header — a lean direct-SQL read rather than pulling in the
// whole studios package as a dependency of this one, same pattern as this
// repo's other narrow cross-concern reads.
type StudioHeader struct {
	Name         string
	ContactEmail string
}

// GetStudioHeader fetches the studio's name/contact email for the
// converted-leads PDF report's header.
func (r *Repo) GetStudioHeader(ctx context.Context, studioID uuid.UUID) (StudioHeader, error) {
	var h StudioHeader
	err := r.pool.QueryRow(ctx, `SELECT name, contact_email FROM studios WHERE id = $1`, studioID).Scan(&h.Name, &h.ContactEmail)
	if err != nil {
		return StudioHeader{}, fmt.Errorf("get studio header: %w", err)
	}
	return h, nil
}

// GetDailyAnalytics buckets outbound messages / new connections / conversions
// by day for the Detailed Analytics trend chart, using the same duration/
// startDate/endDate window as GetAnalytics. An unbounded "all-time" request
// (durationDays == 0, no explicit range) is capped at the last 90 days —
// a multi-year daily chart isn't legible anyway, and the period selector
// already covers 1 year for the summary cards.
func (r *Repo) GetDailyAnalytics(ctx context.Context, studioID uuid.UUID, durationDays int, startDate, endDate string) ([]DailyAnalyticsPoint, error) {
	var sinceExpr, untilExpr string
	if startDate != "" && endDate != "" {
		sinceExpr = fmt.Sprintf("'%s'::date", sanitizeDate(startDate))
		untilExpr = fmt.Sprintf("'%s'::date", sanitizeDate(endDate))
	} else if durationDays > 0 {
		sinceExpr = fmt.Sprintf("CURRENT_DATE - INTERVAL '%d days'", durationDays)
		untilExpr = "CURRENT_DATE"
	} else {
		sinceExpr = "CURRENT_DATE - INTERVAL '90 days'"
		untilExpr = "CURRENT_DATE"
	}

	var args []any
	var leadsCond, msgCond string
	if studioID != uuid.Nil {
		args = append(args, studioID)
		leadsCond = "AND l.studio_id = $1"
		msgCond = "AND m.studio_id = $1"
	}

	q := fmt.Sprintf(`
		WITH days AS (
			SELECT generate_series(%s, %s, interval '1 day')::date AS day
		),
		outbound AS (
			SELECT m.created_at::date AS day, COUNT(*) AS cnt
			FROM messages m
			WHERE m.direction = 'outbound' %s AND m.created_at::date BETWEEN %s AND %s
			GROUP BY m.created_at::date
		),
		first_inbound AS (
			SELECT c.lead_id, MIN(m.created_at) AS first_reply_at
			FROM messages m
			JOIN conversations c ON c.id = m.conversation_id
			WHERE m.direction = 'inbound' AND c.lead_id IS NOT NULL %s
			GROUP BY c.lead_id
		),
		connected AS (
			SELECT first_reply_at::date AS day, COUNT(*) AS cnt
			FROM first_inbound
			WHERE first_reply_at::date BETWEEN %s AND %s
			GROUP BY first_reply_at::date
		),
		converted AS (
			SELECT l.updated_at::date AS day, COUNT(*) AS cnt
			FROM leads l
			WHERE l.status IN ('trial_booked', 'member') %s AND l.updated_at::date BETWEEN %s AND %s
			GROUP BY l.updated_at::date
		)
		SELECT days.day, COALESCE(outbound.cnt, 0), COALESCE(connected.cnt, 0), COALESCE(converted.cnt, 0)
		FROM days
		LEFT JOIN outbound ON outbound.day = days.day
		LEFT JOIN connected ON connected.day = days.day
		LEFT JOIN converted ON converted.day = days.day
		ORDER BY days.day ASC
	`, sinceExpr, untilExpr,
		msgCond, sinceExpr, untilExpr,
		// messages carries its own studio_id (see GetAnalytics' response-time
		// query), so the same m.studio_id condition applies here too even
		// though this CTE also joins conversations.
		msgCond,
		sinceExpr, untilExpr,
		leadsCond, sinceExpr, untilExpr)

	rows, err := r.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, fmt.Errorf("daily analytics: %w", err)
	}
	defer rows.Close()

	out := make([]DailyAnalyticsPoint, 0)
	for rows.Next() {
		var day time.Time
		var p DailyAnalyticsPoint
		if err := rows.Scan(&day, &p.OutboundMessagesSent, &p.ConnectedLeads, &p.ConvertedLeads); err != nil {
			return nil, fmt.Errorf("scan daily analytics: %w", err)
		}
		p.Date = day.Format("2006-01-02")
		out = append(out, p)
	}
	return out, rows.Err()
}

// FindLeadByEmail looks up the most-recent lead for a given email within a studio.
// Returns ErrLeadNotFound when no match exists.
func (r *Repo) FindLeadByEmail(ctx context.Context, studioID uuid.UUID, email string) (*Lead, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT l.id, l.studio_id, s.name, s.slug, l.campaign_id, c.name, c.slug,
		       l.name, COALESCE(l.first_name, ''), COALESCE(l.last_name, ''), l.email, l.phone, l.fitness_plan, l.goals,
		       l.source, l.status, l.currency, l.notes, l.contact_attempts, l.last_contacted_at, l.contact_made, l.hot_lead, l.trial_purchased, l.auto_contact_stage,
		       COALESCE(l.assigned_to, ''), l.trial_attended, l.member_sold, l.monthly_fee, COALESCE(l.offer, ''), COALESCE(l.further_notes, ''),
		       l.dnd_enabled, l.needs_manual_followup, l.created_at, l.updated_at
		FROM leads l
		JOIN campaigns c ON c.id = l.campaign_id
		JOIN studios s ON s.id = l.studio_id
		WHERE l.studio_id = $1 AND LOWER(l.email) = LOWER($2)
		ORDER BY l.created_at DESC
		LIMIT 1
	`, studioID, email)
	var l Lead
	if err := row.Scan(&l.ID, &l.StudioID, &l.StudioName, &l.StudioSlug, &l.CampaignID, &l.CampaignName, &l.CampaignSlug,
		&l.Name, &l.FirstName, &l.LastName, &l.Email, &l.Phone, &l.FitnessPlan, &l.Goals,
		&l.Source, &l.Status, &l.Currency, &l.Notes, &l.ContactAttempts, &l.LastContactedAt, &l.ContactMade, &l.HotLead, &l.TrialPurchased, &l.AutoContactStage,
		&l.AssignedTo, &l.TrialAttended, &l.MemberSold, &l.MonthlyFee, &l.Offer, &l.FurtherNotes, &l.DNDEnabled, &l.NeedsManualFollowup, &l.CreatedAt, &l.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrLeadNotFound
		}
		return nil, fmt.Errorf("find lead by email: %w", err)
	}
	return &l, nil
}

// MarkGlofoxFirstSessionNotified atomically sets glofox_first_session_notified_at on a lead
// only if it has not already been set. Returns true if this was the first time (i.e., the
// row was actually updated), false if already marked (duplicate guard).
func (r *Repo) MarkGlofoxFirstSessionNotified(ctx context.Context, leadID uuid.UUID) (bool, error) {
	tag, err := r.pool.Exec(ctx, `
		UPDATE leads
		SET glofox_first_session_notified_at = now(), updated_at = now()
		WHERE id = $1 AND glofox_first_session_notified_at IS NULL
	`, leadID)
	if err != nil {
		return false, fmt.Errorf("mark glofox first session notified: %w", err)
	}
	return tag.RowsAffected() > 0, nil
}

func (r *Repo) GetUniqueSources(ctx context.Context, studioID uuid.UUID) ([]string, error) {
	var rows pgx.Rows
	var err error
	if studioID == uuid.Nil {
		rows, err = r.pool.Query(ctx, `
			SELECT DISTINCT COALESCE(source, '') 
			FROM leads 
			WHERE source IS NOT NULL AND source <> ''
			ORDER BY 1
		`)
	} else {
		rows, err = r.pool.Query(ctx, `
			SELECT DISTINCT COALESCE(source, '') 
			FROM leads 
			WHERE studio_id = $1 AND source IS NOT NULL AND source <> ''
			ORDER BY 1
		`, studioID)
	}
	if err != nil {
		return nil, fmt.Errorf("unique sources query: %w", err)
	}
	defer rows.Close()

	var sources []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		sources = append(sources, s)
	}
	return sources, rows.Err()
}

// GetUniqueTags returns every distinct tag in use across a studio's leads
// (or platform-wide when studioID is uuid.Nil), for the Leads tab's tag
// filter dropdown — same shape as GetUniqueSources above, just unnest()ing
// the array column instead of reading a scalar one.
func (r *Repo) GetUniqueTags(ctx context.Context, studioID uuid.UUID) ([]string, error) {
	var rows pgx.Rows
	var err error
	if studioID == uuid.Nil {
		rows, err = r.pool.Query(ctx, `
			SELECT DISTINCT tag
			FROM leads, unnest(tags) AS tag
			ORDER BY 1
		`)
	} else {
		rows, err = r.pool.Query(ctx, `
			SELECT DISTINCT tag
			FROM leads, unnest(tags) AS tag
			WHERE studio_id = $1
			ORDER BY 1
		`, studioID)
	}
	if err != nil {
		return nil, fmt.Errorf("unique tags query: %w", err)
	}
	defer rows.Close()

	var tags []string
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return nil, err
		}
		tags = append(tags, t)
	}
	return tags, rows.Err()
}
