package messaging

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/projectx/api/internal/platform/cache"
	"github.com/projectx/api/internal/platform/secrets"
)

type Repo struct {
	pool      *pgxpool.Pool
	cipher    *secrets.Cipher
	planCache *cache.MemoryCache
}

func NewRepo(pool *pgxpool.Pool, cipher *secrets.Cipher) *Repo {
	return &Repo{pool: pool, cipher: cipher, planCache: cache.New()}
}

func (r *Repo) Pool() *pgxpool.Pool { return r.pool }

// SemanticMatch wraps a Message with the cosine similarity score returned by
// SearchSemanticHistory.
type SemanticMatch struct {
	Message
	Score float32
}

// ============================================================
// channel_accounts
// ============================================================

type CreateChannelInput struct {
	StudioID       uuid.UUID
	Kind           ChannelKind
	BSP            string
	ExternalID     string
	ParentID       string
	DisplayHandle  string
	AccessToken    string // plaintext; encrypted before write
	TokenExpiresAt *time.Time
}

func (r *Repo) CreateChannel(ctx context.Context, in CreateChannelInput) (*ChannelAccount, error) {
	enc, err := r.cipher.Encrypt(in.AccessToken)
	if err != nil {
		return nil, fmt.Errorf("encrypt token: %w", err)
	}
	row := r.pool.QueryRow(ctx, `
		INSERT INTO channel_accounts
		  (studio_id, kind, bsp, external_id, parent_id, display_handle,
		   access_token_enc, token_expires_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
		RETURNING id, status, connected_at, created_at, updated_at
	`, in.StudioID, in.Kind, in.BSP, in.ExternalID, in.ParentID, in.DisplayHandle,
		enc, in.TokenExpiresAt)
	out := &ChannelAccount{
		StudioID:      in.StudioID,
		Kind:          in.Kind,
		BSP:           in.BSP,
		ExternalID:    in.ExternalID,
		ParentID:      in.ParentID,
		DisplayHandle: in.DisplayHandle,
	}
	if err := row.Scan(&out.ID, &out.Status, &out.ConnectedAt, &out.CreatedAt, &out.UpdatedAt); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, fmt.Errorf("this %s account is already connected to another studio", in.Kind)
		}
		return nil, fmt.Errorf("insert channel: %w", err)
	}
	return out, nil
}

func (r *Repo) ListChannels(ctx context.Context, studioID uuid.UUID) ([]ChannelAccount, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, kind, bsp, external_id, parent_id, display_handle,
		       status, last_error, connected_at, disconnected_at, created_at, updated_at
		FROM channel_accounts
		WHERE studio_id = $1 AND status != 'disconnected'
		ORDER BY created_at DESC
	`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list channels: %w", err)
	}
	defer rows.Close()
	out := make([]ChannelAccount, 0)
	for rows.Next() {
		c := ChannelAccount{StudioID: studioID}
		if err := rows.Scan(&c.ID, &c.Kind, &c.BSP, &c.ExternalID, &c.ParentID, &c.DisplayHandle,
			&c.Status, &c.LastError, &c.ConnectedAt, &c.DisconnectedAt, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan channel: %w", err)
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// GetChannelByID returns a channel WITH the decrypted access token. Use for
// outbound dispatching only.
// GetChannelKind returns just a channel's kind, without decrypting its
// access token — used where callers only need to branch on kind and
// shouldn't fail if the token happens to be undecryptable.
func (r *Repo) GetChannelKind(ctx context.Context, studioID, id uuid.UUID) (ChannelKind, error) {
	var kind ChannelKind
	err := r.pool.QueryRow(ctx, `
		SELECT kind FROM channel_accounts WHERE studio_id = $1 AND id = $2
	`, studioID, id).Scan(&kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return kind, err
}

func (r *Repo) GetChannelByID(ctx context.Context, studioID, id uuid.UUID) (*ChannelAccount, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, kind, bsp, external_id, parent_id, display_handle,
		       access_token_enc, status, last_error, connected_at, disconnected_at,
		       created_at, updated_at
		FROM channel_accounts
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	return r.scanChannelWithToken(row)
}

// GetChannelByExternalID is the inbound-webhook lookup. Returns the studio-scoped
// channel + decrypted token.
func (r *Repo) GetChannelByExternalID(ctx context.Context, kind ChannelKind, externalID string) (*ChannelAccount, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, kind, bsp, external_id, parent_id, display_handle,
		       access_token_enc, status, last_error, connected_at, disconnected_at,
		       created_at, updated_at
		FROM channel_accounts
		WHERE kind = $1 AND external_id = $2 AND status <> 'disconnected'
		ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, connected_at DESC
		LIMIT 1
	`, kind, externalID)
	return r.scanChannelWithToken(row)
}

// GetActiveChannelByStudio returns the most recently connected active channel
// for a studio. The inbox uses this to start a new conversation from the UI.
func (r *Repo) GetActiveChannelByStudio(ctx context.Context, studioID uuid.UUID) (*ChannelAccount, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, kind, bsp, external_id, parent_id, display_handle,
		       access_token_enc, status, last_error, connected_at, disconnected_at,
		       created_at, updated_at
		FROM channel_accounts
		WHERE studio_id = $1 AND status = 'active'
		ORDER BY connected_at DESC
		LIMIT 1
	`, studioID)
	return r.scanChannelWithToken(row)
}

// GetActiveChannelByKind returns the most recently connected active channel
// of a specific kind for a studio. Used by the outbound worker as a fallback.
func (r *Repo) GetActiveChannelByKind(ctx context.Context, studioID uuid.UUID, kind ChannelKind) (*ChannelAccount, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, kind, bsp, external_id, parent_id, display_handle,
		       access_token_enc, status, last_error, connected_at, disconnected_at,
		       created_at, updated_at
		FROM channel_accounts
		WHERE studio_id = $1 AND kind = $2 AND status = 'active'
		ORDER BY connected_at DESC
		LIMIT 1
	`, studioID, kind)
	return r.scanChannelWithToken(row)
}

// GetMostRecentChannelByKind returns the most recently connected channel of a
// specific kind for a studio, regardless of its current status. Used as a
// fallback when backfill history arrives during a brief status flicker (e.g.
// a reconnect mid-sync) that would make GetActiveChannelByKind miss a channel
// that is, for all practical purposes, the right one to attach history to.
func (r *Repo) GetMostRecentChannelByKind(ctx context.Context, studioID uuid.UUID, kind ChannelKind) (*ChannelAccount, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, kind, bsp, external_id, parent_id, display_handle,
		       access_token_enc, status, last_error, connected_at, disconnected_at,
		       created_at, updated_at
		FROM channel_accounts
		WHERE studio_id = $1 AND kind = $2
		ORDER BY connected_at DESC
		LIMIT 1
	`, studioID, kind)
	return r.scanChannelWithToken(row)
}

func (r *Repo) scanChannelWithToken(row pgx.Row) (*ChannelAccount, error) {
	var c ChannelAccount
	var encToken string
	if err := row.Scan(&c.ID, &c.StudioID, &c.Kind, &c.BSP, &c.ExternalID, &c.ParentID, &c.DisplayHandle,
		&encToken, &c.Status, &c.LastError, &c.ConnectedAt, &c.DisconnectedAt, &c.CreatedAt, &c.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, fmt.Errorf("scan channel: %w", err)
	}
	tok, err := r.cipher.Decrypt(encToken)
	if err != nil {
		return nil, fmt.Errorf("decrypt token: %w", err)
	}
	c.AccessToken = tok
	return &c, nil
}

func (r *Repo) DisconnectChannel(ctx context.Context, studioID, id uuid.UUID) error {
	// First try to hard delete the channel (will succeed if no conversations exist)
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM channel_accounts
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	if err == nil {
		if tag.RowsAffected() > 0 {
			return nil
		}
		return ErrNotFound
	}

	// If it fails with a foreign key constraint violation (code 23503), fall back to soft-delete
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" {
		tag, err = r.pool.Exec(ctx, `
			UPDATE channel_accounts
			SET status = 'disconnected', disconnected_at = now(), updated_at = now()
			WHERE studio_id = $1 AND id = $2
		`, studioID, id)
		if err != nil {
			return fmt.Errorf("disconnect: %w", err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	}

	return fmt.Errorf("delete channel: %w", err)
}

type UpdateChannelInput struct {
	ID            uuid.UUID
	StudioID      uuid.UUID
	ExternalID    string
	ParentID      string
	DisplayHandle string
	AccessToken   string
}

func (r *Repo) UpdateChannel(ctx context.Context, in UpdateChannelInput) (*ChannelAccount, error) {
	var enc string
	var err error
	if in.AccessToken != "" {
		enc, err = r.cipher.Encrypt(in.AccessToken)
		if err != nil {
			return nil, fmt.Errorf("encrypt token: %w", err)
		}
	}

	var row pgx.Row
	if in.AccessToken != "" {
		row = r.pool.QueryRow(ctx, `
			UPDATE channel_accounts
			SET external_id = $3, parent_id = $4, display_handle = $5,
			    access_token_enc = $6, status = 'active', last_error = '', updated_at = now()
			WHERE studio_id = $1 AND id = $2
			RETURNING id, studio_id, kind, bsp, external_id, parent_id, display_handle, status, last_error, connected_at, disconnected_at, created_at, updated_at
		`, in.StudioID, in.ID, in.ExternalID, in.ParentID, in.DisplayHandle, enc)
	} else {
		row = r.pool.QueryRow(ctx, `
			UPDATE channel_accounts
			SET external_id = $3, parent_id = $4, display_handle = $5,
			    status = 'active', last_error = '', updated_at = now()
			WHERE studio_id = $1 AND id = $2
			RETURNING id, studio_id, kind, bsp, external_id, parent_id, display_handle, status, last_error, connected_at, disconnected_at, created_at, updated_at
		`, in.StudioID, in.ID, in.ExternalID, in.ParentID, in.DisplayHandle)
	}

	out := &ChannelAccount{}
	if err := row.Scan(&out.ID, &out.StudioID, &out.Kind, &out.BSP, &out.ExternalID, &out.ParentID, &out.DisplayHandle,
		&out.Status, &out.LastError, &out.ConnectedAt, &out.DisconnectedAt, &out.CreatedAt, &out.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, fmt.Errorf("this %s account is already connected to another studio", out.Kind)
		}
		return nil, fmt.Errorf("update channel: %w", err)
	}
	return out, nil
}

func (r *Repo) MarkChannelError(ctx context.Context, id uuid.UUID, msg string) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE channel_accounts SET status = 'error', last_error = $2, updated_at = now()
		WHERE id = $1
	`, id, msg)
	return err
}

// UpsertWAWebChannel creates or re-activates the whatsapp_web channel for a studio.
// Called when the Baileys session connects successfully after QR scan.
// phone is the linked WhatsApp number (e.g. "6512345678").
func (r *Repo) UpsertWAWebChannel(ctx context.Context, studioID uuid.UUID, phone string) error {
	placeholder, _ := r.cipher.Encrypt("wa-web-baileys")

	// Try to re-activate an existing row for this studio first.
	tag, err := r.pool.Exec(ctx, `
		UPDATE channel_accounts
		SET status = 'active', display_handle = $2, external_id = $2,
		    connected_at = now(), disconnected_at = NULL, updated_at = now()
		WHERE studio_id = $1 AND kind = 'whatsapp_web'
	`, studioID, phone)
	if err != nil {
		return fmt.Errorf("upsert wa_web channel (update): %w", err)
	}
	if tag.RowsAffected() > 0 {
		return nil
	}

	// No existing row — insert fresh.
	_, err = r.pool.Exec(ctx, `
		INSERT INTO channel_accounts
		  (studio_id, kind, bsp, external_id, parent_id, display_handle,
		   access_token_enc, status, connected_at, updated_at)
		VALUES ($1, 'whatsapp_web', 'baileys', $2, '', $2, $3, 'active', now(), now())
	`, studioID, phone, placeholder)
	if err != nil {
		return fmt.Errorf("upsert wa_web channel (insert): %w", err)
	}
	return nil
}

// ListWAWebStudioIDs returns all studio IDs that have a whatsapp_web channel (any status).
func (r *Repo) ListWAWebStudioIDs(ctx context.Context) ([]uuid.UUID, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT DISTINCT studio_id FROM channel_accounts
		WHERE kind = 'whatsapp_web'
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// DisconnectWAWebChannel marks any active whatsapp_web channel for a studio as disconnected.
func (r *Repo) DisconnectWAWebChannel(ctx context.Context, studioID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE channel_accounts
		SET status = 'disconnected', disconnected_at = now(), updated_at = now()
		WHERE studio_id = $1 AND kind = 'whatsapp_web' AND status <> 'disconnected'
	`, studioID)
	return err
}

// SetWAWebBackfillStatus records history-import progress for a studio's
// whatsapp_web channel so the admin UI can poll it (running/done/failed).
func (r *Repo) SetWAWebBackfillStatus(ctx context.Context, studioID uuid.UUID, status string, messageCount int) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE channel_accounts
		SET backfill_status = $2, backfill_message_count = $3, backfill_updated_at = now()
		WHERE studio_id = $1 AND kind = 'whatsapp_web'
	`, studioID, status, messageCount)
	return err
}

// GetWAWebBackfillStatus reports the current history-import status for a studio.
func (r *Repo) GetWAWebBackfillStatus(ctx context.Context, studioID uuid.UUID) (status string, messageCount int, err error) {
	err = r.pool.QueryRow(ctx, `
		SELECT backfill_status, backfill_message_count
		FROM channel_accounts
		WHERE studio_id = $1 AND kind = 'whatsapp_web'
		ORDER BY connected_at DESC
		LIMIT 1
	`, studioID).Scan(&status, &messageCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return "none", 0, nil
	}
	return status, messageCount, err
}

// ============================================================
// telegram_mtproto (tg-web QR-linked personal account)
// ============================================================

// UpsertTGWebChannel persists (or reactivates) a studio's QR-linked Telegram
// session. Unlike wa-web — whose real auth state lives on a Docker volume,
// with the DB only holding a placeholder token — a GramJS session IS a
// single string, so it's stored for real (encrypted) here and is the source
// of truth tg-web rehydrates from on restart (see ListTGWebSessions).
func (r *Repo) UpsertTGWebChannel(ctx context.Context, studioID uuid.UUID, phone, username, sessionString string) error {
	enc, err := r.cipher.Encrypt(sessionString)
	if err != nil {
		return fmt.Errorf("encrypt tg-web session: %w", err)
	}
	displayHandle := phone
	if username != "" {
		displayHandle = "@" + username
	}

	tag, err := r.pool.Exec(ctx, `
		UPDATE channel_accounts
		SET status = 'active', display_handle = $2, external_id = $3,
		    access_token_enc = $4, connected_at = now(), disconnected_at = NULL, updated_at = now()
		WHERE studio_id = $1 AND kind = 'telegram_mtproto'
	`, studioID, displayHandle, phone, enc)
	if err != nil {
		return fmt.Errorf("upsert tg-web channel (update): %w", err)
	}
	if tag.RowsAffected() > 0 {
		return nil
	}

	_, err = r.pool.Exec(ctx, `
		INSERT INTO channel_accounts
		  (studio_id, kind, bsp, external_id, parent_id, display_handle,
		   access_token_enc, status, connected_at, updated_at)
		VALUES ($1, 'telegram_mtproto', 'telegram_mtproto', $2, '', $3, $4, 'active', now(), now())
	`, studioID, phone, displayHandle, enc)
	if err != nil {
		return fmt.Errorf("upsert tg-web channel (insert): %w", err)
	}
	return nil
}

// ListTGWebSessions returns every active telegram_mtproto channel's studio
// ID + decrypted session string, so tg-web can resume all of them after a
// restart without a fresh QR scan per studio.
func (r *Repo) ListTGWebSessions(ctx context.Context) ([]TGWebSession, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT studio_id, access_token_enc FROM channel_accounts
		WHERE kind = 'telegram_mtproto' AND status = 'active'
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []TGWebSession
	for rows.Next() {
		var studioID uuid.UUID
		var enc string
		if err := rows.Scan(&studioID, &enc); err != nil {
			return nil, err
		}
		sessionString, err := r.cipher.Decrypt(enc)
		if err != nil {
			return nil, fmt.Errorf("decrypt tg-web session for studio %s: %w", studioID, err)
		}
		out = append(out, TGWebSession{StudioID: studioID, SessionString: sessionString})
	}
	return out, rows.Err()
}

// DisconnectTGWebChannel marks any active telegram_mtproto channel for a studio as disconnected.
func (r *Repo) DisconnectTGWebChannel(ctx context.Context, studioID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE channel_accounts
		SET status = 'disconnected', disconnected_at = now(), updated_at = now()
		WHERE studio_id = $1 AND kind = 'telegram_mtproto' AND status <> 'disconnected'
	`, studioID)
	return err
}

// SetTGWebBackfillStatus records history-import progress for a studio's
// telegram_mtproto channel so the admin UI can poll it (running/done/failed).
// Reuses the same backfill_status/backfill_message_count columns wa-web uses
// — they're channel-agnostic, not WhatsApp-specific.
func (r *Repo) SetTGWebBackfillStatus(ctx context.Context, studioID uuid.UUID, status string, messageCount int) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE channel_accounts
		SET backfill_status = $2, backfill_message_count = $3, backfill_updated_at = now()
		WHERE studio_id = $1 AND kind = 'telegram_mtproto'
	`, studioID, status, messageCount)
	return err
}

// GetTGWebBackfillStatus reports the current history-import status for a studio.
func (r *Repo) GetTGWebBackfillStatus(ctx context.Context, studioID uuid.UUID) (status string, messageCount int, err error) {
	err = r.pool.QueryRow(ctx, `
		SELECT backfill_status, backfill_message_count
		FROM channel_accounts
		WHERE studio_id = $1 AND kind = 'telegram_mtproto'
		ORDER BY connected_at DESC
		LIMIT 1
	`, studioID).Scan(&status, &messageCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return "none", 0, nil
	}
	return status, messageCount, err
}

// ============================================================
// contact_identities
// ============================================================

// FindOrCreateIdentity is the heart of identity stitching: same kind+value
// resolves to the same row, attached to a lead if/when one exists.
func (r *Repo) FindOrCreateIdentity(ctx context.Context, tx pgx.Tx, studioID uuid.UUID, kind IdentityKind, value, displayName string) (*ContactIdentity, error) {
	row := tx.QueryRow(ctx, `
		INSERT INTO contact_identities (studio_id, kind, value, display_name)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (studio_id, kind, value) DO UPDATE
		  SET display_name = CASE
		    WHEN contact_identities.display_name = '' AND EXCLUDED.display_name <> '' THEN EXCLUDED.display_name
		    ELSE contact_identities.display_name
		  END,
		  updated_at = now()
		RETURNING id, lead_id, display_name, created_at
	`, studioID, kind, value, displayName)
	out := &ContactIdentity{StudioID: studioID, Kind: kind, Value: value}
	if err := row.Scan(&out.ID, &out.LeadID, &out.DisplayName, &out.CreatedAt); err != nil {
		return nil, fmt.Errorf("upsert identity: %w", err)
	}
	return out, nil
}

// SetIdentityDisplayName always overwrites an identity's display name,
// unlike FindOrCreateIdentity's write-once-then-lock behavior. Write-once is
// correct for a human contact (a freeform nickname shouldn't flip-flop
// between messages), but wrong for a WhatsApp group: the "name" there is the
// group subject, which is authoritative and can legitimately change (an
// admin renaming the group) — see HandleInboundWAWeb's isGroup branch.
func (r *Repo) SetIdentityDisplayName(ctx context.Context, tx pgx.Tx, studioID uuid.UUID, kind IdentityKind, value, displayName string) error {
	if displayName == "" {
		return nil
	}
	_, err := tx.Exec(ctx, `
		UPDATE contact_identities SET display_name = $4, updated_at = now()
		WHERE studio_id = $1 AND kind = $2 AND value = $3
	`, studioID, kind, value, displayName)
	return err
}

// UpdateLeadNameIfPlaceholder replaces a lead's name/first_name with a real
// display name learned later (e.g. from a wa-web/tg-web contact sync), but
// only if the name currently on file is still the auto-create placeholder
// (empty, or the bare phone digits used when no real name was known yet —
// see the wa-web lead auto-create path in HandleInboundWAWeb). A name a
// studio user has since edited by hand no longer matches the phone digits,
// so this is a no-op for those — it only ever fills in a gap, never
// clobbers a real edit.
func (r *Repo) UpdateLeadNameIfPlaceholder(ctx context.Context, tx pgx.Tx, leadID uuid.UUID, displayName string) error {
	if displayName == "" {
		return nil
	}
	_, err := tx.Exec(ctx, `
		UPDATE leads
		SET name = $2, first_name = $2, updated_at = now()
		WHERE id = $1 AND (name = '' OR name = regexp_replace(phone, '\D', '', 'g'))
	`, leadID, displayName)
	if err != nil {
		return fmt.Errorf("update lead name if placeholder: %w", err)
	}
	return nil
}

// UpdateLeadName always overwrites a lead's name/first_name — the group
// counterpart to UpdateLeadNameIfPlaceholder's placeholder-only guard. Used
// only for the lead record auto-created for a WhatsApp group thread, whose
// "name" is really the group subject rather than an editable human name.
func (r *Repo) UpdateLeadName(ctx context.Context, tx pgx.Tx, leadID uuid.UUID, displayName string) error {
	if displayName == "" {
		return nil
	}
	_, err := tx.Exec(ctx, `
		UPDATE leads SET name = $2, first_name = $2, updated_at = now() WHERE id = $1
	`, leadID, displayName)
	if err != nil {
		return fmt.Errorf("update lead name: %w", err)
	}
	return nil
}

// SetLeadNeedsManualFollowup toggles the flag SendTrialPaymentLink sets when
// a studio has trial payment collection disabled (see studios.Studio.
// TrialPaymentEnabled) — the trial link is never sent, so a human needs to
// actually reach out instead. Cleared back to false the next time a
// studio_user replies to that lead (see EnqueueReply). Raw SQL against the
// leads table rather than importing internal/leads, matching this repo's
// existing direct lead writes (UpdateLeadName above, trial_purchased reads
// in SendTrialPaymentLink) — leads already imports messaging, so the
// reverse import would cycle.
func (r *Repo) SetLeadNeedsManualFollowup(ctx context.Context, leadID uuid.UUID, needsFollowup bool) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE leads SET needs_manual_followup = $2, updated_at = now() WHERE id = $1
	`, leadID, needsFollowup)
	if err != nil {
		return fmt.Errorf("set lead needs manual followup: %w", err)
	}
	return nil
}

// ============================================================
// conversations
// ============================================================

// GetConversationByLeadID finds the most recently active conversation
// already linked to a lead, regardless of which contact-identity value it
// was opened under. Needed because the same phone number can be stored
// under more than one identity value for WhatsApp Web (inbound messages
// land under the raw JID, e.g. "919945417287@c.us", while code paths that
// start from leads.Lead derive a plain-digits value via sanitizePhone) —
// looking up by lead_id instead of re-deriving the contact value avoids
// opening a second, empty conversation next to one that already has real
// history. Returns nil, nil (not an error) when the lead has no conversation yet.
func (r *Repo) GetConversationByLeadID(ctx context.Context, studioID, leadID uuid.UUID) (*Conversation, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, channel_account_id, contact_identity_id, external_thread_id,
		       status, lead_id, assigned_to, unread_count,
		       last_message_at, last_message_preview, last_message_direction,
		       created_at, updated_at, ai_enabled
		FROM conversations
		WHERE studio_id = $1 AND lead_id = $2
		ORDER BY last_message_at DESC
		LIMIT 1
	`, studioID, leadID)
	out := &Conversation{StudioID: studioID}
	var dir *string
	if err := row.Scan(&out.ID, &out.ChannelAccountID, &out.ContactIdentityID, &out.ExternalThreadID,
		&out.Status, &out.LeadID, &out.AssignedTo, &out.UnreadCount,
		&out.LastMessageAt, &out.LastMessagePreview, &dir,
		&out.CreatedAt, &out.UpdatedAt, &out.AIEnabled); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("get conversation by lead id: %w", err)
	}
	if dir != nil {
		d := Direction(*dir)
		out.LastMessageDirection = &d
	}
	return out, nil
}

// GetConversationByPhone finds the most recently active conversation for a
// phone number anywhere in the studio, regardless of which lead (if any) it
// is currently linked to. Needed on top of GetConversationByLeadID because
// the same person can end up with more than one leads row for the same
// phone number (e.g. one from a form submission, one from an import) —
// confirmed in production (duplicate lead pairs sharing one real
// conversation). Looking a lead up by its own ID only catches the case
// where the SAME lead record already has the conversation; it misses the
// conversation sitting under that person's OTHER lead record entirely,
// which silently opened a second, empty conversation. Matches on digits
// only so "919945417287" and "919945417287@c.us" (WhatsApp Web's inbound
// JID form) are treated as the same number. Returns nil, nil when no
// conversation exists for this number yet.
func (r *Repo) GetConversationByPhone(ctx context.Context, studioID uuid.UUID, rawPhone string) (*Conversation, error) {
	digits := digitsOnly(rawPhone)
	if digits == "" {
		return nil, nil
	}
	row := r.pool.QueryRow(ctx, `
		SELECT c.id, c.channel_account_id, c.contact_identity_id, c.external_thread_id,
		       c.status, c.lead_id, c.assigned_to, c.unread_count,
		       c.last_message_at, c.last_message_preview, c.last_message_direction,
		       c.created_at, c.updated_at, c.ai_enabled
		FROM conversations c
		JOIN contact_identities ci ON ci.id = c.contact_identity_id
		WHERE c.studio_id = $1 AND ci.kind = 'phone'
		  AND regexp_replace(ci.value, '[^0-9]', '', 'g') = $2
		ORDER BY c.last_message_at DESC
		LIMIT 1
	`, studioID, digits)
	out := &Conversation{StudioID: studioID}
	var dir *string
	if err := row.Scan(&out.ID, &out.ChannelAccountID, &out.ContactIdentityID, &out.ExternalThreadID,
		&out.Status, &out.LeadID, &out.AssignedTo, &out.UnreadCount,
		&out.LastMessageAt, &out.LastMessagePreview, &dir,
		&out.CreatedAt, &out.UpdatedAt, &out.AIEnabled); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("get conversation by phone: %w", err)
	}
	if dir != nil {
		d := Direction(*dir)
		out.LastMessageDirection = &d
	}
	return out, nil
}

// digitsOnly strips everything but 0-9 — used to compare phone numbers
// stored under different formats (plain digits vs. a WhatsApp JID like
// "919945417287@c.us") without caring about the suffix.
func digitsOnly(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// RelinkConversationToLead reassigns an existing conversation (and its
// contact identity) to a different lead — used when
// GetConversationByPhone finds a conversation that currently belongs to a
// duplicate lead record for the same person, so the lead the admin actually
// selected ends up with the real conversation history instead of a fresh,
// empty one.
func (r *Repo) RelinkConversationToLead(ctx context.Context, studioID, conversationID, leadID uuid.UUID) error {
	if _, err := r.pool.Exec(ctx, `
		UPDATE conversations SET lead_id = $2, updated_at = now() WHERE id = $1 AND studio_id = $3
	`, conversationID, leadID, studioID); err != nil {
		return fmt.Errorf("relink conversation to lead: %w", err)
	}
	if _, err := r.pool.Exec(ctx, `
		UPDATE contact_identities SET lead_id = $2
		WHERE id = (SELECT contact_identity_id FROM conversations WHERE id = $1) AND studio_id = $3
	`, conversationID, leadID, studioID); err != nil {
		return fmt.Errorf("relink contact identity to lead: %w", err)
	}
	return nil
}

// FindOrCreateConversation: same channel + same external thread = one row.
func (r *Repo) FindOrCreateConversation(ctx context.Context, tx pgx.Tx, studioID, channelID, identityID uuid.UUID, externalThreadID string) (*Conversation, error) {
	row := tx.QueryRow(ctx, `
		INSERT INTO conversations
		  (studio_id, channel_account_id, contact_identity_id, external_thread_id)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (channel_account_id, external_thread_id) DO UPDATE
		  SET updated_at = now()
		RETURNING id, status, lead_id, assigned_to, unread_count,
		          last_message_at, last_message_preview, last_message_direction,
		          created_at, updated_at, ai_enabled
	`, studioID, channelID, identityID, externalThreadID)
	out := &Conversation{
		StudioID:          studioID,
		ChannelAccountID:  channelID,
		ContactIdentityID: identityID,
		ExternalThreadID:  externalThreadID,
	}
	var dir *string
	if err := row.Scan(&out.ID, &out.Status, &out.LeadID, &out.AssignedTo, &out.UnreadCount,
		&out.LastMessageAt, &out.LastMessagePreview, &dir,
		&out.CreatedAt, &out.UpdatedAt, &out.AIEnabled); err != nil {
		return nil, fmt.Errorf("upsert conversation: %w", err)
	}
	if dir != nil {
		d := Direction(*dir)
		out.LastMessageDirection = &d
	}
	return out, nil
}

type ListConversationsFilter struct {
	Status      *ConvStatus
	ChannelKind *ChannelKind
	Escalated   *bool
	// Search matches against the contact's name (lead name, falling back to
	// WhatsApp display name) or their raw number/value — case-insensitive,
	// substring. Runs in the database so it can find any matching contact
	// regardless of how many conversations the frontend has paged in so
	// far, not just whichever page is currently loaded client-side.
	Search *string
	Limit  int
	Offset int
}

func (r *Repo) ListConversations(ctx context.Context, studioID uuid.UUID, f ListConversationsFilter) ([]Conversation, int, error) {
	if f.Limit <= 0 || f.Limit > 100 {
		f.Limit = 25
	}
	args := []any{studioID}
	cond := "c.studio_id = $1"
	if f.Status != nil {
		args = append(args, *f.Status)
		cond += fmt.Sprintf(" AND c.status = $%d", len(args))
	}
	if f.ChannelKind != nil {
		args = append(args, *f.ChannelKind)
		cond += fmt.Sprintf(" AND ch.kind = $%d", len(args))
	}
	if f.Escalated != nil {
		if *f.Escalated {
			cond += " AND c.escalated_at IS NOT NULL"
		} else {
			cond += " AND c.escalated_at IS NULL"
		}
	}
	// Needed by both the count and the select below, so the join and the
	// search condition live in one `fromJoins` fragment shared by both
	// queries instead of duplicated.
	fromJoins := "conversations c JOIN channel_accounts ch ON ch.id = c.channel_account_id"
	if f.Search != nil && strings.TrimSpace(*f.Search) != "" {
		fromJoins += " JOIN contact_identities ci ON ci.id = c.contact_identity_id LEFT JOIN leads l ON l.id = c.lead_id"
		args = append(args, "%"+strings.TrimSpace(*f.Search)+"%")
		cond += fmt.Sprintf(" AND (COALESCE(l.name, '') ILIKE $%d OR ci.display_name ILIKE $%d OR ci.value ILIKE $%d)", len(args), len(args), len(args))
	}

	var total int
	countQ := `SELECT COUNT(*) FROM ` + fromJoins + ` WHERE ` + cond
	if err := r.pool.QueryRow(ctx, countQ, args...).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count conversations: %w", err)
	}

	args = append(args, f.Limit, f.Offset)
	q := `
		SELECT c.id, c.studio_id, c.channel_account_id, ch.kind, ch.display_handle,
		       c.contact_identity_id, COALESCE(NULLIF(l.name, ''), ci.display_name), ci.value, c.external_thread_id,
		       c.lead_id, c.status, c.assigned_to, c.unread_count,
		       c.last_message_at, c.last_message_preview, c.last_message_direction,
		       c.created_at, c.updated_at, l.status, c.ai_enabled, c.dnd_enabled,
		       c.escalated_at, c.escalated_reason, c.current_tree_node_id, c.is_starred
		FROM conversations c
		JOIN channel_accounts ch ON ch.id = c.channel_account_id
		JOIN contact_identities ci ON ci.id = c.contact_identity_id
		LEFT JOIN leads l ON l.id = c.lead_id
		WHERE ` + cond + `
		ORDER BY c.last_message_at DESC
		LIMIT $` + fmt.Sprint(len(args)-1) + ` OFFSET $` + fmt.Sprint(len(args))

	rows, err := r.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("list conversations: %w", err)
	}
	defer rows.Close()

	out := make([]Conversation, 0)
	for rows.Next() {
		c, err := scanConversationRow(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, *c)
	}
	return out, total, rows.Err()
}

func (r *Repo) GetConversation(ctx context.Context, studioID, id uuid.UUID) (*Conversation, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT c.id, c.studio_id, c.channel_account_id, ch.kind, ch.display_handle,
		       c.contact_identity_id, COALESCE(NULLIF(l.name, ''), ci.display_name), ci.value, c.external_thread_id,
		       c.lead_id, c.status, c.assigned_to, c.unread_count,
		       c.last_message_at, c.last_message_preview, c.last_message_direction,
		       c.created_at, c.updated_at, l.status, c.ai_enabled, c.dnd_enabled,
		       c.escalated_at, c.escalated_reason, c.current_tree_node_id, c.is_starred
		FROM conversations c
		JOIN channel_accounts ch ON ch.id = c.channel_account_id
		JOIN contact_identities ci ON ci.id = c.contact_identity_id
		LEFT JOIN leads l ON l.id = c.lead_id
		WHERE c.studio_id = $1 AND c.id = $2
	`, studioID, id)
	return scanConversationRow(row)
}

func scanConversationRow(row pgx.Row) (*Conversation, error) {
	var c Conversation
	var dir *string
	var escalatedReason *string
	if err := row.Scan(&c.ID, &c.StudioID, &c.ChannelAccountID, &c.ChannelKind, &c.ChannelHandle,
		&c.ContactIdentityID, &c.ContactDisplayName, &c.ContactValue, &c.ExternalThreadID,
		&c.LeadID, &c.Status, &c.AssignedTo, &c.UnreadCount,
		&c.LastMessageAt, &c.LastMessagePreview, &dir,
		&c.CreatedAt, &c.UpdatedAt, &c.LeadStatus, &c.AIEnabled, &c.DNDEnabled,
		&c.EscalatedAt, &escalatedReason, &c.CurrentTreeNodeID, &c.IsStarred); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, fmt.Errorf("scan conversation: %w", err)
	}
	if dir != nil {
		d := Direction(*dir)
		c.LastMessageDirection = &d
	}
	if escalatedReason != nil {
		c.EscalatedReason = *escalatedReason
	}
	return &c, nil
}

// ListConversationIDsByChannel returns every conversation ID for a studio's
// channel account, unpaginated — used by the post-backfill summarization
// pass, which needs to walk every conversation once rather than page through
// ListConversations' admin-facing 100-row cap.
func (r *Repo) ListConversationIDsByChannel(ctx context.Context, studioID, channelAccountID uuid.UUID) ([]uuid.UUID, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id FROM conversations
		WHERE studio_id = $1 AND channel_account_id = $2
	`, studioID, channelAccountID)
	if err != nil {
		return nil, fmt.Errorf("list conversation ids: %w", err)
	}
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// SetConversationAISummary stores an internal-only AI-generated summary of a
// conversation's recent history, used as extra context for the AI auto-reply
// worker. Never exposed in admin-facing JSON responses.
func (r *Repo) SetConversationAISummary(ctx context.Context, studioID, convID uuid.UUID, summary string) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations
		SET ai_context_summary = $3, ai_context_summary_updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, convID, summary)
	return err
}

// SetConversationAIEnabled toggles the per-conversation AI auto-reply flag.
func (r *Repo) SetConversationAIEnabled(ctx context.Context, studioID, convID uuid.UUID, enabled bool) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET ai_enabled = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, convID, enabled)
	return err
}

// EscalateConversation marks a conversation as needing a human, tagging it
// with the decision-tree node that triggered the handoff, and turns off
// ai_enabled so the AI worker (which checks ai_enabled first) goes silent on
// this thread until a staff member resolves the escalation.
func (r *Repo) EscalateConversation(ctx context.Context, studioID, convID uuid.UUID, reason string) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET escalated_at = now(), escalated_reason = $3, ai_enabled = false, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, convID, reason)
	return err
}

// ResolveConversationEscalation clears an escalation and restores AI
// auto-reply, moving the conversation back into the regular Inbox list. Also
// resets the decision-tree stage to root — a human just intervened, so the
// next message should start fresh rather than resume mid-branch.
//
// Also stamps escalation_resolved_at, which (unlike escalated_at) is never
// cleared, so GetEscalationStats can still count it as resolved later.
func (r *Repo) ResolveConversationEscalation(ctx context.Context, studioID, convID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET escalated_at = NULL, escalated_reason = NULL, ai_enabled = true,
		       current_tree_node_id = NULL, escalation_resolved_at = now(), updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, convID)
	return err
}

// GetEscalationStats returns the Dashboard's currently-escalated vs.
// currently-resolved counts.
func (r *Repo) GetEscalationStats(ctx context.Context, studioID uuid.UUID) (escalated, resolved int, err error) {
	err = r.pool.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE escalated_at IS NOT NULL),
			COUNT(*) FILTER (WHERE escalated_at IS NULL AND escalation_resolved_at IS NOT NULL)
		FROM conversations
		WHERE studio_id = $1
	`, studioID).Scan(&escalated, &resolved)
	if err != nil {
		return 0, 0, fmt.Errorf("get escalation stats: %w", err)
	}
	return escalated, resolved, nil
}

// SetConversationTreeNode records the decision-tree node a conversation last
// matched (nil resets it to the tree root) — see decisiontree.Service.
// TraverseActiveTree, which checks this node's children first before falling
// back to a full root match.
func (r *Repo) SetConversationTreeNode(ctx context.Context, studioID, convID uuid.UUID, nodeID *uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET current_tree_node_id = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, convID, nodeID)
	return err
}

// SetAllConversationsAIEnabled is the "AI Auto-Reply" bulk toggle at the top
// of the inbox. Turning it OFF is always safe and applies to every
// conversation. Turning it ON deliberately excludes conversations with no
// linked lead (imported WhatsApp Web contacts, in particular) — AI reply
// should only ever be on for lead/campaign-sourced conversations (the ones
// autocontact_worker explicitly enables after creating them), never
// defaulted on in bulk for contacts that just happened to message this
// number directly. Without this exclusion, one click here would silently
// override that rule for every imported chat in the studio.
func (r *Repo) SetAllConversationsAIEnabled(ctx context.Context, studioID uuid.UUID, enabled bool) error {
	q := `UPDATE conversations SET ai_enabled = $2, updated_at = now() WHERE studio_id = $1`
	if enabled {
		q += ` AND lead_id IS NOT NULL`
	}
	_, err := r.pool.Exec(ctx, q, studioID, enabled)
	return err
}

// SetConversationDNDEnabled toggles Do Not Disturb for a conversation directly
// — the counterpart to leads.SetDNDEnabled for conversations with no linked
// lead (e.g. imported WhatsApp Web contacts). ai_worker.go checks both.
func (r *Repo) SetConversationDNDEnabled(ctx context.Context, studioID, convID uuid.UUID, enabled bool) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET dnd_enabled = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, convID, enabled)
	return err
}

// SetConversationStarred toggles the shared "starred" flag on a conversation.
// It's a studio-wide flag, not per-staff-member — anyone on the studio who
// stars a conversation makes it starred for every staff member viewing that
// studio's inbox, not just themselves.
func (r *Repo) SetConversationStarred(ctx context.Context, studioID, convID uuid.UUID, starred bool) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET is_starred = $3, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, convID, starred)
	return err
}

// GetConversationAISummary returns the stored internal AI summary for a
// conversation, or "" if none has been generated yet.
func (r *Repo) GetConversationAISummary(ctx context.Context, studioID, convID uuid.UUID) (string, error) {
	var summary string
	err := r.pool.QueryRow(ctx, `
		SELECT ai_context_summary FROM conversations WHERE studio_id = $1 AND id = $2
	`, studioID, convID).Scan(&summary)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return summary, err
}

func (r *Repo) MarkConversationRead(ctx context.Context, studioID, id uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET unread_count = 0, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	return err
}

// CloseConversation marks a conversation closed — used by the inbox's
// "delete" action, which archives rather than hard-deletes so message
// history is preserved.
func (r *Repo) CloseConversation(ctx context.Context, studioID, id uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET status = 'closed', updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	return err
}

// ============================================================
// messages
// ============================================================

type CreateMessageInput struct {
	ConversationID uuid.UUID
	StudioID       uuid.UUID
	Direction      Direction
	SourceKind     SourceKind
	SourceUserID   *uuid.UUID
	SourceRef      string
	Body           string
	Attachments    []Attachment
	SenderJID      string
	SenderName     string
	ExternalID     string
	InReplyTo      string
	Status         MessageStatus
	SentAt         time.Time
}

// InsertMessage persists a message, dedupes by (conversation_id, external_id),
// and updates the conversation's last-message metadata + unread counter (for
// inbound). Runs inside the caller's transaction so the conversation snapshot
// stays consistent.
func (r *Repo) InsertMessage(ctx context.Context, tx pgx.Tx, in CreateMessageInput) (*Message, error) {
	attsBytes, err := json.Marshal(in.Attachments)
	if err != nil {
		return nil, fmt.Errorf("marshal attachments: %w", err)
	}
	atts := string(attsBytes)
	if in.SentAt.IsZero() {
		in.SentAt = time.Now().UTC()
	}
	if in.Status == "" {
		in.Status = MsgSent
	}

	row := tx.QueryRow(ctx, `
		INSERT INTO messages (conversation_id, studio_id, direction, source_kind,
		                      source_user_id, source_ref, body, attachments,
		                      sender_jid, sender_name,
		                      external_id, in_reply_to, status, sent_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
		ON CONFLICT (conversation_id, external_id) DO NOTHING
		RETURNING id, created_at
	`, in.ConversationID, in.StudioID, in.Direction, in.SourceKind,
		in.SourceUserID, in.SourceRef, in.Body, atts,
		nullIfEmpty(in.SenderJID), nullIfEmpty(in.SenderName),
		nullIfEmpty(in.ExternalID), nullIfEmpty(in.InReplyTo), in.Status, in.SentAt)

	out := &Message{
		ConversationID: in.ConversationID,
		StudioID:       in.StudioID,
		Direction:      in.Direction,
		SourceKind:     in.SourceKind,
		SourceUserID:   in.SourceUserID,
		SourceRef:      in.SourceRef,
		Body:           in.Body,
		Attachments:    in.Attachments,
		SenderJID:      in.SenderJID,
		SenderName:     in.SenderName,
		ExternalID:     in.ExternalID,
		InReplyTo:      in.InReplyTo,
		Status:         in.Status,
		SentAt:         in.SentAt,
	}
	if err := row.Scan(&out.ID, &out.CreatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// Duplicate inbound (Meta retry). Caller treats as no-op.
			return nil, nil
		}
		return nil, fmt.Errorf("insert message: %w", err)
	}

	// Update conversation snapshot.
	preview := truncateRunesToBytes(in.Body, 120)
	bumpUnread := 0
	if in.Direction == DirectionInbound {
		bumpUnread = 1
	}
	if _, err := tx.Exec(ctx, `
		UPDATE conversations
		SET last_message_at = $2,
		    last_message_preview = $3,
		    last_message_direction = $4,
		    unread_count = unread_count + $5,
		    updated_at = now()
		WHERE id = $1
	`, in.ConversationID, in.SentAt, preview, in.Direction, bumpUnread); err != nil {
		return nil, fmt.Errorf("bump conversation: %w", err)
	}

	return out, nil
}

// InsertMessageBackfill persists a historical message imported from a WhatsApp
// Web chat backfill. It shares InsertMessage's dedupe key (conversation_id,
// external_id) but deliberately never bumps unread_count and only advances
// the conversation's last-message snapshot if the backfilled message is
// actually newer than what's already there (GREATEST-guarded) — so importing
// old history can never regress or spam unread counts for a conversation
// that's already had live traffic.
func (r *Repo) InsertMessageBackfill(ctx context.Context, tx pgx.Tx, in CreateMessageInput) (*Message, error) {
	attsBytes, err := json.Marshal(in.Attachments)
	if err != nil {
		return nil, fmt.Errorf("marshal attachments: %w", err)
	}
	atts := string(attsBytes)
	if in.SentAt.IsZero() {
		in.SentAt = time.Now().UTC()
	}
	if in.Status == "" {
		in.Status = MsgSent
	}

	row := tx.QueryRow(ctx, `
		INSERT INTO messages (conversation_id, studio_id, direction, source_kind,
		                      source_user_id, source_ref, body, attachments,
		                      sender_jid, sender_name,
		                      external_id, in_reply_to, status, sent_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
		ON CONFLICT (conversation_id, external_id) DO NOTHING
		RETURNING id, created_at
	`, in.ConversationID, in.StudioID, in.Direction, in.SourceKind,
		in.SourceUserID, in.SourceRef, in.Body, atts,
		nullIfEmpty(in.SenderJID), nullIfEmpty(in.SenderName),
		nullIfEmpty(in.ExternalID), nullIfEmpty(in.InReplyTo), in.Status, in.SentAt)

	out := &Message{
		ConversationID: in.ConversationID,
		StudioID:       in.StudioID,
		Direction:      in.Direction,
		SourceKind:     in.SourceKind,
		SourceUserID:   in.SourceUserID,
		SourceRef:      in.SourceRef,
		Body:           in.Body,
		Attachments:    in.Attachments,
		SenderJID:      in.SenderJID,
		SenderName:     in.SenderName,
		ExternalID:     in.ExternalID,
		InReplyTo:      in.InReplyTo,
		Status:         in.Status,
		SentAt:         in.SentAt,
	}
	if err := row.Scan(&out.ID, &out.CreatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// Already imported or already seen live — no-op.
			return nil, nil
		}
		return nil, fmt.Errorf("insert backfill message: %w", err)
	}

	preview := truncateRunesToBytes(in.Body, 120)
	if _, err := tx.Exec(ctx, `
		UPDATE conversations
		SET last_message_at = GREATEST(last_message_at, $2),
		    last_message_preview = CASE WHEN $2 >= last_message_at THEN $3 ELSE last_message_preview END,
		    last_message_direction = CASE WHEN $2 >= last_message_at THEN $4 ELSE last_message_direction END,
		    updated_at = now()
		WHERE id = $1
	`, in.ConversationID, in.SentAt, preview, in.Direction); err != nil {
		return nil, fmt.Errorf("bump conversation (backfill): %w", err)
	}

	return out, nil
}

// ListMessages returns up to `limit` messages for a conversation, most
// recent first then re-ordered ascending for display. When `before` is
// non-nil, it returns the `limit` messages immediately preceding that
// timestamp instead of the most recent ones — this is how a "load earlier
// messages" scroll-up in the UI fetches the next older page; without it,
// any conversation with more messages than the UI's single page size has
// no way to ever surface its older history (see the 200-message hardcoded
// frontend fetch this was built to support paginating past).
func (r *Repo) ListMessages(ctx context.Context, studioID, conversationID uuid.UUID, limit int, before *time.Time) ([]Message, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	var rows pgx.Rows
	var err error
	if before != nil {
		rows, err = r.pool.Query(ctx, `
			SELECT sub.id, sub.conversation_id, sub.studio_id, sub.direction, sub.source_kind, sub.source_user_id,
			       sub.source_ref, sub.body, sub.attachments, sub.sender_jid, sub.sender_name,
			       sub.external_id, sub.in_reply_to, sub.status,
			       sub.failure_reason, sub.sent_at, sub.delivered_at, sub.read_at, sub.created_at, sub.deleted_at
			FROM (
				SELECT id, conversation_id, studio_id, direction, source_kind, source_user_id,
				       source_ref, body, attachments, sender_jid, sender_name,
				       external_id, in_reply_to, status,
				       failure_reason, sent_at, delivered_at, read_at, created_at, deleted_at
				FROM messages
				WHERE studio_id = $1 AND conversation_id = $2 AND sent_at < $3
				ORDER BY sent_at DESC, created_at DESC
				LIMIT $4
			) sub
			ORDER BY sub.sent_at ASC, sub.created_at ASC
		`, studioID, conversationID, *before, limit)
	} else {
		rows, err = r.pool.Query(ctx, `
			SELECT sub.id, sub.conversation_id, sub.studio_id, sub.direction, sub.source_kind, sub.source_user_id,
			       sub.source_ref, sub.body, sub.attachments, sub.sender_jid, sub.sender_name,
			       sub.external_id, sub.in_reply_to, sub.status,
			       sub.failure_reason, sub.sent_at, sub.delivered_at, sub.read_at, sub.created_at, sub.deleted_at
			FROM (
				SELECT id, conversation_id, studio_id, direction, source_kind, source_user_id,
				       source_ref, body, attachments, sender_jid, sender_name,
				       external_id, in_reply_to, status,
				       failure_reason, sent_at, delivered_at, read_at, created_at, deleted_at
				FROM messages
				WHERE studio_id = $1 AND conversation_id = $2
				ORDER BY sent_at DESC, created_at DESC
				LIMIT $3
			) sub
			ORDER BY sub.sent_at ASC, sub.created_at ASC
		`, studioID, conversationID, limit)
	}
	if err != nil {
		return nil, fmt.Errorf("list messages: %w", err)
	}
	defer rows.Close()

	out := make([]Message, 0)
	for rows.Next() {
		var m Message
		var atts []byte
		var srcRef, externalID, inReplyTo, senderJID, senderName *string
		if err := rows.Scan(&m.ID, &m.ConversationID, &m.StudioID, &m.Direction, &m.SourceKind,
			&m.SourceUserID, &srcRef, &m.Body, &atts, &senderJID, &senderName,
			&externalID, &inReplyTo, &m.Status,
			&m.FailureReason, &m.SentAt, &m.DeliveredAt, &m.ReadAt, &m.CreatedAt, &m.DeletedAt); err != nil {
			return nil, fmt.Errorf("scan message: %w", err)
		}
		if srcRef != nil {
			m.SourceRef = *srcRef
		}
		if externalID != nil {
			m.ExternalID = *externalID
		}
		if inReplyTo != nil {
			m.InReplyTo = *inReplyTo
		}
		if senderJID != nil {
			m.SenderJID = *senderJID
		}
		if senderName != nil {
			m.SenderName = *senderName
		}
		if len(atts) > 0 {
			_ = json.Unmarshal(atts, &m.Attachments)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (r *Repo) GetMessageByID(ctx context.Context, studioID, id uuid.UUID) (*Message, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, conversation_id, studio_id, direction, source_kind, source_user_id,
			   source_ref, body, attachments, sender_jid, sender_name,
			   external_id, in_reply_to, status,
			   failure_reason, sent_at, delivered_at, read_at, created_at, deleted_at
		FROM messages
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	var m Message
	var atts []byte
	var srcRef, externalID, inReplyTo, senderJID, senderName *string
	if err := row.Scan(&m.ID, &m.ConversationID, &m.StudioID, &m.Direction, &m.SourceKind,
		&m.SourceUserID, &srcRef, &m.Body, &atts, &senderJID, &senderName,
		&externalID, &inReplyTo, &m.Status,
		&m.FailureReason, &m.SentAt, &m.DeliveredAt, &m.ReadAt, &m.CreatedAt, &m.DeletedAt); err != nil {
		return nil, fmt.Errorf("get message: %w", err)
	}
	if srcRef != nil {
		m.SourceRef = *srcRef
	}
	if externalID != nil {
		m.ExternalID = *externalID
	}
	if inReplyTo != nil {
		m.InReplyTo = *inReplyTo
	}
	if senderJID != nil {
		m.SenderJID = *senderJID
	}
	if senderName != nil {
		m.SenderName = *senderName
	}
	if len(atts) > 0 {
		_ = json.Unmarshal(atts, &m.Attachments)
	}
	return &m, nil
}

// MarkMessageDeleted records a real WhatsApp "delete for everyone" — called
// only after wa-web/Baileys has confirmed the actual protocol-level delete
// succeeded (see Service.DeleteMessage). Clears body/attachments along with
// setting deleted_at, mirroring that the content is genuinely gone on
// WhatsApp's own servers too, not just hidden in this database.
func (r *Repo) MarkMessageDeleted(ctx context.Context, studioID, id uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE messages
		SET deleted_at = now(), body = '', attachments = '[]'
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	if err != nil {
		return fmt.Errorf("mark message deleted: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("message not found")
	}
	return nil
}

// SearchSemanticHistory finds the top-K messages from a conversation that are
// semantically similar to the query embedding. Uses the pre-computed HNSW index
// on messages.embedding — much faster than real-time embedding of each message.
// Returns each match together with its cosine similarity score (0–1, higher = more similar).
func (r *Repo) SearchSemanticHistory(ctx context.Context, studioID, conversationID uuid.UUID, queryEmbedding []float32, excludeIDs []uuid.UUID, limit int) ([]SemanticMatch, error) {
	embStr := formatVec(queryEmbedding)

	rows, err := r.pool.Query(ctx, `
		SELECT id, conversation_id, studio_id, direction, source_kind, source_user_id,
		       source_ref, body, attachments, external_id, in_reply_to, status,
		       failure_reason, sent_at, delivered_at, read_at, created_at,
		       1 - (embedding <=> $4::vector) AS similarity_score
		FROM messages
		WHERE studio_id = $1
		  AND conversation_id = $2
		  AND embedding IS NOT NULL
		  AND body != ''
		  AND id != ALL($3)
		ORDER BY embedding <=> $4::vector
		LIMIT $5
	`, studioID, conversationID, excludeIDs, embStr, limit)
	if err != nil {
		return nil, fmt.Errorf("semantic history search: %w", err)
	}
	defer rows.Close()

	var out []SemanticMatch
	for rows.Next() {
		var sm SemanticMatch
		var atts []byte
		var srcRef, externalID, inReplyTo *string
		if err := rows.Scan(
			&sm.ID, &sm.ConversationID, &sm.StudioID, &sm.Direction, &sm.SourceKind,
			&sm.SourceUserID, &srcRef, &sm.Body, &atts, &externalID, &inReplyTo, &sm.Status,
			&sm.FailureReason, &sm.SentAt, &sm.DeliveredAt, &sm.ReadAt, &sm.CreatedAt,
			&sm.Score,
		); err != nil {
			return nil, fmt.Errorf("scan semantic history: %w", err)
		}
		if srcRef != nil {
			sm.SourceRef = *srcRef
		}
		if externalID != nil {
			sm.ExternalID = *externalID
		}
		if inReplyTo != nil {
			sm.InReplyTo = *inReplyTo
		}
		if len(atts) > 0 {
			_ = json.Unmarshal(atts, &sm.Attachments)
		}
		out = append(out, sm)
	}
	return out, rows.Err()
}

// SaveMessageEmbedding persists a pre-computed embedding and LLM-classified intent/sentiment
// on an existing message row. Called asynchronously after the message is inserted.
func (r *Repo) SaveMessageEmbedding(ctx context.Context, messageID uuid.UUID, embedding []float32, intent string, sentiment int, confidence float32) error {
	embStr := formatVec(embedding)
	_, err := r.pool.Exec(ctx, `
		UPDATE messages
		SET embedding = $2::vector,
		    intent = $3,
		    sentiment = $4,
		    sentiment_confidence = $5
		WHERE id = $1
	`, messageID, embStr, intent, sentiment, confidence)
	return err
}

// StyleExample pairs a staff-authored reply with the customer message it was
// replying to, surfaced as a real few-shot example of how a studio handles a
// similar situation. See SearchStyleExamples.
type StyleExample struct {
	CustomerMessage string
	StudioReply     string
	Score           float32
}

// SearchStyleExamples finds the studio's own past staff-authored replies
// (source_kind='studio_user') most similar to queryEmbedding, searched across
// ALL of the studio's conversations (unlike SearchSemanticHistory, which is
// scoped to one conversation). Each hit is paired with the nearest preceding
// inbound customer message in the same conversation via a LATERAL join, so
// the caller gets a real {customer asked, studio replied} example rather
// than an isolated line — this is what lets the AI prompt show genuine
// examples of how this specific studio handles a situation, not just tone.
func (r *Repo) SearchStyleExamples(ctx context.Context, studioID uuid.UUID, queryEmbedding []float32, limit int) ([]StyleExample, error) {
	embStr := formatVec(queryEmbedding)

	rows, err := r.pool.Query(ctx, `
		SELECT m.body,
		       COALESCE(cm.body, ''),
		       1 - (m.embedding <=> $2::vector) AS similarity_score
		FROM messages m
		LEFT JOIN LATERAL (
			SELECT c.body
			FROM messages c
			WHERE c.conversation_id = m.conversation_id
			  AND c.direction = $4
			  AND c.source_kind = $5
			  AND c.created_at < m.created_at
			ORDER BY c.created_at DESC
			LIMIT 1
		) cm ON true
		WHERE m.studio_id = $1
		  AND m.source_kind = $6
		  AND m.embedding IS NOT NULL
		  AND m.body != ''
		ORDER BY m.embedding <=> $2::vector
		LIMIT $3
	`, studioID, embStr, limit, DirectionInbound, SourceCustomer, SourceStudioUser)
	if err != nil {
		return nil, fmt.Errorf("search style examples: %w", err)
	}
	defer rows.Close()

	var out []StyleExample
	for rows.Next() {
		var ex StyleExample
		if err := rows.Scan(&ex.StudioReply, &ex.CustomerMessage, &ex.Score); err != nil {
			return nil, fmt.Errorf("scan style example: %w", err)
		}
		out = append(out, ex)
	}
	return out, rows.Err()
}

// ListRecentStaffReplies returns a studio's most recent staff-authored
// replies, each paired with the customer message it answered (same LATERAL
// pattern as SearchStyleExamples), for the style worker to sample when
// (re)building a studio's communication style profile.
func (r *Repo) ListRecentStaffReplies(ctx context.Context, studioID uuid.UUID, limit int) ([]StyleExample, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT m.body,
		       COALESCE(cm.body, '')
		FROM messages m
		LEFT JOIN LATERAL (
			SELECT c.body
			FROM messages c
			WHERE c.conversation_id = m.conversation_id
			  AND c.direction = $3
			  AND c.source_kind = $4
			  AND c.created_at < m.created_at
			ORDER BY c.created_at DESC
			LIMIT 1
		) cm ON true
		WHERE m.studio_id = $1
		  AND m.source_kind = $5
		  AND m.body != ''
		ORDER BY m.created_at DESC
		LIMIT $2
	`, studioID, limit, DirectionInbound, SourceCustomer, SourceStudioUser)
	if err != nil {
		return nil, fmt.Errorf("list recent staff replies: %w", err)
	}
	defer rows.Close()

	var out []StyleExample
	for rows.Next() {
		var ex StyleExample
		if err := rows.Scan(&ex.StudioReply, &ex.CustomerMessage); err != nil {
			return nil, fmt.Errorf("scan staff reply: %w", err)
		}
		out = append(out, ex)
	}
	return out, rows.Err()
}

// CountStaffReplies returns the total number of staff-authored
// (source_kind='studio_user') messages ever recorded for a studio —
// including ones imported via WhatsApp/Telegram Web backfill, which never
// go through the live per-send counter increment. Used to reconcile
// studios.staff_reply_count_total after a backfill import (see
// StyleWorker.catchUpBackfilledReplies), since backfill can insert a large
// batch of historical staff replies in one shot rather than one at a time.
func (r *Repo) CountStaffReplies(ctx context.Context, studioID uuid.UUID) (int, error) {
	var count int
	err := r.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM messages WHERE studio_id = $1 AND source_kind = $2
	`, studioID, SourceStudioUser).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("count staff replies: %w", err)
	}
	return count, nil
}

// ListUnembeddedStaffReplies returns a studio's staff-authored messages that
// don't have an embedding yet, most recent first — the backlog left behind
// by a backfill import (which inserts rows directly, bypassing the live
// per-send embedding hook). See StyleWorker.catchUpBackfilledReplies.
func (r *Repo) ListUnembeddedStaffReplies(ctx context.Context, studioID uuid.UUID, limit int) ([]Message, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, body FROM messages
		WHERE studio_id = $1 AND source_kind = $2 AND embedding IS NULL AND body != ''
		ORDER BY created_at DESC
		LIMIT $3
	`, studioID, SourceStudioUser, limit)
	if err != nil {
		return nil, fmt.Errorf("list unembedded staff replies: %w", err)
	}
	defer rows.Close()

	var out []Message
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.Body); err != nil {
			return nil, fmt.Errorf("scan unembedded staff reply: %w", err)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// formatVec serialises []float32 → "[v1,v2,...]" for pgvector.
func formatVec(vec []float32) string {
	if len(vec) == 0 {
		return "[]"
	}
	var sb strings.Builder
	sb.WriteByte('[')
	for i, v := range vec {
		if i > 0 {
			sb.WriteByte(',')
		}
		fmt.Fprintf(&sb, "%g", v)
	}
	sb.WriteByte(']')
	return sb.String()
}

// ============================================================
// outbound_jobs
// ============================================================

// EnqueueOutbound inserts a new outbound job. When j.SourceKind is
// "automation" and j.SourceRef matches a one-shot autocontact step
// ("lead:<id>:followup:*" or "lead:<id>:trial_followup:*" — see the
// idx_outbound_jobs_autocontact_step_dedup migration for why only these),
// a job for the same (conversation_id, source_ref) that already exists —
// e.g. a worker re-processing the same step after a crash or a failed
// "mark sent", or a second independent trigger for the same step — does
// NOT get a duplicate; this returns the existing job's id instead, so
// that step can never be sent twice. Every other SourceRef (other
// automation sends, all 'ai' sends, and jobs with no SourceRef) is never
// deduplicated this way.
func (r *Repo) EnqueueOutbound(ctx context.Context, j OutboundJob) (int64, error) {
	attsBytes, _ := json.Marshal(j.Attachments)
	atts := string(attsBytes)
	if j.ScheduledFor.IsZero() {
		j.ScheduledFor = time.Now().UTC()
	}
	sourceRef := nullIfEmpty(j.SourceRef)
	row := r.pool.QueryRow(ctx, `
		WITH ins AS (
			INSERT INTO outbound_jobs (studio_id, conversation_id, subject, body, attachments,
			                           template_name, source_kind, source_user_id, source_ref,
			                           scheduled_for, next_attempt_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
			ON CONFLICT (conversation_id, source_ref) WHERE source_kind = 'automation'
				AND (source_ref LIKE 'lead:%:followup:%' OR source_ref LIKE 'lead:%:trial_followup:%')
				DO NOTHING
			RETURNING id
		)
		SELECT id FROM ins
		UNION ALL
		SELECT id FROM outbound_jobs
		WHERE conversation_id = $2 AND source_ref = $9 AND source_kind = 'automation'
		  AND NOT EXISTS (SELECT 1 FROM ins)
		LIMIT 1
	`, j.StudioID, j.ConversationID, j.Subject, j.Body, atts,
		nullIfEmpty(j.TemplateName), j.SourceKind, j.SourceUserID, sourceRef,
		j.ScheduledFor)
	var id int64
	if err := row.Scan(&id); err != nil {
		return 0, fmt.Errorf("enqueue: %w", err)
	}
	return id, nil
}

// ClaimOutboundBatch atomically reserves pending jobs whose next_attempt_at is
// due, at most perStudio per studio so one studio's backlog (or a stuck
// channel retrying) can't crowd other studios out of the batch. Studios in
// exclude are skipped entirely (the worker passes the ones it's still
// sending for). Uses FOR UPDATE SKIP LOCKED to support multiple workers.
func (r *Repo) ClaimOutboundBatch(ctx context.Context, perStudio int, exclude []uuid.UUID) ([]OutboundJob, error) {
	// Passed as text[] (not []uuid.UUID): the pool's simple-protocol mode has
	// no encode plan for a slice of uuid.UUID.
	excludeIDs := make([]string, 0, len(exclude))
	for _, id := range exclude {
		excludeIDs = append(excludeIDs, id.String())
	}
	rows, err := r.pool.Query(ctx, `
		WITH ranked AS (
			SELECT id, ROW_NUMBER() OVER (PARTITION BY studio_id ORDER BY id) AS rn
			FROM outbound_jobs
			WHERE status = 'pending' AND next_attempt_at <= now()
			  AND NOT (studio_id = ANY($2::uuid[]))
		),
		picked AS (
			SELECT o.id FROM outbound_jobs o
			JOIN ranked r ON r.id = o.id
			WHERE r.rn <= $1
			ORDER BY o.id
			FOR UPDATE OF o SKIP LOCKED
		)
		UPDATE outbound_jobs o
		SET next_attempt_at = now() + INTERVAL '1 minute'  -- soft re-queue if worker dies
		FROM picked
		WHERE o.id = picked.id
		RETURNING o.id, o.studio_id, o.conversation_id, o.subject, o.body, o.attachments,
		          o.template_name, o.source_kind, o.source_user_id, o.source_ref,
		          o.scheduled_for, o.attempts
	`, perStudio, excludeIDs)
	if err != nil {
		return nil, fmt.Errorf("claim outbound: %w", err)
	}
	defer rows.Close()
	out := make([]OutboundJob, 0)
	for rows.Next() {
		var j OutboundJob
		var atts []byte
		var tpl, srcRef *string
		if err := rows.Scan(&j.ID, &j.StudioID, &j.ConversationID, &j.Subject, &j.Body, &atts,
			&tpl, &j.SourceKind, &j.SourceUserID, &srcRef,
			&j.ScheduledFor, &j.Attempts); err != nil {
			return nil, fmt.Errorf("scan outbound: %w", err)
		}
		if tpl != nil {
			j.TemplateName = *tpl
		}
		if srcRef != nil {
			j.SourceRef = *srcRef
		}
		if len(atts) > 0 {
			_ = json.Unmarshal(atts, &j.Attachments)
		}
		out = append(out, j)
	}
	return out, rows.Err()
}

// MarkOutboundSent marks a job as sent. messageID is the real messages.id
// row this job produced, if any — outbound_jobs.message_id is a foreign key
// into messages(id), so this must be nil (not some other table's ID, e.g. a
// conversation ID) whenever there's no real message row to point at, such
// as the "already sent, deduped on external_id" case in processJob, which
// never gets its own row. Passing a non-matching, non-nil UUID here fails
// the FK constraint and silently leaves the job stuck in 'pending' forever
// (see the 2026-10 BFT Malaysia duplicate-send investigation).
func (r *Repo) MarkOutboundSent(ctx context.Context, id int64, messageID *uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE outbound_jobs
		SET status = 'sent', sent_at = now(), message_id = $2, last_error = ''
		WHERE id = $1
	`, id, messageID)
	return err
}

func (r *Repo) MarkOutboundFailed(ctx context.Context, id int64, errMsg string, backoff time.Duration, dead bool) error {
	status := "pending"
	if dead {
		status = "dead"
	}
	_, err := r.pool.Exec(ctx, `
		UPDATE outbound_jobs
		SET attempts = attempts + 1,
		    next_attempt_at = now() + ($3 * INTERVAL '1 second'),
		    last_error = $2,
		    status = $4
		WHERE id = $1
	`, id, errMsg, backoff.Seconds(), status)
	return err
}

// ----- helpers -----

func nullIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// truncateRunesToBytes truncates s to at most maxBytes bytes without
// splitting a multi-byte UTF-8 rune, unlike a plain s[:maxBytes] slice —
// which can leave a dangling partial rune (e.g. cutting an emoji's 3-byte
// encoding to 2 bytes) that Postgres rejects as invalid UTF-8 on insert.
func truncateRunesToBytes(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	cut := maxBytes
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return s[:cut]
}

// ============================================================
// message_templates
// ============================================================

func (r *Repo) ListTemplates(ctx context.Context, studioID uuid.UUID) ([]MessageTemplate, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, studio_id, name, body, channel_kinds, attachments,
		       whatsapp_template_name, whatsapp_template_lang, created_at, updated_at
		FROM message_templates
		WHERE studio_id = $1
		ORDER BY name ASC
	`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list templates: %w", err)
	}
	defer rows.Close()

	out := make([]MessageTemplate, 0)
	for rows.Next() {
		var mt MessageTemplate
		var atts []byte
		var waName, waLang *string
		if err := rows.Scan(&mt.ID, &mt.StudioID, &mt.Name, &mt.Body, &mt.ChannelKinds, &atts,
			&waName, &waLang, &mt.CreatedAt, &mt.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan template: %w", err)
		}
		if waName != nil {
			mt.WhatsAppTemplateName = *waName
		}
		if waLang != nil {
			mt.WhatsAppTemplateLang = *waLang
		}
		if len(atts) > 0 {
			_ = json.Unmarshal(atts, &mt.Attachments)
		}
		out = append(out, mt)
	}
	return out, rows.Err()
}

func (r *Repo) CreateTemplate(ctx context.Context, mt *MessageTemplate) error {
	attsBytes, _ := json.Marshal(mt.Attachments)
	atts := string(attsBytes)
	row := r.pool.QueryRow(ctx, `
		INSERT INTO message_templates (studio_id, name, body, channel_kinds, attachments,
		                               whatsapp_template_name, whatsapp_template_lang)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id, created_at, updated_at
	`, mt.StudioID, mt.Name, mt.Body, mt.ChannelKinds, atts,
		nullIfEmpty(mt.WhatsAppTemplateName), nullIfEmpty(mt.WhatsAppTemplateLang))
	return row.Scan(&mt.ID, &mt.CreatedAt, &mt.UpdatedAt)
}

func (r *Repo) UpdateTemplate(ctx context.Context, mt *MessageTemplate) error {
	attsBytes, _ := json.Marshal(mt.Attachments)
	atts := string(attsBytes)
	tag, err := r.pool.Exec(ctx, `
		UPDATE message_templates
		SET name = $3, body = $4, channel_kinds = $5, attachments = $6,
		    whatsapp_template_name = $7, whatsapp_template_lang = $8, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, mt.StudioID, mt.ID, mt.Name, mt.Body, mt.ChannelKinds, atts,
		nullIfEmpty(mt.WhatsAppTemplateName), nullIfEmpty(mt.WhatsAppTemplateLang))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// GetTemplate fetches a single template scoped to the studio.
func (r *Repo) GetTemplate(ctx context.Context, studioID, id uuid.UUID) (*MessageTemplate, error) {
	var mt MessageTemplate
	var atts []byte
	var waName, waLang *string
	err := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, name, body, channel_kinds, attachments,
		       whatsapp_template_name, whatsapp_template_lang, created_at, updated_at
		FROM message_templates
		WHERE studio_id = $1 AND id = $2
	`, studioID, id).Scan(&mt.ID, &mt.StudioID, &mt.Name, &mt.Body, &mt.ChannelKinds, &atts,
		&waName, &waLang, &mt.CreatedAt, &mt.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, fmt.Errorf("get template: %w", err)
	}
	if waName != nil {
		mt.WhatsAppTemplateName = *waName
	}
	if waLang != nil {
		mt.WhatsAppTemplateLang = *waLang
	}
	if len(atts) > 0 {
		_ = json.Unmarshal(atts, &mt.Attachments)
	}
	return &mt, nil
}

func (r *Repo) DeleteTemplate(ctx context.Context, studioID, id uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM message_templates
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ============================================================
// trigger_links
// ============================================================

func (r *Repo) ListTriggerLinks(ctx context.Context, studioID uuid.UUID) ([]TriggerLink, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT tl.id, tl.studio_id, tl.name, tl.url, 
		       COALESCE(COUNT(tlc.id), 0)::int AS clicks,
		       tl.created_at, tl.updated_at
		FROM trigger_links tl
		LEFT JOIN trigger_link_clicks tlc ON tlc.link_id = tl.id
		WHERE tl.studio_id = $1
		GROUP BY tl.id
		ORDER BY tl.name ASC
	`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list trigger links: %w", err)
	}
	defer rows.Close()

	out := make([]TriggerLink, 0)
	for rows.Next() {
		var tl TriggerLink
		if err := rows.Scan(&tl.ID, &tl.StudioID, &tl.Name, &tl.URL, &tl.Clicks, &tl.CreatedAt, &tl.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan trigger link: %w", err)
		}
		out = append(out, tl)
	}
	return out, rows.Err()
}

func (r *Repo) CreateTriggerLink(ctx context.Context, tl *TriggerLink) error {
	row := r.pool.QueryRow(ctx, `
		INSERT INTO trigger_links (studio_id, name, url)
		VALUES ($1, $2, $3)
		RETURNING id, created_at, updated_at
	`, tl.StudioID, tl.Name, tl.URL)
	return row.Scan(&tl.ID, &tl.CreatedAt, &tl.UpdatedAt)
}

func (r *Repo) UpdateTriggerLink(ctx context.Context, tl *TriggerLink) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE trigger_links
		SET name = $3, url = $4, updated_at = now()
		WHERE studio_id = $1 AND id = $2
	`, tl.StudioID, tl.ID, tl.Name, tl.URL)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repo) DeleteTriggerLink(ctx context.Context, studioID, id uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM trigger_links
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repo) GetTriggerLinkByID(ctx context.Context, id uuid.UUID) (*TriggerLink, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, studio_id, name, url, created_at, updated_at
		FROM trigger_links
		WHERE id = $1
	`, id)
	var tl TriggerLink
	if err := row.Scan(&tl.ID, &tl.StudioID, &tl.Name, &tl.URL, &tl.CreatedAt, &tl.UpdatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &tl, nil
}

func (r *Repo) RecordTriggerLinkClick(ctx context.Context, linkID uuid.UUID, leadID *uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO trigger_link_clicks (link_id, lead_id)
		VALUES ($1, $2)
	`, linkID, leadID)
	return err
}

// ============================================================
// outbound_jobs / pending automated actions
// ============================================================

type PendingJobInfo struct {
	ID                 int64        `json:"id"`
	StudioID           uuid.UUID    `json:"studioId"`
	ConversationID     uuid.UUID    `json:"conversationId"`
	ContactDisplayName string       `json:"contactDisplayName"`
	ContactValue       string       `json:"contactValue"`
	ChannelKind        string       `json:"channelKind"`
	Body               string       `json:"body"`
	Attachments        []Attachment `json:"attachments"`
	ScheduledFor       time.Time    `json:"scheduledFor"`
	Attempts           int          `json:"attempts"`
	Status             string       `json:"status"`
	LastError          string       `json:"lastError"`
}

// ListPendingJobs returns a studio's queued Manual Actions jobs plus any that
// were blocked (status='dead') in the last 7 days — e.g. by the WhatsApp
// daily message limit — so a blocked send stays visible with its failure
// reason instead of silently vanishing from the panel. Admins can retry a
// blocked job via SetJobScheduledForNow/UpdateJob, both of which accept
// status='dead' for exactly this reason.
func (r *Repo) ListPendingJobs(ctx context.Context, studioID uuid.UUID) ([]PendingJobInfo, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT o.id, o.studio_id, o.conversation_id, ci.display_name, ci.value, ch.kind,
		       o.body, o.attachments, o.scheduled_for, o.attempts, o.status, o.last_error
		FROM outbound_jobs o
		JOIN conversations c ON c.id = o.conversation_id
		JOIN channel_accounts ch ON ch.id = c.channel_account_id
		JOIN contact_identities ci ON ci.id = c.contact_identity_id
		WHERE o.studio_id = $1
		  AND (o.status = 'pending' OR (o.status = 'dead' AND o.created_at >= now() - INTERVAL '7 days'))
		ORDER BY
		  CASE WHEN o.status = 'pending' THEN 0 ELSE 1 END,
		  CASE WHEN o.status = 'pending' THEN o.scheduled_for END ASC,
		  o.created_at DESC
	`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list pending jobs: %w", err)
	}
	defer rows.Close()

	out := make([]PendingJobInfo, 0)
	for rows.Next() {
		var ji PendingJobInfo
		var atts []byte
		if err := rows.Scan(&ji.ID, &ji.StudioID, &ji.ConversationID, &ji.ContactDisplayName,
			&ji.ContactValue, &ji.ChannelKind, &ji.Body, &atts, &ji.ScheduledFor,
			&ji.Attempts, &ji.Status, &ji.LastError); err != nil {
			return nil, fmt.Errorf("scan pending job: %w", err)
		}
		if len(atts) > 0 {
			_ = json.Unmarshal(atts, &ji.Attachments)
		}
		out = append(out, ji)
	}
	return out, rows.Err()
}

// CancelPendingJobsForConversation deletes every still-pending outbound job
// for a conversation (e.g. queued autocontact follow-ups) so a lead who has
// opted out doesn't receive any further scheduled messages. Returns the
// number of jobs removed.
//
// Excludes a job ClaimOutboundBatch has already picked up: claiming bumps
// next_attempt_at to ~1 minute out (see that function) without changing
// status, so a job mid-send is still 'pending' in this table. Deleting its
// row out from under the in-flight worker doesn't stop the send — the
// dispatch goroutine already has it in memory and sends regardless — it just
// makes MarkOutboundSent's later UPDATE silently affect 0 rows, leaving a
// real sent message with no outbound_jobs row to show for it (see the
// 2026-11 BFT Jalan Ampang orphaned-escalation-message investigation). The
// next_attempt_at <= now() filter leaves genuinely-still-queued jobs
// cancellable while skipping ones currently being sent.
func (r *Repo) CancelPendingJobsForConversation(ctx context.Context, studioID, conversationID uuid.UUID) (int, error) {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM outbound_jobs
		WHERE studio_id = $1 AND conversation_id = $2 AND status = 'pending' AND next_attempt_at <= now()
	`, studioID, conversationID)
	if err != nil {
		return 0, fmt.Errorf("cancel pending jobs: %w", err)
	}
	return int(tag.RowsAffected()), nil
}

// CancelPendingAutomatedJobsForConversation deletes every still-pending automated/AI/Manual-
// Actions job for a conversation, but never a studio_user-sourced one — so a staff member's
// manual reply cancels any stale follow-up/nudge without touching their own just-enqueued
// reply. Returns the number of jobs removed.
//
// See CancelPendingJobsForConversation's doc comment for why next_attempt_at
// <= now() is required: without it, this can delete a job a worker already
// claimed and is actively sending, orphaning the resulting message.
func (r *Repo) CancelPendingAutomatedJobsForConversation(ctx context.Context, studioID, conversationID uuid.UUID) (int, error) {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM outbound_jobs
		WHERE studio_id = $1 AND conversation_id = $2 AND status = 'pending' AND next_attempt_at <= now()
		  AND source_kind IN ('automation', 'ai')
	`, studioID, conversationID)
	if err != nil {
		return 0, fmt.Errorf("cancel pending automated jobs: %w", err)
	}
	return int(tag.RowsAffected()), nil
}

// CancelPendingAIJobsForConversation deletes every still-queued (not yet
// claimed by a worker — see CancelPendingJobsForConversation) AI-sourced job
// for a conversation. Called when a staff member turns AI auto-reply off for
// a single conversation, so a reply already queued moments before the toggle
// doesn't still go out. Returns the number of jobs removed.
func (r *Repo) CancelPendingAIJobsForConversation(ctx context.Context, studioID, conversationID uuid.UUID) (int, error) {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM outbound_jobs
		WHERE studio_id = $1 AND conversation_id = $2 AND status = 'pending' AND next_attempt_at <= now()
		  AND source_kind = 'ai'
	`, studioID, conversationID)
	if err != nil {
		return 0, fmt.Errorf("cancel pending ai jobs: %w", err)
	}
	return int(tag.RowsAffected()), nil
}

// CancelPendingJobsForLead deletes every still-pending outbound job across
// ALL of a lead's conversations (a lead may have more than one channel).
// Used when Do Not Disturb is turned on. Returns the number of jobs removed.
func (r *Repo) CancelPendingJobsForLead(ctx context.Context, studioID, leadID uuid.UUID) (int, error) {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM outbound_jobs o
		USING conversations c
		WHERE o.conversation_id = c.id
		  AND o.studio_id = $1 AND c.lead_id = $2 AND o.status = 'pending'
	`, studioID, leadID)
	if err != nil {
		return 0, fmt.Errorf("cancel pending jobs for lead: %w", err)
	}
	return int(tag.RowsAffected()), nil
}

// CancelPendingFollowupJobsForLead deletes only the pending no-reply
// follow-up jobs for a lead (SourceRef "lead:<id>:followup:*") — scoped
// narrowly so it doesn't touch unrelated staff-scheduled messages from the
// Inbox's Manual Actions tab. Called when the lead sends any genuine reply,
// since a reply means the "no reply" cascade no longer applies.
func (r *Repo) CancelPendingFollowupJobsForLead(ctx context.Context, studioID, leadID uuid.UUID) (int, error) {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM outbound_jobs
		WHERE studio_id = $1 AND status = 'pending' AND source_ref LIKE $2
	`, studioID, "lead:"+leadID.String()+":followup:%")
	if err != nil {
		return 0, fmt.Errorf("cancel pending followup jobs: %w", err)
	}
	return int(tag.RowsAffected()), nil
}

// ListFollowupSteps returns a studio's configured no-reply follow-up steps,
// ordered. An empty result means follow-ups are off for that studio.
// ColdLead is a conversation that has gone dead — a candidate for the
// Pipeline's cold-lead re-engagement action. Keyed on ConversationID (always
// present) rather than lead ID, because a WhatsApp Web connect backfills
// historical chats as conversations/messages without ever creating a lead
// for them (a deliberate "no-phantom-leads" import contract — see
// HandleInboundWAWebBackfill) — LeadID is nil for those. Reason is
// "never_replied" (sent at least one message, zero replies back, ever) or
// "stalled" (they did reply at some point, but the whole conversation —
// either direction — has had no activity in over a week and they still
// haven't converted).
type ColdLead struct {
	ConversationID  uuid.UUID  `json:"conversationId"`
	LeadID          *uuid.UUID `json:"leadId"`
	Name            string     `json:"name"`
	Phone           string     `json:"phone"`
	Status          string     `json:"status"`
	ContactAttempts int        `json:"contactAttempts"`
	LastContactedAt *time.Time `json:"lastContactedAt"`
	LastMessageAt   *time.Time `json:"lastMessageAt"`
	Reason          string     `json:"reason"`
}

// ListColdLeads finds conversations that have effectively gone dead — two
// cases, both excluding members and leads explicitly marked dropped (those
// aren't "cold", they're resolved), and both requiring at least one
// outbound message (someone from the studio's side — automation, AI, a
// manual reply, or history from before this platform was connected —
// actually reached out; a conversation with only inbound messages was never
// "contacted" in the first place):
//
//  1. never_replied: never received a single inbound message. Only flagged
//     after cold_never_replied_days of silence, since a fresh lead is often
//     still mid the automated follow-up cascade (see autocontact_worker).
//  2. stalled: replied at some point, so it's a real conversation, but
//     neither side has sent anything in over cold_stalled_days and they
//     still haven't converted — the thread went quiet before they booked a
//     trial or became a member.
//
// Includes conversations with no lead at all (backfilled WhatsApp Web
// history — see the ColdLead doc comment) alongside lead-linked ones, so a
// studio's pre-existing chat history is covered by the same re-engagement
// flow as leads created through this platform.
//
// Reads the persisted cold_reason column (written by the periodic
// ColdLeadScanner, see cold_scanner.go) instead of recomputing this live on
// every call — cheap regardless of conversation volume, at the cost of
// results lagging the scanner's own interval.
func (r *Repo) ListColdLeads(ctx context.Context, studioID uuid.UUID) ([]ColdLead, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT c.id, l.id, COALESCE(l.name, ci.display_name, ''),
		       COALESCE(NULLIF(l.phone, ''), split_part(ci.value, '@', 1), ''),
		       COALESCE(l.status, ''), COALESCE(l.contact_attempts, 0), l.last_contacted_at,
		       c.last_message_at, c.cold_reason
		FROM conversations c
		JOIN contact_identities ci ON ci.id = c.contact_identity_id
		LEFT JOIN leads l ON l.id = c.lead_id
		WHERE c.studio_id = $1
		  AND c.cold_reason IS NOT NULL
		ORDER BY c.last_message_at ASC NULLS LAST
	`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list cold leads: %w", err)
	}
	defer rows.Close()
	out := make([]ColdLead, 0)
	for rows.Next() {
		var c ColdLead
		var leadID *uuid.UUID
		if err := rows.Scan(&c.ConversationID, &leadID, &c.Name, &c.Phone, &c.Status, &c.ContactAttempts, &c.LastContactedAt, &c.LastMessageAt, &c.Reason); err != nil {
			return nil, fmt.Errorf("scan cold lead: %w", err)
		}
		c.LeadID = leadID
		out = append(out, c)
	}
	return out, rows.Err()
}

// GetColdLeadThresholds returns the studio's configured never-replied and
// stalled day counts, used by both ListColdLeads' old live-query logic
// (retired) and the ColdLeadScanner's periodic recompute.
func (r *Repo) GetColdLeadThresholds(ctx context.Context, studioID uuid.UUID) (neverRepliedDays, stalledDays int, err error) {
	err = r.pool.QueryRow(ctx, `
		SELECT cold_never_replied_days, cold_stalled_days FROM studios WHERE id = $1
	`, studioID).Scan(&neverRepliedDays, &stalledDays)
	if err != nil {
		return 0, 0, fmt.Errorf("get cold lead thresholds: %w", err)
	}
	return neverRepliedDays, stalledDays, nil
}

func (r *Repo) SetColdLeadThresholds(ctx context.Context, studioID uuid.UUID, neverRepliedDays, stalledDays int) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE studios SET cold_never_replied_days = $2, cold_stalled_days = $3, updated_at = now() WHERE id = $1
	`, studioID, neverRepliedDays, stalledDays)
	if err != nil {
		return fmt.Errorf("set cold lead thresholds: %w", err)
	}
	return nil
}

// ListStudioIDs returns every studio ID, for the ColdLeadScanner to iterate.
func (r *Repo) ListStudioIDs(ctx context.Context) ([]uuid.UUID, error) {
	rows, err := r.pool.Query(ctx, `SELECT id FROM studios`)
	if err != nil {
		return nil, fmt.Errorf("list studio ids: %w", err)
	}
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, fmt.Errorf("scan studio id: %w", err)
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// RecomputeColdLeads is the ColdLeadScanner's per-studio tick: it re-derives
// which conversations currently qualify as cold under this studio's own
// thresholds and persists that onto conversations.cold_reason — setting it
// for newly-qualifying conversations (preserving cold_detected_at for ones
// that were already cold) and clearing it for ones that no longer qualify
// (member/dropped now, or the contact replied, or a re-engage/move already
// cleared it and it hasn't gone stale again).
func (r *Repo) RecomputeColdLeads(ctx context.Context, studioID uuid.UUID, neverRepliedDays, stalledDays int) error {
	rows, err := r.pool.Query(ctx, `
		SELECT c.id,
		       CASE WHEN NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'inbound')
		            THEN 'never_replied' ELSE 'stalled' END AS reason
		FROM conversations c
		LEFT JOIN leads l ON l.id = c.lead_id
		WHERE c.studio_id = $1
		  AND (l.status IS NULL OR l.status NOT IN ('member', 'dropped'))
		  AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'outbound')
		  AND (
		    (NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'inbound')
		      AND (l.last_contacted_at IS NULL OR l.last_contacted_at < now() - make_interval(days => $2))
		      AND c.last_message_at < now() - make_interval(days => $2))
		    OR
		    (EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'inbound')
		      AND c.last_message_at < now() - make_interval(days => $3))
		  )
	`, studioID, neverRepliedDays, stalledDays)
	if err != nil {
		return fmt.Errorf("recompute cold leads: find qualifying: %w", err)
	}
	var ids []uuid.UUID
	var reasons []string
	for rows.Next() {
		var id uuid.UUID
		var reason string
		if err := rows.Scan(&id, &reason); err != nil {
			rows.Close()
			return fmt.Errorf("recompute cold leads: scan qualifying: %w", err)
		}
		ids = append(ids, id)
		reasons = append(reasons, reason)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("recompute cold leads: iterate qualifying: %w", err)
	}
	rows.Close()

	// pgx's default type map can't encode a []uuid.UUID slice directly as a
	// uuid[] array parameter (confirmed in production: "unable to encode
	// []uuid.UUID{...}") — converting to []string first sidesteps it, since
	// string-slice-to-text[]/uuid[] encoding is always supported.
	idStrs := make([]string, len(ids))
	for i, id := range ids {
		idStrs[i] = id.String()
	}

	if len(ids) > 0 {
		if _, err := r.pool.Exec(ctx, `
			UPDATE conversations c
			SET cold_reason = data.reason,
			    cold_detected_at = COALESCE(c.cold_detected_at, now())
			FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::text[]) AS reason) data
			WHERE c.id = data.id
		`, idStrs, reasons); err != nil {
			return fmt.Errorf("recompute cold leads: set cold: %w", err)
		}
	}

	if _, err := r.pool.Exec(ctx, `
		UPDATE conversations
		SET cold_reason = NULL, cold_detected_at = NULL
		WHERE studio_id = $1 AND cold_reason IS NOT NULL AND NOT (id = ANY($2::uuid[]))
	`, studioID, idStrs); err != nil {
		return fmt.Errorf("recompute cold leads: clear stale: %w", err)
	}
	return nil
}

// ClearColdStatus removes a single conversation's cold flag immediately —
// used by re-engage and the Pipeline's cold-column drag-and-drop so the
// change is reflected right away instead of waiting for the scanner's next
// tick to notice the lead responded/moved.
func (r *Repo) ClearColdStatus(ctx context.Context, studioID, conversationID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE conversations SET cold_reason = NULL, cold_detected_at = NULL
		WHERE id = $2 AND studio_id = $1
	`, studioID, conversationID)
	if err != nil {
		return fmt.Errorf("clear cold status: %w", err)
	}
	return nil
}

// ColdLeadContext is what re-engaging a single cold conversation needs: the
// contact's own name/status (from the lead if one exists, else the
// WhatsApp contact identity), the studio's name/greeting template, and
// which conversation to send into.
type ColdLeadContext struct {
	LeadID         *uuid.UUID
	ContactName    string
	LeadStatus     string
	ConversationID uuid.UUID
	StudioName     string
	StudioGreeting string
}

// FindOrCreateLeadForBroadcast resolves (or creates) a real leads row for a
// broadcast recipient. Broadcast contacts previously lived entirely outside
// the leads pipeline (see broadcast_contacts' own migration comment: "not
// leads — no pipeline/campaign entanglement") — every recipient a broadcast
// actually messages should be a trackable, AI-reachable lead like any other
// outreach target, not an invisible side-channel send. Matches an existing
// lead by cleaned phone digits (WhatsApp/SMS) or by email (email channel)
// before creating a new one, so re-running a broadcast against the same
// contact list never creates duplicate leads. Mirrors
// CreateLeadFromColdConversation's campaign/fitness-plan attribution
// (active campaign → any campaign → give up if the studio has none at all).
func (r *Repo) FindOrCreateLeadForBroadcast(ctx context.Context, studioID uuid.UUID, isEmail bool, contactValue, displayName string) (uuid.UUID, error) {
	var leadID uuid.UUID
	if isEmail {
		email := strings.ToLower(strings.TrimSpace(contactValue))
		_ = r.pool.QueryRow(ctx, `
			SELECT id FROM leads WHERE studio_id = $1 AND lower(email) = $2 AND email != '' LIMIT 1
		`, studioID, email).Scan(&leadID)
	} else {
		cleanPhone := nonDigit.ReplaceAllString(contactValue, "")
		_ = r.pool.QueryRow(ctx, `
			SELECT id FROM leads WHERE studio_id = $1 AND regexp_replace(phone, '\D', '', 'g') = $2 AND phone != '' LIMIT 1
		`, studioID, cleanPhone).Scan(&leadID)
	}
	if leadID != uuid.Nil {
		return leadID, nil
	}

	var campaignID uuid.UUID
	var fitnessPlans []string
	err := r.pool.QueryRow(ctx, `
		SELECT id, fitness_plans FROM campaigns
		WHERE studio_id = $1 AND active = true
		ORDER BY created_at DESC LIMIT 1
	`, studioID).Scan(&campaignID, &fitnessPlans)
	if err != nil {
		_ = r.pool.QueryRow(ctx, `
			SELECT id, fitness_plans FROM campaigns WHERE studio_id = $1 LIMIT 1
		`, studioID).Scan(&campaignID, &fitnessPlans)
	}
	if campaignID == uuid.Nil {
		return uuid.Nil, fmt.Errorf("studio has no campaign to attribute a new lead to")
	}
	defaultPlan := "Trial Class"
	if len(fitnessPlans) > 0 {
		defaultPlan = fitnessPlans[0]
	}

	leadName := strings.TrimSpace(displayName)
	var phone, email string
	if isEmail {
		email = strings.ToLower(strings.TrimSpace(contactValue))
		if leadName == "" {
			leadName = email
		}
	} else {
		phone = nonDigit.ReplaceAllString(contactValue, "")
		if leadName == "" {
			leadName = phone
		}
	}

	leadID = uuid.New()
	if _, err := r.pool.Exec(ctx, `
		INSERT INTO leads (id, studio_id, campaign_id, name, first_name, last_name,
		                   email, phone, fitness_plan, status, source,
		                   auto_contact_stage, created_at, updated_at)
		VALUES ($1,$2,$3,$4,$5,'',$6,$7,$8,'contacted','broadcast','awaiting_interest',now(),now())
	`, leadID, studioID, campaignID, leadName, leadName, email, phone, defaultPlan); err != nil {
		return uuid.Nil, fmt.Errorf("create lead from broadcast recipient: %w", err)
	}
	return leadID, nil
}

// CreateLeadFromColdConversation mints a real lead for a conversation that
// doesn't have one yet — backfilled WhatsApp Web history is deliberately
// imported without a lead (see HandleInboundWAWebBackfill's no-phantom-leads
// contract), so it never shows up anywhere in the Pipeline/Leads views. That
// changes the moment a studio admin actively re-engages the contact: it's no
// longer passive history, it's a real outreach target, so it needs a real
// lead to be trackable like any other one. Mirrors the exact campaign-
// attribution fallback HandleInboundWAWeb's own lead auto-create uses
// (active campaign → any campaign → give up if the studio has none at all).
func (r *Repo) CreateLeadFromColdConversation(ctx context.Context, studioID, conversationID uuid.UUID) (uuid.UUID, error) {
	var contactName, contactValue string
	if err := r.pool.QueryRow(ctx, `
		SELECT COALESCE(ci.display_name, ''), ci.value
		FROM conversations c
		JOIN contact_identities ci ON ci.id = c.contact_identity_id
		WHERE c.id = $1 AND c.studio_id = $2
	`, conversationID, studioID).Scan(&contactName, &contactValue); err != nil {
		return uuid.Nil, fmt.Errorf("load contact for cold conversation: %w", err)
	}
	cleanPhone := nonDigit.ReplaceAllString(contactValue, "")

	var campaignID uuid.UUID
	var fitnessPlans []string
	err := r.pool.QueryRow(ctx, `
		SELECT id, fitness_plans FROM campaigns
		WHERE studio_id = $1 AND active = true
		ORDER BY created_at DESC LIMIT 1
	`, studioID).Scan(&campaignID, &fitnessPlans)
	if err != nil {
		_ = r.pool.QueryRow(ctx, `
			SELECT id, fitness_plans FROM campaigns WHERE studio_id = $1 LIMIT 1
		`, studioID).Scan(&campaignID, &fitnessPlans)
	}
	if campaignID == uuid.Nil {
		return uuid.Nil, fmt.Errorf("studio has no campaign to attribute a new lead to")
	}
	defaultPlan := "Trial Class"
	if len(fitnessPlans) > 0 {
		defaultPlan = fitnessPlans[0]
	}

	// Blank rather than phone digits — otherwise it leaks into outbound
	// {{lead_name}} substitution (see renderGreeting).
	leadName := contactName
	leadID := uuid.New()
	if _, err := r.pool.Exec(ctx, `
		INSERT INTO leads (id, studio_id, campaign_id, name, first_name, last_name,
		                   email, phone, fitness_plan, status, source,
		                   auto_contact_stage, created_at, updated_at)
		VALUES ($1,$2,$3,$4,$5,'', '',$6,$7,'contacted','whatsapp_web','awaiting_interest',now(),now())
	`, leadID, studioID, campaignID, leadName, leadName, cleanPhone, defaultPlan); err != nil {
		return uuid.Nil, fmt.Errorf("create lead from cold conversation: %w", err)
	}
	if _, err := r.pool.Exec(ctx, `UPDATE conversations SET lead_id = $2, updated_at = now() WHERE id = $1`, conversationID, leadID); err != nil {
		return uuid.Nil, fmt.Errorf("link conversation to new lead: %w", err)
	}
	if _, err := r.pool.Exec(ctx, `UPDATE contact_identities SET lead_id = $2 WHERE value = $1`, contactValue, leadID); err != nil {
		slog.Warn("re-engage: failed to link contact identity to new lead", "err", err, "lead_id", leadID)
	}
	return leadID, nil
}

// GetColdLeadContext loads what ReEngageColdLeads needs for one
// conversation, or ErrNotFound if it doesn't belong to this studio.
func (r *Repo) GetColdLeadContext(ctx context.Context, studioID, conversationID uuid.UUID) (*ColdLeadContext, error) {
	var c ColdLeadContext
	var leadID *uuid.UUID
	err := r.pool.QueryRow(ctx, `
		SELECT c.lead_id, COALESCE(l.name, ci.display_name, ''), COALESCE(l.status, ''), s.name, s.greeting_message
		FROM conversations c
		JOIN studios s ON s.id = c.studio_id
		JOIN contact_identities ci ON ci.id = c.contact_identity_id
		LEFT JOIN leads l ON l.id = c.lead_id
		WHERE c.studio_id = $1 AND c.id = $2
	`, studioID, conversationID).Scan(&leadID, &c.ContactName, &c.LeadStatus, &c.StudioName, &c.StudioGreeting)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, fmt.Errorf("get cold lead context: %w", err)
	}
	c.LeadID = leadID
	c.ConversationID = conversationID
	return &c, nil
}

// GetReengagePrefs returns a studio's last-used re-engage customization, or
// a zero value if they've never customized it.
func (r *Repo) GetReengagePrefs(ctx context.Context, studioID uuid.UUID) (ReengagePrefs, error) {
	var p ReengagePrefs
	err := r.pool.QueryRow(ctx, `
		SELECT message, template_id FROM studio_reengage_prefs WHERE studio_id = $1
	`, studioID).Scan(&p.Message, &p.TemplateID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ReengagePrefs{}, nil
		}
		return ReengagePrefs{}, fmt.Errorf("get reengage prefs: %w", err)
	}
	return p, nil
}

// UpsertReengagePrefs records what an admin just used for Re-engage.
func (r *Repo) UpsertReengagePrefs(ctx context.Context, studioID uuid.UUID, message string, templateID *uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO studio_reengage_prefs (studio_id, message, template_id, updated_at)
		VALUES ($1, $2, $3, now())
		ON CONFLICT (studio_id) DO UPDATE
		SET message = $2, template_id = $3, updated_at = now()
	`, studioID, message, templateID)
	if err != nil {
		return fmt.Errorf("upsert reengage prefs: %w", err)
	}
	return nil
}

// SetLeadStatus updates a lead's pipeline status directly — used when a
// studio admin drags a Cold Leads card into another Pipeline column.
// Mirrors the same permissive behavior the normal drag-and-drop already has
// (PATCH /studios/{id}/leads/{leadId}) — no extra validation on which
// transitions are allowed, since admins already rely on manually dragging a
// lead straight to Member for off-platform payments.
func (r *Repo) SetLeadStatus(ctx context.Context, studioID, leadID uuid.UUID, status string) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE leads SET status = $3, updated_at = now() WHERE id = $2 AND studio_id = $1
	`, studioID, leadID, status)
	if err != nil {
		return fmt.Errorf("set lead status: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// MarkLeadContacted mirrors leads.Repo's method of the same name — kept as
// a duplicate here rather than reaching into the leads package, matching
// how the rest of this file already updates leads.* columns via raw SQL
// (see processInboundLeadAutomation) instead of importing leads.Repo.
func (r *Repo) MarkLeadContacted(ctx context.Context, leadID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE leads
		SET contact_attempts = contact_attempts + 1,
			last_contacted_at = now(),
			status = 'contacted',
			auto_contact_stage = 'awaiting_interest',
			updated_at = now()
		WHERE id = $1
	`, leadID)
	if err != nil {
		return fmt.Errorf("mark lead contacted: %w", err)
	}
	return nil
}

func (r *Repo) ListFollowupSteps(ctx context.Context, studioID uuid.UUID) ([]FollowupStep, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, step_order, delay_minutes, message_template, template_id
		FROM studio_followup_steps
		WHERE studio_id = $1
		ORDER BY step_order
	`, studioID)
	if err != nil {
		return nil, fmt.Errorf("list followup steps: %w", err)
	}
	defer rows.Close()
	steps := make([]FollowupStep, 0)
	for rows.Next() {
		var s FollowupStep
		var messageTemplate *string
		if err := rows.Scan(&s.ID, &s.StepOrder, &s.DelayMinutes, &messageTemplate, &s.TemplateID); err != nil {
			return nil, fmt.Errorf("scan followup step: %w", err)
		}
		if messageTemplate != nil {
			s.MessageTemplate = *messageTemplate
		}
		steps = append(steps, s)
	}
	return steps, rows.Err()
}

// ReplaceFollowupSteps atomically replaces a studio's entire follow-up step
// list with the given ordered set — the admin UI edits the whole cascade as
// one list, so there's no need for per-row create/update/delete identity.
func (r *Repo) ReplaceFollowupSteps(ctx context.Context, studioID uuid.UUID, steps []FollowupStep) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `DELETE FROM studio_followup_steps WHERE studio_id = $1`, studioID); err != nil {
		return fmt.Errorf("clear followup steps: %w", err)
	}
	for i, s := range steps {
		if _, err := tx.Exec(ctx, `
			INSERT INTO studio_followup_steps (studio_id, step_order, delay_minutes, message_template, template_id)
			VALUES ($1, $2, $3, $4, $5)
		`, studioID, i+1, s.DelayMinutes, nullIfEmpty(s.MessageTemplate), s.TemplateID); err != nil {
			return fmt.Errorf("insert followup step: %w", err)
		}
	}
	return tx.Commit(ctx)
}

func (r *Repo) DeleteJob(ctx context.Context, studioID uuid.UUID, id int64) error {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM outbound_jobs
		WHERE studio_id = $1 AND id = $2
	`, studioID, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// UpdateJob edits a Manual Actions job. Also accepts status='dead' (e.g. a
// job blocked by the WhatsApp daily limit) and revives it back to 'pending'
// with a cleared last_error — editing and saving is how staff retry a
// blocked job, rather than it staying stuck forever.
func (r *Repo) UpdateJob(ctx context.Context, studioID uuid.UUID, id int64, body string, scheduledFor time.Time, attachments []Attachment) error {
	attsBytes, _ := json.Marshal(attachments)
	atts := string(attsBytes)
	tag, err := r.pool.Exec(ctx, `
		UPDATE outbound_jobs
		SET body = $3, scheduled_for = $4, next_attempt_at = $4, attachments = $5,
		    status = 'pending', last_error = ''
		WHERE studio_id = $1 AND id = $2 AND status IN ('pending', 'dead')
	`, studioID, id, body, scheduledFor, atts)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// SetJobScheduledForNow is "Send Now" in the Manual Actions panel. Also
// accepts status='dead' so a job blocked by the WhatsApp daily limit can be
// retried immediately (e.g. after the studio raised its limit) instead of
// only being retriable by editing it.
func (r *Repo) SetJobScheduledForNow(ctx context.Context, studioID uuid.UUID, id int64) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE outbound_jobs
		SET scheduled_for = now(), next_attempt_at = now(), status = 'pending', last_error = ''
		WHERE studio_id = $1 AND id = $2 AND status IN ('pending', 'dead')
	`, studioID, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// RetryAllBlockedJobs re-queues every currently-blocked ('dead') job for a
// studio in one statement — the bulk form of SetJobScheduledForNow, for the
// Inbox's "Retry All" action. Scoped to studio_id like every other job
// mutation here. Returns how many jobs were re-queued; a job that's still
// over the studio's WhatsApp daily cap will simply go 'dead' again on its
// next attempt, same as a single manual retry would.
func (r *Repo) RetryAllBlockedJobs(ctx context.Context, studioID uuid.UUID) (int, error) {
	tag, err := r.pool.Exec(ctx, `
		UPDATE outbound_jobs
		SET scheduled_for = now(), next_attempt_at = now(), status = 'pending', last_error = ''
		WHERE studio_id = $1 AND status = 'dead'
	`, studioID)
	if err != nil {
		return 0, err
	}
	return int(tag.RowsAffected()), nil
}

func (r *Repo) GetStudioMetaAppSecret(ctx context.Context, studioID uuid.UUID) (string, error) {
	var secret string
	err := r.pool.QueryRow(ctx, `
		SELECT meta_app_secret FROM studios WHERE id = $1
	`, studioID).Scan(&secret)
	if err != nil {
		return "", err
	}
	return secret, nil
}

// GetWhatsAppSendSpacing returns how many seconds must elapse between
// consecutive WhatsApp sends on the same channel for this studio (used by
// the outbound worker's pacing to avoid bulk sends looking like spam).
func (r *Repo) GetWhatsAppSendSpacing(ctx context.Context, studioID uuid.UUID) (int, error) {
	var seconds int
	err := r.pool.QueryRow(ctx, `
		SELECT whatsapp_send_spacing_seconds FROM studios WHERE id = $1
	`, studioID).Scan(&seconds)
	if err != nil {
		return 0, err
	}
	return seconds, nil
}

func (r *Repo) SetWhatsAppSendSpacing(ctx context.Context, studioID uuid.UUID, seconds int) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE studios SET whatsapp_send_spacing_seconds = $2, updated_at = now() WHERE id = $1
	`, studioID, seconds)
	return err
}

// sgtZone is Singapore Standard Time (UTC+8, no DST). The daily WhatsApp
// automated-send cap resets on this fixed boundary regardless of the
// studio's own availability_timezone, per how the cap was scoped.
var sgtZone = time.FixedZone("SGT", 8*60*60)

// sgtDayBounds returns the [start, end) instants of the Singapore-time
// calendar day containing t.
func sgtDayBounds(t time.Time) (start, end time.Time) {
	sgt := t.In(sgtZone)
	start = time.Date(sgt.Year(), sgt.Month(), sgt.Day(), 0, 0, 0, 0, sgtZone)
	return start, start.Add(24 * time.Hour)
}

// GetWhatsAppDailyMessageLimit returns the max number of automation/AI-sourced
// WhatsApp messages this studio may send per Singapore-time day. 0 means
// unlimited. Manual agent replies (source_kind = studio_user) never count
// against this and are never blocked by it.
func (r *Repo) GetWhatsAppDailyMessageLimit(ctx context.Context, studioID uuid.UUID) (int, error) {
	var limit int
	err := r.pool.QueryRow(ctx, `
		SELECT whatsapp_daily_message_limit FROM studios WHERE id = $1
	`, studioID).Scan(&limit)
	if err != nil {
		return 0, err
	}
	return limit, nil
}

func (r *Repo) SetWhatsAppDailyMessageLimit(ctx context.Context, studioID uuid.UUID, limit int) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE studios SET whatsapp_daily_message_limit = $2, updated_at = now() WHERE id = $1
	`, studioID, limit)
	return err
}

// GetGlofoxFirstSessionSetting returns whether the Glofox first-session
// automation is switched on for this studio, and when it was switched on.
func (r *Repo) GetGlofoxFirstSessionSetting(ctx context.Context, studioID uuid.UUID) (bool, *time.Time, error) {
	var enabled bool
	var enabledAt *time.Time
	err := r.pool.QueryRow(ctx, `
		SELECT glofox_first_session_enabled, glofox_first_session_enabled_at FROM studios WHERE id = $1
	`, studioID).Scan(&enabled, &enabledAt)
	if err != nil {
		return false, nil, err
	}
	return enabled, enabledAt, nil
}

// SetGlofoxFirstSessionEnabled flips the switch. enabled_at is stamped only
// on an off→on transition (re-saving "on" keeps the original time) and
// cleared when turned off, so turning it back on never re-covers old sessions.
func (r *Repo) SetGlofoxFirstSessionEnabled(ctx context.Context, studioID uuid.UUID, enabled bool) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE studios SET
			glofox_first_session_enabled_at = CASE
				WHEN $2 AND NOT glofox_first_session_enabled THEN now()
				WHEN NOT $2 THEN NULL
				ELSE glofox_first_session_enabled_at
			END,
			glofox_first_session_enabled = $2,
			updated_at = now()
		WHERE id = $1
	`, studioID, enabled)
	return err
}

// CountAutomatedWhatsAppSentToday counts automation/AI-sourced WhatsApp
// messages this studio has already sent since the start of the current
// Singapore-time day, across both WhatsApp channel kinds (Meta Cloud API and
// WhatsApp Web).
func (r *Repo) CountAutomatedWhatsAppSentToday(ctx context.Context, studioID uuid.UUID) (int, error) {
	start, end := sgtDayBounds(time.Now())
	var count int
	err := r.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM outbound_jobs o
		JOIN conversations c ON c.id = o.conversation_id
		JOIN channel_accounts ch ON ch.id = c.channel_account_id
		WHERE o.studio_id = $1
		  AND o.status = 'sent'
		  AND o.source_kind IN ('automation', 'ai')
		  AND ch.kind IN ('whatsapp_meta', 'whatsapp_web')
		  AND o.sent_at >= $2
		  AND o.sent_at < $3
	`, studioID, start, end).Scan(&count)
	if err != nil {
		return 0, err
	}
	return count, nil
}

// CountPendingAutomatedWhatsApp counts automation/AI-sourced WhatsApp jobs that are
// queued but not yet sent. They will consume today's daily allowance as soon as they go
// out, so the broadcast scheduler must treat them as already spent; otherwise, because
// sends are spaced out, it keeps seeing "plenty left" and queues far past the cap.
func (r *Repo) CountPendingAutomatedWhatsApp(ctx context.Context, studioID uuid.UUID) (int, error) {
	var count int
	err := r.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM outbound_jobs o
		JOIN conversations c ON c.id = o.conversation_id
		JOIN channel_accounts ch ON ch.id = c.channel_account_id
		WHERE o.studio_id = $1
		  AND o.status = 'pending'
		  AND o.source_kind IN ('automation', 'ai')
		  AND ch.kind IN ('whatsapp_meta', 'whatsapp_web')
	`, studioID).Scan(&count)
	if err != nil {
		return 0, err
	}
	return count, nil
}

// SubscriptionSummary is a lightweight projection of a lead's most recent
// paid subscription (user_subscriptions row) — enough to tell them what
// they already paid for and when, without re-sending a payment link.
// Deliberately not studios.MemberSubscription: importing internal/studios
// here would cycle, since studios already depends on messaging elsewhere.
// Same raw-SQL-against-a-shared-table convention as GetStripeConfig below.
type SubscriptionSummary struct {
	PlanName   string
	AmountPaid int
	Currency   string
	PaidAt     time.Time
}

// GetLatestSubscriptionForLead returns the lead's most recent
// user_subscriptions row (nil, nil if they have none) — used before
// sending a trial or membership payment link, so an already-paid lead gets
// told what they already have instead of a second checkout link (and a
// second charge).
func (r *Repo) GetLatestSubscriptionForLead(ctx context.Context, leadID uuid.UUID) (*SubscriptionSummary, error) {
	var s SubscriptionSummary
	err := r.pool.QueryRow(ctx, `
		SELECT plan_name, amount_paid, currency, created_at
		FROM user_subscriptions
		WHERE lead_id = $1
		ORDER BY created_at DESC
		LIMIT 1
	`, leadID).Scan(&s.PlanName, &s.AmountPaid, &s.Currency, &s.PaidAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &s, nil
}

// GetStripeConfig also returns the studio's configured currency (ISO 4217,
// e.g. "SGD", "MYR") — trial_amount_sgd/plans.price_sgd hold the amount in
// whatever this is despite their SGD-suffixed names (see
// studios.Studio.StripeCurrency, the Go-side equivalent of this same
// lowercase-for-Stripe-API convention).
func (r *Repo) GetStripeConfig(ctx context.Context, studioID uuid.UUID) (secretKey string, amountSGD int, name string, slug string, currency string, err error) {
	var encKey string
	err = r.pool.QueryRow(ctx, "SELECT stripe_secret_key, trial_amount_sgd, name, slug, currency FROM studios WHERE id = $1", studioID).Scan(&encKey, &amountSGD, &name, &slug, &currency)
	if err != nil {
		return "", 0, "", "", "", err
	}
	if currency == "" {
		currency = "SGD"
	}
	if encKey != "" && r.cipher != nil {
		secretKey, err = r.cipher.Decrypt(encKey)
		if err != nil {
			return "", 0, "", "", "", err
		}
	} else {
		secretKey = encKey
	}
	return
}

// IsTrialPaymentEnabled reports whether SendTrialPaymentLink should collect
// payment for this studio's trial bookings, or skip straight to the
// disabled-payment holding-message path (see studios.Studio.
// TrialPaymentEnabled — mirrored here via direct SQL, not an import, for
// the same reason as GetStripeConfig above).
// IsTrialPlanActive reports whether the studio's designated Trial plan —
// a plan whose name contains "trial" (case-insensitive), same convention
// ListActivePlans uses to exclude it from the membership list below — is
// currently active. There's no separate "collect trial payment" toggle:
// the existing Active/Inactive switch on the Trial plan card in
// Settings → Plans *is* the toggle. No matching plan at all counts as
// inactive — there's nothing to charge for.
//
// Deliberately a "contains trial" match, not an exact "Trial" match: a
// studio can (and does) name this plan something descriptive like "Trial
// Offer: 8 Sessions for $68" rather than the bare word "Trial" — an exact
// match silently treated that as no trial plan existing at all.
func (r *Repo) IsTrialPlanActive(ctx context.Context, studioID uuid.UUID) (bool, error) {
	var active bool
	err := r.pool.QueryRow(ctx, `SELECT is_active FROM plans WHERE studio_id = $1 AND plan_name ILIKE '%trial%' LIMIT 1`, studioID).Scan(&active)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return active, err
}

type Plan struct {
	ID                   uuid.UUID
	StudioID             uuid.UUID
	PlanName             string
	PriceSGD             int
	BillingCycle         string
	BillingInterval      string
	BillingIntervalCount int
	Features             []string
	// PaymentLink is handed directly to the AI reply prompt
	// (ai-reply-flow-llm-design doc §4.4) so the model never has to
	// construct or guess a payment URL.
	PaymentLink string
}

func (r *Repo) ListActivePlans(ctx context.Context, studioID uuid.UUID) ([]Plan, error) {
	cacheKey := "plans:" + studioID.String()
	if v, ok := r.planCache.Get(cacheKey); ok {
		if plans, ok := v.([]Plan); ok {
			return plans, nil
		}
	}

	rows, err := r.pool.Query(ctx, `
		SELECT id, studio_id, plan_name, price_sgd, billing_cycle, billing_interval, billing_interval_count, features, payment_link
		FROM plans
		WHERE studio_id = $1 AND is_active = true AND plan_name NOT ILIKE '%trial%'
		ORDER BY price_sgd ASC
	`, studioID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Plan
	for rows.Next() {
		var p Plan
		if err := rows.Scan(&p.ID, &p.StudioID, &p.PlanName, &p.PriceSGD, &p.BillingCycle, &p.BillingInterval, &p.BillingIntervalCount, &p.Features, &p.PaymentLink); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	r.planCache.Set(cacheKey, out, 5*time.Minute)
	return out, nil
}

// Offer mirrors studios.Offer — the AI reply prompt's offers section
// (ai-reply-flow-llm-design doc §4.4), fed as a structured fact instead
// of the model inferring or retrieving one.
type Offer struct {
	ID          uuid.UUID
	StudioID    uuid.UUID
	Name        string
	Description string
	Terms       string
	PriceSGD    int
}

// ListActiveOffers returns a studio's currently active offers, for the
// AI reply prompt — an inactive offer must never be mentioned to a
// customer, so this (not ListOffers) is what buildPrompt uses.
func (r *Repo) ListActiveOffers(ctx context.Context, studioID uuid.UUID) ([]Offer, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, studio_id, name, description, terms, price_sgd
		FROM offers
		WHERE studio_id = $1 AND is_active = true
		ORDER BY created_at DESC
	`, studioID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Offer
	for rows.Next() {
		var o Offer
		if err := rows.Scan(&o.ID, &o.StudioID, &o.Name, &o.Description, &o.Terms, &o.PriceSGD); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

// RecordAlert inserts a platform_alerts row for a condition a superadmin
// should see (e.g. every provider failed for a customer reply, a provider
// key started failing). studioID may be the zero UUID for a platform-wide
// condition not tied to one studio. Fire-and-forget, same as LogLLMUsage —
// an alerting failure must never block the path that triggered the alert.
func (r *Repo) RecordAlert(ctx context.Context, kind string, detail map[string]any, studioID uuid.UUID) {
	detailJSON, err := json.Marshal(detail)
	if err != nil {
		detailJSON = []byte(`{}`)
	}
	var studioIDArg any
	if studioID != uuid.Nil {
		studioIDArg = studioID
	}
	// string, not []byte — see internal/integrations/llmgateway.Repo.RecordAlert's
	// comment on this exact pgx/jsonb gotcha, found live in this same change.
	_, _ = r.pool.Exec(ctx, `
		INSERT INTO platform_alerts (kind, detail, studio_id)
		VALUES ($1, $2, $3)
	`, kind, string(detailJSON), studioIDArg)
}

