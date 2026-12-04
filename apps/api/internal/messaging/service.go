package messaging

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stripe/stripe-go/v78"
	"github.com/stripe/stripe-go/v78/client"

	"github.com/projectx/api/internal/integrations/localocr"
	"github.com/projectx/api/internal/leads"
	"github.com/projectx/api/internal/messaging/channels"
	"github.com/projectx/api/internal/platform/billing"
	"github.com/projectx/api/internal/platform/mail"
	"github.com/projectx/api/internal/studios"
)

// Service is the messaging use-case layer. Webhooks call HandleInboundWhatsApp,
// the UI calls SendOutbound, and the worker drains the outbound_jobs queue.
type Service struct {
	repo              *Repo
	bus               Bus
	publicFormBaseURL string
	publicAPIBaseURL  string
	// studiosRepo and mailer are only used by EscalateAndNotify's
	// best-effort escalation-alert email — nil-safe (mailer may be nil or
	// disabled; studiosRepo is only needed when an alert is actually sent).
	studiosRepo *studios.Repo
	mailer      *mail.Sender
	frontendURL string
	// ocrClient is the local self-hosted OCR backend (LiteParse +
	// OCRia-nano-1 — see internal/integrations/localocr), run over every
	// inbound image attachment to pull out its text (receipts, screenshots,
	// etc). nil-safe: ocrImageAttachment below is a no-op without it, same
	// as this package's other optional integrations.
	ocrClient *localocr.Client
}

// WithOCRClient wires the local OCR backend into s — see ocrClient.
func (s *Service) WithOCRClient(c *localocr.Client) *Service {
	s.ocrClient = c
	return s
}

func NewService(repo *Repo, bus Bus, publicFormBaseURL, publicAPIBaseURL string, studiosRepo *studios.Repo, mailer *mail.Sender, frontendURL string) *Service {
	return &Service{
		repo: repo, bus: bus, publicFormBaseURL: publicFormBaseURL, publicAPIBaseURL: publicAPIBaseURL,
		studiosRepo: studiosRepo, mailer: mailer, frontendURL: frontendURL,
	}
}

// ============================================================
// Channel CRUD (thin wrappers around repo + future webhook subscription)
// ============================================================

type ConnectMetaInput struct {
	Kind          ChannelKind
	ExternalID    string // IG Account ID or Page ID
	ParentID      string // Optional WABA or App ID
	DisplayHandle string // e.g. "@username" or "Page Name"
	AccessToken   string
}

func (s *Service) ConnectMetaChannel(ctx context.Context, studioID uuid.UUID, in ConnectMetaInput) (*ChannelAccount, error) {
	in.ExternalID = strings.TrimSpace(in.ExternalID)
	in.DisplayHandle = strings.TrimSpace(in.DisplayHandle)
	in.AccessToken = strings.TrimSpace(in.AccessToken)

	if in.ExternalID == "" || in.DisplayHandle == "" || in.AccessToken == "" {
		return nil, errors.New("externalId, displayHandle, and accessToken are required")
	}

	return s.repo.CreateChannel(ctx, CreateChannelInput{
		StudioID:      studioID,
		Kind:          in.Kind,
		BSP:           "meta_direct",
		ExternalID:    in.ExternalID,
		ParentID:      in.ParentID,
		DisplayHandle: in.DisplayHandle,
		AccessToken:   in.AccessToken,
	})
}

type ConnectTwilioInput struct {
	AccountSID  string
	AuthToken   string
	PhoneNumber string
}

func (s *Service) ConnectTwilioChannel(ctx context.Context, studioID uuid.UUID, in ConnectTwilioInput) (*ChannelAccount, error) {
	in.AccountSID = strings.TrimSpace(in.AccountSID)
	in.AuthToken = strings.TrimSpace(in.AuthToken)
	in.PhoneNumber = strings.TrimSpace(in.PhoneNumber)

	if in.AccountSID == "" || in.AuthToken == "" || in.PhoneNumber == "" {
		return nil, errors.New("account SID, auth token, and phone number are required")
	}

	return s.repo.CreateChannel(ctx, CreateChannelInput{
		StudioID:      studioID,
		Kind:          KindSMS,
		BSP:           "twilio",
		ExternalID:    in.PhoneNumber,
		ParentID:      in.AccountSID,
		DisplayHandle: in.PhoneNumber,
		AccessToken:   in.AccountSID + ":" + in.AuthToken,
	})
}

type ConnectTelegramInput struct {
	BotToken string
}

// ConnectTelegramChannel validates the bot token against Telegram's getMe,
// registers our webhook via setWebhook with a freshly generated per-channel
// secret, and stores both the token and that secret (as JSON, see
// channels.TelegramCredentials) encrypted in one column.
func (s *Service) ConnectTelegramChannel(ctx context.Context, studioID uuid.UUID, in ConnectTelegramInput) (*ChannelAccount, error) {
	in.BotToken = strings.TrimSpace(in.BotToken)
	if in.BotToken == "" {
		return nil, errors.New("bot token is required")
	}

	info, err := channels.TelegramGetMe(ctx, nil, in.BotToken)
	if err != nil {
		if errors.Is(err, channels.ErrInvalidCredentials) {
			return nil, errors.New("invalid bot token")
		}
		return nil, fmt.Errorf("verify bot token: %w", err)
	}

	webhookSecret, err := randomHex(32)
	if err != nil {
		return nil, fmt.Errorf("generate webhook secret: %w", err)
	}
	webhookURL := strings.TrimRight(s.publicAPIBaseURL, "/") + "/api/v1/webhooks/telegram/" + fmt.Sprintf("%d", info.ID)

	if err := channels.TelegramSetWebhook(ctx, nil, in.BotToken, webhookURL, webhookSecret); err != nil {
		return nil, fmt.Errorf("register telegram webhook: %w", err)
	}

	creds, err := json.Marshal(channels.TelegramCredentials{
		BotToken:      in.BotToken,
		WebhookSecret: webhookSecret,
	})
	if err != nil {
		return nil, fmt.Errorf("marshal credentials: %w", err)
	}

	displayHandle := info.Username
	if displayHandle != "" {
		displayHandle = "@" + displayHandle
	} else {
		displayHandle = fmt.Sprintf("bot-%d", info.ID)
	}

	return s.repo.CreateChannel(ctx, CreateChannelInput{
		StudioID:      studioID,
		Kind:          KindTelegram,
		BSP:           "telegram",
		ExternalID:    fmt.Sprintf("%d", info.ID),
		DisplayHandle: displayHandle,
		AccessToken:   string(creds),
	})
}

type ConnectLineInput struct {
	ChannelAccessToken string
	ChannelSecret      string
}

// ConnectLineChannel validates the channel access token against LINE's
// GET /v2/bot/info, then stores both it and the channel secret (as JSON, see
// channels.LineCredentials) encrypted in one column. Unlike Telegram, LINE
// has no setWebhook API call — the studio pastes a single shared webhook URL
// into the LINE Developers console themselves (see ConnectLine.tsx).
func (s *Service) ConnectLineChannel(ctx context.Context, studioID uuid.UUID, in ConnectLineInput) (*ChannelAccount, error) {
	in.ChannelAccessToken = strings.TrimSpace(in.ChannelAccessToken)
	in.ChannelSecret = strings.TrimSpace(in.ChannelSecret)
	if in.ChannelAccessToken == "" {
		return nil, errors.New("channel access token is required")
	}
	if in.ChannelSecret == "" {
		return nil, errors.New("channel secret is required")
	}

	info, err := channels.LineGetBotInfo(ctx, nil, in.ChannelAccessToken)
	if err != nil {
		if errors.Is(err, channels.ErrInvalidCredentials) {
			return nil, errors.New("invalid channel access token")
		}
		return nil, fmt.Errorf("verify channel access token: %w", err)
	}

	creds, err := json.Marshal(channels.LineCredentials{
		ChannelAccessToken: in.ChannelAccessToken,
		ChannelSecret:      in.ChannelSecret,
	})
	if err != nil {
		return nil, fmt.Errorf("marshal credentials: %w", err)
	}

	displayHandle := info.DisplayName
	if displayHandle == "" {
		displayHandle = info.BasicID
	}

	return s.repo.CreateChannel(ctx, CreateChannelInput{
		StudioID:      studioID,
		Kind:          KindLine,
		BSP:           "line",
		ExternalID:    info.UserID,
		DisplayHandle: displayHandle,
		AccessToken:   string(creds),
	})
}

type ConnectEmailSMTPInput struct {
	Host     string
	Port     int
	User     string
	Password string
	From     string
}

// ConnectEmailSMTPChannel stores a studio's own outbound-email account.
// Deliberately not the inbox pattern (no incoming email, no conversations,
// no channels.Sender implementation) — an outbound-only credential vault a
// studio connects once, that a future feature reads via
// GetActiveEmailSMTPCredentials. Decoupled from the platform-wide
// password-reset SMTP config in internal/platform/mail. Credentials are
// verified against the real server (AUTH handshake, no message sent) before
// being persisted.
func (s *Service) ConnectEmailSMTPChannel(ctx context.Context, studioID uuid.UUID, in ConnectEmailSMTPInput) (*ChannelAccount, error) {
	in.Host = strings.TrimSpace(in.Host)
	in.User = strings.TrimSpace(in.User)
	in.Password = strings.TrimSpace(in.Password)
	in.From = strings.TrimSpace(in.From)

	creds := channels.SMTPCredentials{
		Host:     in.Host,
		Port:     in.Port,
		User:     in.User,
		Password: in.Password,
		From:     in.From,
	}
	if err := channels.SMTPVerify(ctx, creds); err != nil {
		if errors.Is(err, channels.ErrInvalidCredentials) {
			return nil, errors.New("invalid SMTP credentials")
		}
		return nil, fmt.Errorf("verify smtp credentials: %w", err)
	}

	encoded, err := json.Marshal(creds) // #nosec G117 -- never logged or returned; passed straight into CreateChannel as AccessToken, which r.cipher.Encrypt()s it before the DB write (see repo.go)
	if err != nil {
		return nil, fmt.Errorf("marshal credentials: %w", err)
	}

	return s.repo.CreateChannel(ctx, CreateChannelInput{
		StudioID:      studioID,
		Kind:          KindEmailSMTP,
		BSP:           "smtp",
		ExternalID:    in.User,
		DisplayHandle: in.From,
		AccessToken:   string(encoded),
	})
}

// GetActiveEmailSMTPCredentials returns the studio's connected outbound-email
// credentials, decrypted, for whatever feature needs to send through it.
// Returns ErrNotFound if the studio hasn't connected one.
func (s *Service) GetActiveEmailSMTPCredentials(ctx context.Context, studioID uuid.UUID) (*channels.SMTPCredentials, error) {
	ch, err := s.repo.GetActiveChannelByKind(ctx, studioID, KindEmailSMTP)
	if err != nil {
		return nil, err
	}
	var creds channels.SMTPCredentials
	if err := json.Unmarshal([]byte(ch.AccessToken), &creds); err != nil {
		return nil, fmt.Errorf("unmarshal smtp credentials: %w", err)
	}
	return &creds, nil
}

func (s *Service) ListChannels(ctx context.Context, studioID uuid.UUID) ([]ChannelAccount, error) {
	return s.repo.ListChannels(ctx, studioID)
}

func (s *Service) GetWhatsAppSendSpacing(ctx context.Context, studioID uuid.UUID) (int, error) {
	return s.repo.GetWhatsAppSendSpacing(ctx, studioID)
}

func (s *Service) SetWhatsAppSendSpacing(ctx context.Context, studioID uuid.UUID, seconds int) error {
	if seconds < 0 {
		seconds = 0
	}
	if seconds > 300 {
		seconds = 300
	}
	return s.repo.SetWhatsAppSendSpacing(ctx, studioID, seconds)
}

func (s *Service) GetWhatsAppDailyMessageLimit(ctx context.Context, studioID uuid.UUID) (int, error) {
	return s.repo.GetWhatsAppDailyMessageLimit(ctx, studioID)
}

// CountAutomatedWhatsAppSentToday counts automation/AI-sourced WhatsApp
// sends so far today (Singapore time) — the usage side of
// GetWhatsAppDailyMessageLimit's limit, surfaced on the dashboard.
func (s *Service) CountAutomatedWhatsAppSentToday(ctx context.Context, studioID uuid.UUID) (int, error) {
	return s.repo.CountAutomatedWhatsAppSentToday(ctx, studioID)
}

// SetWhatsAppDailyMessageLimit sets the max automated/AI WhatsApp sends
// allowed per Singapore-time day. 0 means unlimited.
func (s *Service) SetWhatsAppDailyMessageLimit(ctx context.Context, studioID uuid.UUID, limit int) error {
	if limit < 0 {
		limit = 0
	}
	return s.repo.SetWhatsAppDailyMessageLimit(ctx, studioID, limit)
}

func (s *Service) GetGlofoxFirstSessionEnabled(ctx context.Context, studioID uuid.UUID) (bool, error) {
	enabled, _, err := s.repo.GetGlofoxFirstSessionSetting(ctx, studioID)
	return enabled, err
}

func (s *Service) SetGlofoxFirstSessionEnabled(ctx context.Context, studioID uuid.UUID, enabled bool) error {
	return s.repo.SetGlofoxFirstSessionEnabled(ctx, studioID, enabled)
}

func (s *Service) DisconnectChannel(ctx context.Context, studioID, id uuid.UUID) error {
	// Look up the channel's kind before disconnecting so we know whether it
	// needs a follow-up call to log out an external session (WhatsApp Web).
	// Uses the token-free lookup so a corrupted/unrotated access_token_enc
	// can't silently suppress the wa-web logout.
	kind, lookupErr := s.repo.GetChannelKind(ctx, studioID, id)

	if err := s.repo.DisconnectChannel(ctx, studioID, id); err != nil {
		return err
	}

	// A DB-only disconnect leaves the wa-web Node service's WhatsApp Web
	// session logged in — it would keep receiving messages against a channel
	// Postgres now considers disconnected. Tell wa-web to drop the session too.
	if lookupErr == nil && kind == KindWhatsAppWeb {
		notifyWAWebDisconnect(ctx, studioID)
	}
	// Same reasoning for a QR-linked Telegram session — tell tg-web to log
	// it out rather than leaving it live against a disconnected channel.
	if lookupErr == nil && kind == KindTelegramMTProto {
		notifyTGWebDisconnect(ctx, studioID)
	}
	return nil
}

// notifyWAWebDisconnect tells the wa-web Node service to log out a studio's
// QR-linked WhatsApp Web session. Best-effort: the channel is already marked
// disconnected in Postgres regardless of whether wa-web is reachable.
func notifyWAWebDisconnect(ctx context.Context, studioID uuid.UUID) {
	url := fmt.Sprintf("%s/sessions/%s/disconnect", waWebServiceURL(), studioID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, nil) // #nosec G704 -- url is always built from waWebServiceURL()/tgWebServiceURL() (fixed internal sidecar host); only the path varies
	if err != nil {
		return
	}
	req.Header.Set("x-internal-key", waWebInternalKey())
	resp, err := http.DefaultClient.Do(req) // #nosec G704 -- see NewRequestWithContext above: host is always a fixed internal sidecar URL
	if err != nil {
		return
	}
	_ = resp.Body.Close()
}

func (s *Service) UpdateChannel(ctx context.Context, studioID, id uuid.UUID, externalID, parentID, displayHandle, accessToken string) (*ChannelAccount, error) {
	externalID = strings.TrimSpace(externalID)
	parentID = strings.TrimSpace(parentID)
	displayHandle = strings.TrimSpace(displayHandle)
	accessToken = strings.TrimSpace(accessToken)

	if externalID == "" || displayHandle == "" {
		return nil, errors.New("externalId and displayHandle are required")
	}

	return s.repo.UpdateChannel(ctx, UpdateChannelInput{
		ID:            id,
		StudioID:      studioID,
		ExternalID:    externalID,
		ParentID:      parentID,
		DisplayHandle: displayHandle,
		AccessToken:   accessToken,
	})
}

type CreateConversationInput struct {
	ChannelKind  ChannelKind
	ContactValue string
	DisplayName  string
	LeadID       *uuid.UUID
}

// CreateConversation opens a thread for a contact on the newest active
// channel in the studio so the inbox can start from a typed receiver number.
func (s *Service) CreateConversation(ctx context.Context, studioID uuid.UUID, in CreateConversationInput) (*Conversation, error) {
	in.ContactValue = strings.TrimSpace(in.ContactValue)
	in.DisplayName = strings.TrimSpace(in.DisplayName)
	if in.ContactValue == "" {
		return nil, errors.New("contactValue is required")
	}

	channel, err := s.repo.GetActiveChannelByKind(ctx, studioID, in.ChannelKind)
	if err != nil {
		return nil, err
	}

	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if in.DisplayName == "" {
		in.DisplayName = in.ContactValue
	}

	idKind := IdentityPhone
	if in.ChannelKind == KindMessengerMeta {
		idKind = IdentityFBPSID
	} else if in.ChannelKind == KindInstagramMeta {
		idKind = IdentityIGPSID
	} else if in.ChannelKind == KindEmailSMTP {
		idKind = IdentityEmail
	}

	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, studioID, idKind, in.ContactValue, in.DisplayName)
	if err != nil {
		return nil, err
	}

	// Link identity to lead if provided
	if in.LeadID != nil {
		_, err = tx.Exec(ctx, `
			UPDATE contact_identities SET lead_id = $2 WHERE id = $1
		`, identity.ID, *in.LeadID)
		if err != nil {
			return nil, fmt.Errorf("link identity to lead: %w", err)
		}
		identity.LeadID = in.LeadID
	}

	conv, err := s.repo.FindOrCreateConversation(ctx, tx, studioID, channel.ID, identity.ID, in.ContactValue)
	if err != nil {
		return nil, err
	}

	// Link conversation to lead if provided
	if in.LeadID != nil {
		_, err = tx.Exec(ctx, `
			UPDATE conversations SET lead_id = $2 WHERE id = $1
		`, conv.ID, *in.LeadID)
		if err != nil {
			return nil, fmt.Errorf("link conversation to lead: %w", err)
		}
		leadIDStr := *in.LeadID
		conv.LeadID = &leadIDStr
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit: %w", err)
	}

	s.bus.Publish(ctx, Event{
		Kind:           EvtConversationUpdated,
		StudioID:       studioID,
		ConversationID: conv.ID,
	})

	return conv, nil
}

// ============================================================
// Inbound (called by the Meta webhook handler)
// ============================================================

// HandleInboundWhatsAppMessage processes one message from Meta's webhook.
// Idempotent — duplicate webhook deliveries collapse into a single message
// row via the unique index on (conversation_id, external_id).
func (s *Service) HandleInboundWhatsAppMessage(ctx context.Context,
	wabaID string,
	meta channels.WhatsAppWebhookMetadata,
	contact *channels.WhatsAppWebhookContact,
	msg channels.WhatsAppWebhookMessage,
) error {
	// 1. Resolve the channel account by phone_number_id.
	channel, err := s.repo.GetChannelByExternalID(ctx, KindWhatsAppMeta, meta.PhoneNumberID)
	if err != nil {
		// Not connected to any studio — nothing to do (don't error to Meta).
		return nil
	}

	displayName := ""
	if contact != nil {
		displayName = contact.Profile.Name
	}

	// 2. Open a tx for the identity → conversation → message chain so we
	//    never end up with a half-stitched conversation.
	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// 3. Identity stitching: phone → contact_identity (find or create).
	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, channel.StudioID, IdentityPhone, msg.From, displayName)
	if err != nil {
		return err
	}

	// 4. Find/open the conversation for (channel, contact-phone).
	conv, err := s.repo.FindOrCreateConversation(ctx, tx, channel.StudioID, channel.ID, identity.ID, msg.From)
	if err != nil {
		return err
	}

	// Link identity and conversation to lead (or auto-create lead for walk-in/direct messages)
	var activeLeadID *uuid.UUID
	if identity.LeadID != nil {
		activeLeadID = identity.LeadID
	} else if conv.LeadID != nil {
		activeLeadID = conv.LeadID
	}

	if activeLeadID == nil {
		var leadID uuid.UUID
		// Search for an existing lead with this phone number in this studio (using clean digits)
		sanitizedFrom := cleanPhoneNumber(msg.From)
		err = tx.QueryRow(ctx, `
			SELECT id FROM leads 
			WHERE studio_id = $1 AND (
				regexp_replace(phone, '\D', '', 'g') = $2 
				OR regexp_replace(phone, '\D', '', 'g') = $3
			)
			LIMIT 1
		`, channel.StudioID, msg.From, sanitizedFrom).Scan(&leadID)

		if err != nil && errors.Is(err, pgx.ErrNoRows) {
			// Fetch active campaign and its first fitness plan
			var campaignID uuid.UUID
			var fitnessPlans []string
			errCampaign := tx.QueryRow(ctx, `
				SELECT id, fitness_plans FROM campaigns 
				WHERE studio_id = $1 AND active = true 
				ORDER BY created_at DESC 
				LIMIT 1
			`, channel.StudioID).Scan(&campaignID, &fitnessPlans)
			if errCampaign != nil {
				_ = tx.QueryRow(ctx, `
					SELECT id, fitness_plans FROM campaigns 
					WHERE studio_id = $1 
					LIMIT 1
				`, channel.StudioID).Scan(&campaignID, &fitnessPlans)
			}

			defaultPlan := "Trial Class"
			if len(fitnessPlans) > 0 {
				defaultPlan = fitnessPlans[0]
			}

			// No existing lead, create one automatically
			leadID = uuid.New()
			fName := displayName
			lName := ""
			if displayName == "" {
				displayName = msg.From
				fName = msg.From
			} else {
				parts := strings.SplitN(displayName, " ", 2)
				fName = parts[0]
				if len(parts) > 1 {
					lName = parts[1]
				}
			}
			_, err = tx.Exec(ctx, `
				INSERT INTO leads (id, studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, status, source, auto_contact_stage, created_at, updated_at)
				VALUES ($1, $2, $3, $4, $5, $6, '', $7, $8, 'contacted', 'whatsapp', 'awaiting_options', now(), now())
			`, leadID, channel.StudioID, campaignID, displayName, fName, lName, msg.From, defaultPlan)
			if err != nil {
				return fmt.Errorf("auto-create lead: %w", err)
			}
		} else if err != nil {
			return fmt.Errorf("lookup lead by phone: %w", err)
		}
		activeLeadID = &leadID
	}

	// Update identity and conversation with the lead ID if not set
	if identity.LeadID == nil {
		_, err = tx.Exec(ctx, `
			UPDATE contact_identities SET lead_id = $2 WHERE id = $1
		`, identity.ID, *activeLeadID)
		if err != nil {
			return fmt.Errorf("link identity to lead: %w", err)
		}
		identity.LeadID = activeLeadID
	}

	if conv.LeadID == nil {
		_, err = tx.Exec(ctx, `
			UPDATE conversations SET lead_id = $2 WHERE id = $1
		`, conv.ID, *activeLeadID)
		if err != nil {
			return fmt.Errorf("link conversation to lead: %w", err)
		}
		leadIDStr := *activeLeadID
		conv.LeadID = &leadIDStr
	}

	// 5. Insert the message (deduped by external_id).
	body := ""
	atts := []Attachment{}
	if msg.Text != nil {
		body = msg.Text.Body
	}
	if msg.Interactive != nil {
		if msg.Interactive.ButtonReply != nil {
			body = msg.Interactive.ButtonReply.Title
		} else if msg.Interactive.ListReply != nil {
			body = msg.Interactive.ListReply.Title
		}
	}
	if msg.Button != nil {
		body = msg.Button.Text
	}
	if msg.Image != nil {
		url, name := "", ""
		if downloadedURL, downloadedName, err := downloadWhatsAppMedia(ctx, channel.AccessToken, msg.Image.ID, msg.Image.MimeType, msg.ID); err == nil {
			url, name = downloadedURL, downloadedName
			if strings.HasPrefix(url, "/") && s.publicFormBaseURL != "" {
				url = strings.TrimRight(s.publicFormBaseURL, "/") + url
			}
		}
		att := Attachment{Type: "image", URL: url, Mime: msg.Image.MimeType, Name: name}
		s.ocrImageAttachment(ctx, &att)
		atts = append(atts, att)
		if body == "" {
			body = msg.Image.Caption
		}
	}
	if msg.Video != nil {
		url, name := "", ""
		if downloadedURL, downloadedName, err := downloadWhatsAppMedia(ctx, channel.AccessToken, msg.Video.ID, msg.Video.MimeType, msg.ID); err == nil {
			url, name = downloadedURL, downloadedName
			if strings.HasPrefix(url, "/") && s.publicFormBaseURL != "" {
				url = strings.TrimRight(s.publicFormBaseURL, "/") + url
			}
		}
		atts = append(atts, Attachment{Type: "video", URL: url, Mime: msg.Video.MimeType, Name: name})
		if body == "" {
			body = msg.Video.Caption
		}
	}
	if msg.Audio != nil {
		url, name := "", ""
		if downloadedURL, downloadedName, err := downloadWhatsAppMedia(ctx, channel.AccessToken, msg.Audio.ID, msg.Audio.MimeType, msg.ID); err == nil {
			url, name = downloadedURL, downloadedName
			if strings.HasPrefix(url, "/") && s.publicFormBaseURL != "" {
				url = strings.TrimRight(s.publicFormBaseURL, "/") + url
			}
		}
		atts = append(atts, Attachment{Type: "audio", URL: url, Mime: msg.Audio.MimeType, Name: name})
	}
	if msg.Document != nil {
		url, name := "", ""
		if downloadedURL, downloadedName, err := downloadWhatsAppMedia(ctx, channel.AccessToken, msg.Document.ID, msg.Document.MimeType, msg.ID); err == nil {
			url, name = downloadedURL, downloadedName
			if strings.HasPrefix(url, "/") && s.publicFormBaseURL != "" {
				url = strings.TrimRight(s.publicFormBaseURL, "/") + url
			}
		}
		atts = append(atts, Attachment{Type: "document", URL: url, Mime: msg.Document.MimeType, Name: name})
	}
	if body == "" && len(atts) == 0 {
		// Unknown type — skip but don't error to Meta.
		return tx.Commit(ctx)
	}

	inReply := ""
	if msg.Context != nil {
		inReply = msg.Context.ID
	}

	stored, err := s.repo.InsertMessage(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       channel.StudioID,
		Direction:      DirectionInbound,
		SourceKind:     SourceCustomer,
		Body:           body,
		Attachments:    atts,
		ExternalID:     msg.ID,
		InReplyTo:      inReply,
		Status:         MsgSent,
		SentAt:         channels.ParseTimestamp(msg.Timestamp),
	})
	if err != nil {
		return err
	}

	// Deterministically update lead status based on button clicks / option selections.
	// No-ops if ai_enabled is off for this conversation (see the guard inside).
	if err := s.processInboundLeadAutomation(ctx, tx, channel.StudioID, conv, stored, body); err != nil {
		return fmt.Errorf("inbound lead automation: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	// 6. Publish event for SSE / future automations / future AI suggester.
	if stored != nil {
		s.bus.Publish(ctx, Event{
			Kind:           EvtMessageReceived,
			StudioID:       channel.StudioID,
			ConversationID: conv.ID,
			MessageID:      &stored.ID,
		})
	} else {
		// Duplicate — still notify so the UI re-fetches in case the dedupe
		// happened across replicas. Cheap.
		s.bus.Publish(ctx, Event{
			Kind:           EvtConversationUpdated,
			StudioID:       channel.StudioID,
			ConversationID: conv.ID,
		})
	}
	return nil
}

func downloadWhatsAppMedia(ctx context.Context, accessToken, mediaID, mimeType, messageID string) (string, string, error) {
	if accessToken == "" || mediaID == "" {
		return "", "", fmt.Errorf("missing media id or access token")
	}

	metaReq, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/%s", channels.MetaGraphBaseURL, mediaID), nil)
	if err != nil {
		return "", "", err
	}
	metaReq.Header.Set("Authorization", "Bearer "+accessToken)

	metaResp, err := http.DefaultClient.Do(metaReq)
	if err != nil {
		return "", "", fmt.Errorf("media metadata request: %w", err)
	}
	defer metaResp.Body.Close()
	metaBody, _ := io.ReadAll(metaResp.Body)
	if metaResp.StatusCode >= 400 {
		return "", "", fmt.Errorf("media metadata HTTP %d: %s", metaResp.StatusCode, string(metaBody))
	}

	var metaOK struct {
		URL      string `json:"url"`
		MimeType string `json:"mime_type"`
	}
	if err := json.Unmarshal(metaBody, &metaOK); err != nil {
		return "", "", fmt.Errorf("decode media metadata: %w", err)
	}
	if metaOK.URL == "" {
		return "", "", fmt.Errorf("empty media url")
	}

	mediaReq, err := http.NewRequestWithContext(ctx, http.MethodGet, metaOK.URL, nil)
	if err != nil {
		return "", "", err
	}
	mediaReq.Header.Set("Authorization", "Bearer "+accessToken)

	mediaResp, err := http.DefaultClient.Do(mediaReq)
	if err != nil {
		return "", "", fmt.Errorf("download media: %w", err)
	}
	defer mediaResp.Body.Close()
	if mediaResp.StatusCode >= 400 {
		body, _ := io.ReadAll(mediaResp.Body)
		return "", "", fmt.Errorf("media download HTTP %d: %s", mediaResp.StatusCode, string(body))
	}

	if err := os.MkdirAll("uploads", 0o750); err != nil {
		return "", "", fmt.Errorf("create uploads dir: %w", err)
	}

	ext := extFromMimeType(mimeType)
	if ext == "" {
		ext = extFromMimeType(metaOK.MimeType)
	}
	if ext == "" {
		if exts, _ := mime.ExtensionsByType(mediaResp.Header.Get("Content-Type")); len(exts) > 0 {
			ext = exts[0]
		}
	}
	if ext == "" {
		ext = ".bin"
	}
	ext = sanitizeUploadExt(ext)

	fileName := fmt.Sprintf("whatsapp-%s%s", sanitizeUploadToken(messageID), ext)
	outPath := filepath.Join("uploads", fileName)
	outFile, err := os.Create(outPath) // #nosec G304 -- outPath built from sanitizeUploadToken(messageID)+sanitizeUploadExt(ext), both stripped of path separators/".." above
	if err != nil {
		return "", "", fmt.Errorf("create media file: %w", err)
	}
	defer outFile.Close()
	if _, err := io.Copy(outFile, mediaResp.Body); err != nil {
		return "", "", fmt.Errorf("write media file: %w", err)
	}

	return "/uploads/" + fileName, fileName, nil
}

func extFromMimeType(mimeType string) string {
	if mimeType == "" {
		return ""
	}
	if exts, _ := mime.ExtensionsByType(mimeType); len(exts) > 0 {
		return exts[0]
	}
	return ""
}

// sanitizeUploadExt defends the "uploads/" + generatedName + ext filename
// construction used across the inbound-media handlers against a crafted
// extension escaping that directory. filepath.Ext already can't return a
// value containing "/" (it only looks within the final slash-separated
// path element), so this is defense in depth rather than a known-exploitable
// gap — but it makes that guarantee explicit and enforced here, rather than
// leaving it as an unstated invariant of filepath.Ext's behavior that a
// future change to how ext is derived could silently break.
func sanitizeUploadExt(ext string) string {
	if ext == "" || len(ext) > 16 || strings.ContainsAny(ext, "/\\") || strings.Contains(ext, "..") {
		return ".bin"
	}
	return ext
}

// sanitizeUploadToken strips path-separator/traversal characters from an
// externally-sourced ID (e.g. a provider's message ID) before it's
// interpolated into a generated filename under "uploads/" — same defense-
// in-depth rationale as sanitizeUploadExt above.
func sanitizeUploadToken(s string) string {
	s = strings.NewReplacer("/", "_", "\\", "_", "..", "_").Replace(s)
	if s == "" {
		s = "unknown"
	}
	return s
}

// ocrImageAttachment runs local OCR (see localocr) on an inbound image
// attachment and fills in its OcrText in place — every inbound-media
// handler (WhatsApp Meta, WhatsApp Web, LINE) calls this right after
// building the attachment, same way they already resolve its URL. A
// failure here (OCR service down, file already gone, etc.) is logged and
// swallowed rather than returned: the attachment itself already downloaded
// fine, and the OCR text is a bonus, not something worth failing the whole
// inbound message over.
func (s *Service) ocrImageAttachment(ctx context.Context, att *Attachment) {
	if s.ocrClient == nil || att == nil || att.Type != "image" || att.URL == "" {
		return
	}
	path, ok := localUploadPath(att.URL)
	if !ok {
		return // a third-party-hosted URL, not one of our own /uploads/ files — nothing local to read
	}
	data, err := os.ReadFile(path) // #nosec G304 -- path built by localUploadPath, which rejects any filename containing a path separator
	if err != nil {
		return
	}
	text, err := s.ocrClient.OCRImage(ctx, data, filepath.Base(path))
	if err != nil {
		slog.Warn("local ocr failed", "err", err, "url", att.URL)
		return
	}
	att.OcrText = text
}

// localUploadPath returns the on-disk path for an attachment URL that
// points at this API's own /uploads/<file>, and whether it does — mirrors
// channels.SMTPSender.localAttachmentPath's same safety reasoning (a
// filename containing a path separator means a malformed/crafted URL, not
// a real upload, and would otherwise escape the uploads directory).
func localUploadPath(rawURL string) (string, bool) {
	idx := strings.Index(rawURL, "/uploads/")
	if idx == -1 {
		return "", false
	}
	name := rawURL[idx+len("/uploads/"):]
	if name == "" || strings.ContainsAny(name, "/\\") {
		return "", false
	}
	return filepath.Join("uploads", name), true
}

// HandleInboundMessaging processes a DM from Instagram or Facebook Messenger.
func (s *Service) HandleInboundMessaging(ctx context.Context, kind ChannelKind, m channels.MetaWebhookMessaging) error {
	if m.Message == nil || m.Message.Mid == "" {
		return nil
	}

	// 1. Resolve the channel account by the recipient's ID (the IG Account or FB Page PSID).
	channel, err := s.repo.GetChannelByExternalID(ctx, kind, m.Recipient.ID)
	if err != nil {
		channel, err = s.repo.GetChannelByExternalID(ctx, kind, m.Sender.ID)
		if err != nil {
			slog.Warn("inbound message for unknown channel", "kind", kind, "recipientID", m.Recipient.ID, "senderID", m.Sender.ID)
			return nil
		}
	}

	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// 2. Identity: use the specific Meta identity kind (ig_psid or fb_psid).
	idKind := IdentityIGPSID
	if kind == KindMessengerMeta {
		idKind = IdentityFBPSID
	}

	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, channel.StudioID, idKind, m.Sender.ID, "")
	if err != nil {
		return err
	}

	// 3. Conversation.
	conv, err := s.repo.FindOrCreateConversation(ctx, tx, channel.StudioID, channel.ID, identity.ID, m.Sender.ID)
	if err != nil {
		return err
	}

	// Link identity and conversation to lead (or auto-create lead for walk-in/direct messages)
	var activeLeadID *uuid.UUID
	if identity.LeadID != nil {
		activeLeadID = identity.LeadID
	} else if conv.LeadID != nil {
		activeLeadID = conv.LeadID
	}

	if activeLeadID == nil {
		var campaignID uuid.UUID
		var fitnessPlans []string
		errCampaign := tx.QueryRow(ctx, `
			SELECT id, fitness_plans FROM campaigns 
			WHERE studio_id = $1 AND active = true 
			ORDER BY created_at DESC 
			LIMIT 1
		`, channel.StudioID).Scan(&campaignID, &fitnessPlans)
		if errCampaign != nil {
			_ = tx.QueryRow(ctx, `
				SELECT id, fitness_plans FROM campaigns 
				WHERE studio_id = $1 
				LIMIT 1
			`, channel.StudioID).Scan(&campaignID, &fitnessPlans)
		}

		defaultPlan := "Trial Class"
		if len(fitnessPlans) > 0 {
			defaultPlan = fitnessPlans[0]
		}

		// No existing lead, create one automatically
		leadID := uuid.New()
		displayName := "Messenger Guest"
		if kind == KindInstagramMeta {
			displayName = "Instagram Guest"
		}
		phonePlaceholder := fmt.Sprintf("meta-%s", m.Sender.ID)

		_, err = tx.Exec(ctx, `
			INSERT INTO leads (id, studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, status, source, auto_contact_stage, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, '', $7, $8, 'contacted', $9, 'awaiting_options', now(), now())
		`, leadID, channel.StudioID, campaignID, displayName, displayName, "", phonePlaceholder, defaultPlan, string(kind))
		if err != nil {
			return fmt.Errorf("auto-create messenger lead: %w", err)
		}
		activeLeadID = &leadID
	}

	// Update identity and conversation with the lead ID if not set
	if identity.LeadID == nil {
		_, err = tx.Exec(ctx, `
			UPDATE contact_identities SET lead_id = $2 WHERE id = $1
		`, identity.ID, *activeLeadID)
		if err != nil {
			return fmt.Errorf("link identity to lead: %w", err)
		}
		identity.LeadID = activeLeadID
	}

	if conv.LeadID == nil {
		_, err = tx.Exec(ctx, `
			UPDATE conversations SET lead_id = $2 WHERE id = $1
		`, conv.ID, *activeLeadID)
		if err != nil {
			return fmt.Errorf("link conversation to lead: %w", err)
		}
		leadIDStr := *activeLeadID
		conv.LeadID = &leadIDStr
	}

	var atts []Attachment
	for _, a := range m.Message.Attachments {
		mimeType := ""
		if a.Type == "image" {
			mimeType = "image/jpeg"
		} else if a.Type == "video" {
			mimeType = "video/mp4"
		} else if a.Type == "audio" {
			mimeType = "audio/mpeg"
		} else if a.Type == "file" || a.Type == "document" {
			mimeType = "application/octet-stream"
		}

		atts = append(atts, Attachment{
			Type: a.Type,
			URL:  a.Payload.URL,
			Mime: mimeType,
			Name: "attachment",
		})
	}

	// 4. Insert message.
	stored, err := s.repo.InsertMessage(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       channel.StudioID,
		Direction:      DirectionInbound,
		SourceKind:     SourceCustomer,
		Body:           m.Message.Text,
		Attachments:    atts,
		ExternalID:     m.Message.Mid,
		SentAt:         time.Unix(m.Timestamp/1000, (m.Timestamp%1000)*1000000).UTC(),
	})
	if err != nil {
		return err
	}

	inputText := m.Message.Text
	if m.Message.QuickReply != nil && m.Message.QuickReply.Payload != "" {
		inputText = m.Message.QuickReply.Payload
	}

	// Deterministically update lead status based on button clicks / option selections.
	if err := s.processInboundLeadAutomation(ctx, tx, channel.StudioID, conv, stored, inputText); err != nil {
		return fmt.Errorf("inbound lead automation: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	if stored != nil {
		s.bus.Publish(ctx, Event{
			Kind:           EvtMessageReceived,
			StudioID:       channel.StudioID,
			ConversationID: conv.ID,
			MessageID:      &stored.ID,
		})
	}
	return nil
}

// HandleInboundSMS processes a DM from Twilio SMS.
func (s *Service) HandleInboundSMS(ctx context.Context, messageSid, from, to, body string, attachments []Attachment) error {
	// 1. Resolve the channel account by the recipient's phone number (Twilio To number).
	channel, err := s.repo.GetChannelByExternalID(ctx, KindSMS, to)
	if err != nil {
		slog.Warn("SMS inbound for unknown channel", "to", to, "from", from)
		return nil
	}

	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// 2. Identity: use phone. SMS has no contact-name field, so "" not from.
	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, channel.StudioID, IdentityPhone, from, "")
	if err != nil {
		return err
	}

	// 3. Conversation.
	conv, err := s.repo.FindOrCreateConversation(ctx, tx, channel.StudioID, channel.ID, identity.ID, from)
	if err != nil {
		return err
	}

	// Link identity and conversation to lead (or auto-create lead for walk-in/direct messages)
	var activeLeadID *uuid.UUID
	if identity.LeadID != nil {
		activeLeadID = identity.LeadID
	} else if conv.LeadID != nil {
		activeLeadID = conv.LeadID
	}

	if activeLeadID == nil {
		var campaignID uuid.UUID
		var fitnessPlans []string
		errCampaign := tx.QueryRow(ctx, `
			SELECT id, fitness_plans FROM campaigns 
			WHERE studio_id = $1 AND active = true 
			ORDER BY created_at DESC 
			LIMIT 1
		`, channel.StudioID).Scan(&campaignID, &fitnessPlans)
		if errCampaign != nil {
			_ = tx.QueryRow(ctx, `
				SELECT id, fitness_plans FROM campaigns 
				WHERE studio_id = $1 
				LIMIT 1
			`, channel.StudioID).Scan(&campaignID, &fitnessPlans)
		}

		defaultPlan := "Trial Class"
		if len(fitnessPlans) > 0 {
			defaultPlan = fitnessPlans[0]
		}

		// No existing lead, create one automatically.
		leadID := uuid.New()
		displayName := ""

		_, err = tx.Exec(ctx, `
			INSERT INTO leads (id, studio_id, campaign_id, name, first_name, last_name, email, phone, fitness_plan, status, source, auto_contact_stage, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, '', $7, $8, 'contacted', 'sms', 'awaiting_options', now(), now())
		`, leadID, channel.StudioID, campaignID, displayName, displayName, "", from, defaultPlan)
		if err != nil {
			return fmt.Errorf("auto-create sms lead: %w", err)
		}
		activeLeadID = &leadID
	}

	// Update identity and conversation with the lead ID if not set
	if identity.LeadID == nil {
		_, err = tx.Exec(ctx, `
			UPDATE contact_identities SET lead_id = $2 WHERE id = $1
		`, identity.ID, *activeLeadID)
		if err != nil {
			return fmt.Errorf("link identity to lead: %w", err)
		}
		identity.LeadID = activeLeadID
	}

	if conv.LeadID == nil {
		_, err = tx.Exec(ctx, `
			UPDATE conversations SET lead_id = $2 WHERE id = $1
		`, conv.ID, *activeLeadID)
		if err != nil {
			return fmt.Errorf("link conversation to lead: %w", err)
		}
		leadIDStr := *activeLeadID
		conv.LeadID = &leadIDStr
	}

	// 4. Insert message.
	stored, err := s.repo.InsertMessage(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       channel.StudioID,
		Direction:      DirectionInbound,
		SourceKind:     SourceCustomer,
		Body:           body,
		Attachments:    attachments,
		ExternalID:     messageSid,
		SentAt:         time.Now().UTC(),
	})
	if err != nil {
		return err
	}

	// Deterministically update lead status based on button clicks / option selections.
	if err := s.processInboundLeadAutomation(ctx, tx, channel.StudioID, conv, stored, body); err != nil {
		return fmt.Errorf("inbound lead automation: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	if stored != nil {
		s.bus.Publish(ctx, Event{
			Kind:           EvtMessageReceived,
			StudioID:       channel.StudioID,
			ConversationID: conv.ID,
			MessageID:      &stored.ID,
		})
	}
	return nil
}

// HandleInboundTelegramMessage processes a message from a studio's Telegram
// bot. botExternalID is the bot's numeric Telegram user ID (public, used to
// route webhooks — see webhook_telegram.go for why this isn't the bot
// token). Follows the same identity → conversation → message → lead pattern
// as HandleInboundSMS.
func (s *Service) HandleInboundTelegramMessage(ctx context.Context, botExternalID string, upd channels.TelegramUpdate) error {
	if upd.Message == nil {
		return nil // non-message updates (edits, reactions, etc.) — ignore at L1
	}
	msg := upd.Message
	chatID := fmt.Sprintf("%d", msg.Chat.ID)

	// 1. Resolve the channel account by the bot's public ID.
	channel, err := s.repo.GetChannelByExternalID(ctx, KindTelegram, botExternalID)
	if err != nil {
		slog.Warn("telegram inbound for unknown channel", "botExternalID", botExternalID)
		return nil
	}

	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// 2. Identity: the chat_id (stable, doesn't change even if the user
	// renames their Telegram account).
	displayName := strings.TrimSpace(fmt.Sprintf("%s %s", msgFromFirstName(msg), msgFromLastName(msg)))
	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, channel.StudioID, IdentityTelegramChatID, chatID, displayName)
	if err != nil {
		return err
	}

	// 3. Conversation.
	conv, err := s.repo.FindOrCreateConversation(ctx, tx, channel.StudioID, channel.ID, identity.ID, chatID)
	if err != nil {
		return err
	}

	// Unlike other channels (default off), the Telegram bot's conversations
	// start with AI auto-reply already on — this only fires the moment a
	// conversation is first created (CreatedAt == UpdatedAt is
	// FindOrCreateConversation's insert-vs-conflict tell, since the UPDATE
	// branch always advances updated_at to a later now()), so a staff
	// member manually turning AI off later is never silently re-enabled by
	// the next inbound message.
	if conv.CreatedAt.Equal(conv.UpdatedAt) && !conv.AIEnabled {
		if _, err := tx.Exec(ctx, `UPDATE conversations SET ai_enabled = true WHERE id = $1`, conv.ID); err != nil {
			return fmt.Errorf("enable default ai for new telegram conversation: %w", err)
		}
		conv.AIEnabled = true
	}

	// Link the conversation to a lead ONLY if one is already linked (e.g. a
	// staff member manually assigned this Telegram contact to an existing
	// lead via the UI). Deliberately never auto-creates a new lead here —
	// unlike the QR channel (HandleInboundTGWeb), bot conversations are
	// meant to stay in the Inbox only and never populate Pipeline/Leads.
	// processInboundLeadAutomation below already no-ops when conv.LeadID
	// is nil, so simply not creating one is enough to keep this channel
	// out of both views.
	var activeLeadID *uuid.UUID
	if identity.LeadID != nil {
		activeLeadID = identity.LeadID
	} else if conv.LeadID != nil {
		activeLeadID = conv.LeadID
	}

	if activeLeadID != nil {
		if identity.LeadID == nil {
			_, err = tx.Exec(ctx, `UPDATE contact_identities SET lead_id = $2 WHERE id = $1`, identity.ID, *activeLeadID)
			if err != nil {
				return fmt.Errorf("link identity to lead: %w", err)
			}
			identity.LeadID = activeLeadID
		}

		if conv.LeadID == nil {
			_, err = tx.Exec(ctx, `UPDATE conversations SET lead_id = $2 WHERE id = $1`, conv.ID, *activeLeadID)
			if err != nil {
				return fmt.Errorf("link conversation to lead: %w", err)
			}
			leadIDStr := *activeLeadID
			conv.LeadID = &leadIDStr
		}
	}

	// 4. Media, if any — one attachment per message (Telegram sends photo
	// albums as separate Update payloads, one message each, never combined).
	body := msg.Text
	var atts []Attachment
	if fileID, attType, mimeHint, fileName := msg.Media(); fileID != "" {
		var creds channels.TelegramCredentials
		if err := json.Unmarshal([]byte(channel.AccessToken), &creds); err == nil && creds.BotToken != "" {
			url, name, dlErr := channels.TelegramDownloadFile(ctx, nil, creds.BotToken, fileID, fileName, fmt.Sprintf("%d", msg.MessageID))
			if dlErr != nil {
				slog.Warn("telegram media download failed", "err", dlErr, "message_id", msg.MessageID)
			} else {
				if s.publicFormBaseURL != "" {
					url = strings.TrimRight(s.publicFormBaseURL, "/") + url
				}
				atts = append(atts, Attachment{Type: attType, URL: url, Mime: mimeHint, Name: name})
			}
		}
		if body == "" {
			body = msg.Caption
		}
	}

	// 5. Insert message. ExternalID dedupes retried webhook deliveries.
	stored, err := s.repo.InsertMessage(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       channel.StudioID,
		Direction:      DirectionInbound,
		SourceKind:     SourceCustomer,
		Body:           body,
		Attachments:    atts,
		ExternalID:     fmt.Sprintf("%d", msg.MessageID),
		SentAt:         time.Unix(msg.Date, 0).UTC(),
	})
	if err != nil {
		return err
	}

	if err := s.processInboundLeadAutomation(ctx, tx, channel.StudioID, conv, stored, body); err != nil {
		return fmt.Errorf("inbound lead automation: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	if stored != nil {
		s.bus.Publish(ctx, Event{
			Kind:           EvtMessageReceived,
			StudioID:       channel.StudioID,
			ConversationID: conv.ID,
			MessageID:      &stored.ID,
		})
	}
	return nil
}

// HandleInboundLineMessage processes one event from a LINE webhook batch.
// Unlike HandleInboundTelegramMessage, the channel account is already
// resolved by the caller (webhook_line.go needs it first anyway, to verify
// the request signature) — so this takes it directly rather than an
// external ID to look up again. Follows the same identity → conversation →
// message → lead pattern as HandleInboundTelegramMessage.
func (s *Service) HandleInboundLineMessage(ctx context.Context, channel *ChannelAccount, evt channels.LineEvent) error {
	if evt.Type != "message" || evt.Message == nil || evt.Source.UserID == "" {
		return nil // follow/unfollow/postback/etc., or a group/room source with no addressable user — ignore at L1
	}
	msg := evt.Message
	userID := evt.Source.UserID

	// LINE's webhook payload never includes the sender's name (just their
	// raw userId) — unlike Telegram, it has to be fetched separately via
	// the profile API. FindOrCreateIdentity only ever writes this once (see
	// its write-once-then-lock comment), so a failure here just means this
	// identity stays displayed by its raw userId rather than blocking the
	// message.
	var lineDisplayName string
	var creds channels.LineCredentials
	if err := json.Unmarshal([]byte(channel.AccessToken), &creds); err == nil && creds.ChannelAccessToken != "" {
		if profile, err := channels.LineGetProfile(ctx, nil, creds.ChannelAccessToken, userID); err == nil {
			lineDisplayName = profile.DisplayName
		} else {
			slog.Warn("line profile lookup failed", "err", err, "user_id", userID)
		}
	}

	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// 1. Identity: the LINE userId (stable per bot — LINE issues a
	// different userId for the same person on each separate channel).
	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, channel.StudioID, IdentityLineUserID, userID, lineDisplayName)
	if err != nil {
		return err
	}

	// 2. Conversation.
	conv, err := s.repo.FindOrCreateConversation(ctx, tx, channel.StudioID, channel.ID, identity.ID, userID)
	if err != nil {
		return err
	}

	// Mirrors the Telegram bot's default: a brand-new LINE conversation
	// starts with AI auto-reply already on, only at creation (see
	// HandleInboundTelegramMessage for why CreatedAt==UpdatedAt is the
	// insert-vs-conflict tell) so a staff member turning AI off later is
	// never silently re-enabled by the next inbound message.
	if conv.CreatedAt.Equal(conv.UpdatedAt) && !conv.AIEnabled {
		if _, err := tx.Exec(ctx, `UPDATE conversations SET ai_enabled = true WHERE id = $1`, conv.ID); err != nil {
			return fmt.Errorf("enable default ai for new line conversation: %w", err)
		}
		conv.AIEnabled = true
	}

	// Link the conversation to a lead ONLY if one is already linked — same
	// manual-assignment-only rule as Telegram; never auto-creates a lead.
	var activeLeadID *uuid.UUID
	if identity.LeadID != nil {
		activeLeadID = identity.LeadID
	} else if conv.LeadID != nil {
		activeLeadID = conv.LeadID
	}

	if activeLeadID != nil {
		if identity.LeadID == nil {
			_, err = tx.Exec(ctx, `UPDATE contact_identities SET lead_id = $2 WHERE id = $1`, identity.ID, *activeLeadID)
			if err != nil {
				return fmt.Errorf("link identity to lead: %w", err)
			}
			identity.LeadID = activeLeadID
		}

		if conv.LeadID == nil {
			_, err = tx.Exec(ctx, `UPDATE conversations SET lead_id = $2 WHERE id = $1`, conv.ID, *activeLeadID)
			if err != nil {
				return fmt.Errorf("link conversation to lead: %w", err)
			}
			leadIDStr := *activeLeadID
			conv.LeadID = &leadIDStr
		}
	}

	// 3. Media, if any — LINE sends one attachment per message (no album
	// concept). Images/video/audio/files download via the single content
	// endpoint shared by every one of those types (see
	// channels.LineDownloadContent); a sticker is a pre-hosted CDN asset
	// instead (see StickerImageURL), not per-message binary content, so it
	// never goes through that download path.
	body := msg.Text
	if locText := msg.LocationText(); locText != "" {
		body = locText
	}
	var atts []Attachment
	if stickerURL := msg.StickerImageURL(); stickerURL != "" {
		atts = append(atts, Attachment{Type: "image", URL: stickerURL, Name: "sticker.png"})
	} else if messageID, attType, mimeHint := msg.Media(); messageID != "" {
		if creds.ChannelAccessToken != "" {
			url, name, dlErr := channels.LineDownloadContent(ctx, nil, creds.ChannelAccessToken, messageID, mimeHint, msg.FileName)
			if dlErr != nil {
				slog.Warn("line media download failed", "err", dlErr, "message_id", messageID)
			} else {
				if s.publicFormBaseURL != "" {
					url = strings.TrimRight(s.publicFormBaseURL, "/") + url
				}
				// name is LineDownloadContent's generated on-disk filename
				// (e.g. "line-<id>.pdf") — for a "file" message, LINE's own
				// original filename reads far better in the inbox.
				if msg.FileName != "" {
					name = msg.FileName
				}
				att := Attachment{Type: attType, URL: url, Mime: mimeHint, Name: name}
				s.ocrImageAttachment(ctx, &att)
				atts = append(atts, att)
			}
		}
	}

	// 4. Insert message. ExternalID dedupes retried webhook deliveries.
	stored, err := s.repo.InsertMessage(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       channel.StudioID,
		Direction:      DirectionInbound,
		SourceKind:     SourceCustomer,
		Body:           body,
		Attachments:    atts,
		ExternalID:     msg.ID,
		SentAt:         time.UnixMilli(evt.Timestamp).UTC(),
	})
	if err != nil {
		return err
	}

	if err := s.processInboundLeadAutomation(ctx, tx, channel.StudioID, conv, stored, body); err != nil {
		return fmt.Errorf("inbound lead automation: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	if stored != nil {
		s.bus.Publish(ctx, Event{
			Kind:           EvtMessageReceived,
			StudioID:       channel.StudioID,
			ConversationID: conv.ID,
			MessageID:      &stored.ID,
		})
	}
	return nil
}

func msgFromFirstName(msg *channels.TelegramMessage) string {
	if msg.From == nil {
		return ""
	}
	return msg.From.FirstName
}

func msgFromLastName(msg *channels.TelegramMessage) string {
	if msg.From == nil {
		return ""
	}
	return msg.From.LastName
}

func randomHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// HandleInboundWAWeb processes a message seen on a QR-linked WhatsApp Web
// session's live socket — either a customer's reply (fromMe false) or a
// message the studio typed directly into WhatsApp on the linked phone,
// bypassing this platform entirely (fromMe true; see the messages.upsert
// listener in sessions.js, which used to discard these outright). It follows
// the same identity → conversation → message → lead pattern as
// HandleInboundSMS, and the same inbound/outbound branching
// handleWAWebBackfillOne already used for historical import.
func (s *Service) HandleInboundWAWeb(ctx context.Context, studioID uuid.UUID, from, body, externalID string, fromMe bool, sentAt time.Time, pushName, participantJID, participantName string, attachments []Attachment) error {
	for i := range attachments {
		s.ocrImageAttachment(ctx, &attachments[i])
	}

	// 1. Resolve the whatsapp_web channel for this studio.
	channel, err := s.repo.GetActiveChannelByKind(ctx, studioID, KindWhatsAppWeb)
	if err != nil || channel == nil {
		return nil // session not yet connected — ignore
	}

	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// 2. Identity stitching — strip @suffix for display, but also try to merge
	// LID-based identities with phone-based ones for the same numeric ID.
	//
	// displayName comes from WhatsApp's own pushName on this message, never
	// the raw phone/JID: FindOrCreateIdentity only writes display_name when
	// the existing value is empty, so falling back to the phone number here
	// would permanently lock it in as the display name even after a real
	// name becomes known. pushName is the SENDER's own account name — for a
	// fromMe message that's the studio's own WhatsApp profile name, not the
	// contact's, so it must never be used here (confirmed in production:
	// this locked a customer identity to the studio's own name on their
	// first-ever, studio-sent campaign message). The wa-web side already
	// guards this too; this is defense in depth, not the only guard.
	displayName := ""
	if !fromMe {
		displayName = strings.TrimSpace(pushName)
	}
	numericPart := from
	if idx := strings.Index(from, "@"); idx > 0 {
		numericPart = from[:idx]
	}
	// If incoming is a phone (@c.us), check if we already have a LID identity
	// with the same numeric prefix and reuse it (merge duplicate contacts).
	identityKey := from
	if strings.HasSuffix(from, "@c.us") {
		var lidValue string
		_ = tx.QueryRow(ctx, `
			SELECT value FROM contact_identities
			WHERE studio_id = $1 AND kind = 'phone' AND value LIKE $2
			LIMIT 1
		`, studioID, numericPart+"%@lid").Scan(&lidValue)
		if lidValue != "" {
			identityKey = lidValue // reuse existing LID-keyed identity
		} else {
			// No @lid identity either — check for a bare-digit identity (no
			// @ suffix at all), the format used when a lead/conversation is
			// created via other paths (external sheet import, Stripe
			// checkout, manual lead creation) with the plain phone number.
			// Without this, the same real contact splits across two
			// identities/conversations — one keyed "<digits>@c.us", one
			// keyed "<digits>" — each with independent ai_enabled/status
			// state depending on which path created it first.
			var bareValue string
			_ = tx.QueryRow(ctx, `
				SELECT value FROM contact_identities
				WHERE studio_id = $1 AND kind = 'phone' AND value = $2
				LIMIT 1
			`, studioID, numericPart).Scan(&bareValue)
			if bareValue != "" {
				identityKey = bareValue // reuse existing bare-digit identity
			}
		}
	}
	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, studioID, IdentityPhone, identityKey, displayName)
	if err != nil {
		return err
	}
	// A WhatsApp group's "display name" is the group subject, not a human's
	// freeform nickname — it's authoritative and can legitimately change
	// (e.g. an admin renames the group), unlike an individual contact's
	// name, which is deliberately locked on first write above. wa-web
	// resolves and sends the actual group subject as pushName for @g.us
	// messages (see sessions.js), so keep the identity in sync with it on
	// every message instead of getting stuck on whichever individual
	// participant happened to send the group's first-ever recorded message.
	isGroup := strings.HasSuffix(from, "@g.us")
	if isGroup {
		if err := s.repo.SetIdentityDisplayName(ctx, tx, studioID, IdentityPhone, identityKey, displayName); err != nil {
			return err
		}
		identity.DisplayName = displayName
	}

	// 3. Conversation — keyed by identity key so LID and phone merge to same thread.
	conv, err := s.repo.FindOrCreateConversation(ctx, tx, studioID, channel.ID, identity.ID, identityKey)
	if err != nil {
		return err
	}

	// 4. Auto-create a lead if none exists yet (same logic as SMS).
	var activeLeadID *uuid.UUID
	if identity.LeadID != nil {
		activeLeadID = identity.LeadID
	} else if conv.LeadID != nil {
		activeLeadID = conv.LeadID
	}

	if activeLeadID == nil {
		var leadID uuid.UUID
		// Use the clean numeric part (no @c.us / @lid suffix) for human-readable fields.
		cleanPhone := numericPart
		// Search for an existing lead with this phone number in this studio
		// (e.g. one imported from the Google Sheet) before minting a new one,
		// so we inherit its real name/email instead of duplicating the contact.
		lookupErr := tx.QueryRow(ctx, `
			SELECT id FROM leads
			WHERE studio_id = $1 AND (
				regexp_replace(phone, '\D', '', 'g') = $2
				OR regexp_replace(phone, '\D', '', 'g') = $3
			)
			LIMIT 1
		`, studioID, from, cleanPhone).Scan(&leadID)

		if lookupErr != nil && errors.Is(lookupErr, pgx.ErrNoRows) {
			var campaignID uuid.UUID
			var fitnessPlans []string
			errCampaign := tx.QueryRow(ctx, `
				SELECT id, fitness_plans FROM campaigns
				WHERE studio_id = $1 AND active = true
				ORDER BY created_at DESC LIMIT 1
			`, studioID).Scan(&campaignID, &fitnessPlans)
			if errCampaign != nil {
				_ = tx.QueryRow(ctx, `
					SELECT id, fitness_plans FROM campaigns WHERE studio_id = $1 LIMIT 1
				`, studioID).Scan(&campaignID, &fitnessPlans)
			}
			if campaignID == uuid.Nil {
				// No campaign exists for this studio at all yet. leads.campaign_id
				// is NOT NULL, so there's no valid row we could insert — but that
				// must not sink the whole inbound message (this whole function
				// runs in one transaction, so returning an error here would have
				// rolled back the conversation/message too, silently dropping a
				// real customer message just because lead auto-creation isn't
				// possible yet). Skip the lead; the conversation and message
				// still get recorded below, and a lead can be created/linked
				// once the studio has a campaign.
				slog.Warn("no campaign exists for studio, skipping wa-web lead auto-create", "studio_id", studioID)
			} else {
				defaultPlan := "Trial Class"
				if len(fitnessPlans) > 0 {
					defaultPlan = fitnessPlans[0]
				}
				leadID = uuid.New()
				// pushName if we have one; blank otherwise, not the phone digits.
				leadName := displayName
				_, err = tx.Exec(ctx, `
					INSERT INTO leads (id, studio_id, campaign_id, name, first_name, last_name,
					                   email, phone, fitness_plan, status, source,
					                   auto_contact_stage, created_at, updated_at)
					VALUES ($1,$2,$3,$4,$5,'', '',$6,$7,'contacted','whatsapp_web','awaiting_options',now(),now())
				`, leadID, studioID, campaignID, leadName, leadName, cleanPhone, defaultPlan)
				if err != nil {
					return fmt.Errorf("auto-create wa-web lead: %w", err)
				}
				activeLeadID = &leadID
			}
		} else if lookupErr != nil {
			return fmt.Errorf("lookup wa-web lead by phone: %w", lookupErr)
		} else {
			activeLeadID = &leadID
		}
	}

	if activeLeadID != nil {
		if identity.LeadID == nil {
			_, _ = tx.Exec(ctx, `UPDATE contact_identities SET lead_id=$2 WHERE id=$1`, identity.ID, *activeLeadID)
			identity.LeadID = activeLeadID
		}
		if conv.LeadID == nil {
			_, _ = tx.Exec(ctx, `UPDATE conversations SET lead_id=$2 WHERE id=$1`, conv.ID, *activeLeadID)
			conv.LeadID = activeLeadID
		}
		if isGroup {
			// See the identity display-name comment above — the group subject
			// is authoritative, so always sync it rather than only filling a
			// placeholder.
			if err := s.repo.UpdateLeadName(ctx, tx, *activeLeadID, displayName); err != nil {
				return fmt.Errorf("sync wa-web group lead name: %w", err)
			}
		} else {
			// A lead that already existed (found by phone lookup above, or linked
			// on a prior message) may still be carrying its auto-create placeholder
			// name (the bare phone digits) if this is the first time we've heard a
			// real pushName for it — fix that up now instead of leaving it stuck.
			if err := s.repo.UpdateLeadNameIfPlaceholder(ctx, tx, *activeLeadID, displayName); err != nil {
				return fmt.Errorf("sync wa-web lead name: %w", err)
			}
		}
	}

	// 5. Insert message. fromMe means this was typed directly into WhatsApp on
	// the linked phone rather than sent through this platform — record it as
	// outbound. `externalID` is the real WhatsApp message ID either way, so a
	// fromMe message that's actually just the live echo of something our own
	// outbound worker already sent (see waWebSender.SendText) naturally
	// dedupes here instead of appearing a second time: InsertMessage returns
	// a nil stored row on an external_id conflict.
	direction := DirectionInbound
	sourceKind := SourceCustomer
	if fromMe {
		direction = DirectionOutbound
		sourceKind = SourceStudioUser
	}
	stored, err := s.repo.InsertMessage(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       studioID,
		Direction:      direction,
		SourceKind:     sourceKind,
		Body:           body,
		Attachments:    attachments,
		SenderJID:      participantJID,
		SenderName:     participantName,
		ExternalID:     externalID,
		SentAt:         sentAt,
	})
	if err != nil {
		return err
	}

	// The AI/automation pipeline reacts to genuine customer messages only —
	// running it against our own outbound-from-phone message would be
	// nonsensical (there's nothing to auto-reply to).
	if !fromMe {
		if err := s.processInboundLeadAutomation(ctx, tx, studioID, conv, stored, body); err != nil {
			return fmt.Errorf("inbound lead automation: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	if stored != nil {
		evtKind := EvtMessageReceived
		if fromMe {
			evtKind = EvtMessageSent
		}
		s.bus.Publish(ctx, Event{
			Kind:           evtKind,
			StudioID:       studioID,
			ConversationID: conv.ID,
			MessageID:      &stored.ID,
		})
	}
	return nil
}

// HandleInboundTGWeb processes a message seen on a QR-linked personal
// Telegram account (tg-web). Follows the same identity → conversation →
// message → lead pattern as HandleInboundWAWeb, but without WhatsApp's
// @lid/@c.us JID-merging complexity — a Telegram chat ID is already a
// single stable numeric identifier, so identityKey is just chatID directly.
func (s *Service) HandleInboundTGWeb(ctx context.Context, studioID uuid.UUID, chatID, body, externalID string, fromMe bool, displayName string, attachments []Attachment, sentAt time.Time) error {
	channel, err := s.repo.GetActiveChannelByKind(ctx, studioID, KindTelegramMTProto)
	if err != nil || channel == nil {
		return nil // session not yet connected — ignore
	}

	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, studioID, IdentityTelegramChatID, chatID, displayName)
	if err != nil {
		return err
	}

	conv, err := s.repo.FindOrCreateConversation(ctx, tx, studioID, channel.ID, identity.ID, chatID)
	if err != nil {
		return err
	}

	var activeLeadID *uuid.UUID
	if identity.LeadID != nil {
		activeLeadID = identity.LeadID
	} else if conv.LeadID != nil {
		activeLeadID = conv.LeadID
	}

	if activeLeadID == nil {
		var campaignID uuid.UUID
		var fitnessPlans []string
		errCampaign := tx.QueryRow(ctx, `
			SELECT id, fitness_plans FROM campaigns
			WHERE studio_id = $1 AND active = true
			ORDER BY created_at DESC LIMIT 1
		`, studioID).Scan(&campaignID, &fitnessPlans)
		if errCampaign != nil {
			_ = tx.QueryRow(ctx, `
				SELECT id, fitness_plans FROM campaigns WHERE studio_id = $1 LIMIT 1
			`, studioID).Scan(&campaignID, &fitnessPlans)
		}
		if campaignID == uuid.Nil {
			// No campaign for this studio yet — skip lead auto-create rather
			// than fail the whole transaction (leads.campaign_id is NOT
			// NULL). Matches HandleInboundWAWeb's same guard.
			slog.Warn("no campaign exists for studio, skipping tg-web lead auto-create", "studio_id", studioID)
		} else {
			defaultPlan := "Trial Class"
			if len(fitnessPlans) > 0 {
				defaultPlan = fitnessPlans[0]
			}
			// Blank rather than the raw Telegram chat ID, not a real name.
			leadName := displayName
			leadID := uuid.New()
			_, err = tx.Exec(ctx, `
				INSERT INTO leads (id, studio_id, campaign_id, name, first_name, last_name,
				                   email, phone, fitness_plan, status, source,
				                   auto_contact_stage, created_at, updated_at)
				VALUES ($1,$2,$3,$4,$5,'', '',$6,$7,'contacted','telegram_mtproto','awaiting_options',now(),now())
			`, leadID, studioID, campaignID, leadName, leadName, chatID, defaultPlan)
			if err != nil {
				return fmt.Errorf("auto-create tg-web lead: %w", err)
			}
			activeLeadID = &leadID
		}
	}

	if activeLeadID != nil {
		if identity.LeadID == nil {
			_, _ = tx.Exec(ctx, `UPDATE contact_identities SET lead_id=$2 WHERE id=$1`, identity.ID, *activeLeadID)
			identity.LeadID = activeLeadID
		}
		if conv.LeadID == nil {
			_, _ = tx.Exec(ctx, `UPDATE conversations SET lead_id=$2 WHERE id=$1`, conv.ID, *activeLeadID)
			conv.LeadID = activeLeadID
		}
	}

	// fromMe means this was typed directly into Telegram on the linked
	// account rather than sent through this platform — record as outbound.
	// A fromMe message that's actually the live echo of something our own
	// outbound worker already sent (see tgWebSender.SendText) dedupes
	// naturally on externalID via InsertMessage's ON CONFLICT DO NOTHING.
	direction := DirectionInbound
	sourceKind := SourceCustomer
	if fromMe {
		direction = DirectionOutbound
		sourceKind = SourceStudioUser
	}
	stored, err := s.repo.InsertMessage(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       studioID,
		Direction:      direction,
		SourceKind:     sourceKind,
		Body:           body,
		Attachments:    attachments,
		ExternalID:     externalID,
		SentAt:         sentAt,
	})
	if err != nil {
		return err
	}

	if !fromMe {
		if err := s.processInboundLeadAutomation(ctx, tx, studioID, conv, stored, body); err != nil {
			return fmt.Errorf("inbound lead automation: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	if stored != nil {
		evtKind := EvtMessageReceived
		if fromMe {
			evtKind = EvtMessageSent
		}
		s.bus.Publish(ctx, Event{
			Kind:           evtKind,
			StudioID:       studioID,
			ConversationID: conv.ID,
			MessageID:      &stored.ID,
		})
	}
	return nil
}

// HandleInboundTGWebBackfill imports historical messages from a QR-linked
// Telegram chat. Mirrors HandleInboundWAWebBackfill's contract: no AI/lead
// automation, uses InsertMessageBackfill so unread counts/last-message
// snapshots can't be corrupted, and never auto-creates a lead for a contact
// that doesn't already have one.
func (s *Service) HandleInboundTGWebBackfill(ctx context.Context, studioID uuid.UUID, msgs []BackfillMessage, contactDisplayName string) (int, error) {
	if len(msgs) == 0 {
		return 0, nil
	}
	channel, err := s.repo.GetActiveChannelByKind(ctx, studioID, KindTelegramMTProto)
	if errors.Is(err, ErrNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("look up telegram_mtproto channel: %w", err)
	}

	imported := 0
	for _, m := range msgs {
		inserted, err := s.handleTGWebBackfillOne(ctx, studioID, channel.ID, m, contactDisplayName)
		if err != nil {
			return imported, err
		}
		if inserted {
			imported++
		}
	}
	return imported, nil
}

func (s *Service) handleTGWebBackfillOne(ctx context.Context, studioID, channelID uuid.UUID, m BackfillMessage, contactDisplayName string) (bool, error) {
	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return false, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	displayName := m.From
	if contactDisplayName != "" {
		displayName = contactDisplayName
	}
	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, studioID, IdentityTelegramChatID, m.From, displayName)
	if err != nil {
		return false, err
	}

	conv, err := s.repo.FindOrCreateConversation(ctx, tx, studioID, channelID, identity.ID, m.From)
	if err != nil {
		return false, err
	}

	sentAt := time.Now().UTC()
	if m.Timestamp > 0 {
		sentAt = time.Unix(m.Timestamp, 0).UTC()
	}
	direction := DirectionInbound
	sourceKind := SourceCustomer
	if m.FromMe {
		direction = DirectionOutbound
		sourceKind = SourceStudioUser
	}

	stored, err := s.repo.InsertMessageBackfill(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       studioID,
		Direction:      direction,
		SourceKind:     sourceKind,
		Body:           m.Text,
		ExternalID:     m.MessageID,
		SentAt:         sentAt,
	})
	if err != nil {
		return false, err
	}

	if err := tx.Commit(ctx); err != nil {
		return false, fmt.Errorf("commit: %w", err)
	}
	return stored != nil, nil
}

// BackfillMessage is one historical message pulled from a QR-linked chat
// (WhatsApp Web or Telegram) after the session connects. fromMe
// distinguishes messages the studio previously sent (outbound) from ones
// the customer sent (inbound). For WA-Web, From is a WhatsApp JID; for
// tg-web, it's a Telegram chat ID.
type BackfillMessage struct {
	From      string
	Text      string
	MessageID string
	Timestamp int64
	FromMe    bool
}

// HandleInboundWAWebBackfill imports historical WhatsApp Web messages for a
// single chat. It reuses the same identity/conversation resolution as
// HandleInboundWAWeb, but deliberately:
//   - never calls processInboundLeadAutomation (a backfill must never trigger
//     the AI auto-reply or lead-stage engine against old, already-resolved
//     conversations),
//   - uses InsertMessageBackfill so unread counts and last-message snapshots
//     can't be corrupted by out-of-order or old data,
//   - does not auto-create a lead for contacts that have none — old chats
//     with no existing lead are still imported and visible in the inbox,
//     but importing history alone should not spawn a phantom lead.
//
// contactDisplayName is the contact's real WhatsApp display name, pulled
// from the same history-sync payload as the messages (see sessions.js's
// messaging-history.set handler) — empty if WhatsApp didn't supply one for
// this chat. Populates contact_identities.display_name, and — only if a lead
// already exists for this contact and is still carrying its auto-create
// placeholder name — fixes that name up too (see UpdateLeadNameIfPlaceholder).
// Still never creates a lead itself, matching this function's existing
// no-phantom-leads contract below.
func (s *Service) HandleInboundWAWebBackfill(ctx context.Context, studioID uuid.UUID, msgs []BackfillMessage, contactDisplayName string) (int, error) {
	if len(msgs) == 0 {
		return 0, nil
	}
	channel, err := s.repo.GetActiveChannelByKind(ctx, studioID, KindWhatsAppWeb)
	if errors.Is(err, ErrNotFound) {
		// The channel can be mid-reconnect (status briefly not 'active') while
		// Baileys is still flushing buffered history for the same session —
		// falling back to the most recently connected channel of this kind
		// avoids silently dropping real history that was already fetched from
		// WhatsApp. See the investigation that found this exact gap: backfill
		// reported "done" with 0 messages imported despite wa-web logging
		// hundreds of buffered messages received.
		channel, err = s.repo.GetMostRecentChannelByKind(ctx, studioID, KindWhatsAppWeb)
		if errors.Is(err, ErrNotFound) {
			slog.Warn("wa-web backfill: no whatsapp_web channel found at all, dropping history batch", "studio_id", studioID, "message_count", len(msgs))
			return 0, nil
		}
	}
	if err != nil {
		return 0, fmt.Errorf("look up whatsapp_web channel: %w", err)
	}

	imported := 0
	for _, m := range msgs {
		inserted, err := s.handleWAWebBackfillOne(ctx, studioID, channel.ID, m, contactDisplayName)
		if err != nil {
			return imported, err
		}
		if inserted {
			imported++
		}
	}
	return imported, nil
}

// handleWAWebBackfillOne imports a single historical message and reports
// whether a new row was actually inserted (false if it was already imported —
// dedupe is keyed on the WhatsApp message ID).
func (s *Service) handleWAWebBackfillOne(ctx context.Context, studioID, channelID uuid.UUID, m BackfillMessage, contactDisplayName string) (bool, error) {
	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return false, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// displayName is left blank when history sync didn't supply a real name
	// for this chat (contactDisplayName == "") — NOT filled with the raw
	// phone digits. FindOrCreateIdentity only ever writes display_name once
	// (when it's currently empty), so defaulting to the phone number here
	// would permanently lock the identity to showing a number, even once a
	// real name arrives later via a live message's pushName or the
	// contact-name-only sync.
	displayName := contactDisplayName
	numericPart := m.From
	if idx := strings.Index(m.From, "@"); idx > 0 {
		numericPart = m.From[:idx]
	}
	identityKey := m.From
	if strings.HasSuffix(m.From, "@c.us") {
		var lidValue string
		_ = tx.QueryRow(ctx, `
			SELECT value FROM contact_identities
			WHERE studio_id = $1 AND kind = 'phone' AND value LIKE $2
			LIMIT 1
		`, studioID, numericPart+"%@lid").Scan(&lidValue)
		if lidValue != "" {
			identityKey = lidValue
		}
	}
	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, studioID, IdentityPhone, identityKey, displayName)
	if err != nil {
		return false, err
	}

	// Backfill never creates a lead (see the no-phantom-leads contract in the
	// doc comment above), but if one already exists for this contact — e.g.
	// imported from a Google Sheet, or created on an earlier live message —
	// and it's still carrying the phone-digits placeholder name, this is a
	// real learned name and should replace it.
	if identity.LeadID != nil && contactDisplayName != "" {
		if err := s.repo.UpdateLeadNameIfPlaceholder(ctx, tx, *identity.LeadID, contactDisplayName); err != nil {
			return false, fmt.Errorf("sync wa-web backfill lead name: %w", err)
		}
	}

	conv, err := s.repo.FindOrCreateConversation(ctx, tx, studioID, channelID, identity.ID, identityKey)
	if err != nil {
		return false, err
	}

	sentAt := time.Now().UTC()
	if m.Timestamp > 0 {
		sentAt = time.Unix(m.Timestamp, 0).UTC()
	}
	direction := DirectionInbound
	sourceKind := SourceCustomer
	if m.FromMe {
		direction = DirectionOutbound
		sourceKind = SourceStudioUser
	}

	stored, err := s.repo.InsertMessageBackfill(ctx, tx, CreateMessageInput{
		ConversationID: conv.ID,
		StudioID:       studioID,
		Direction:      direction,
		SourceKind:     sourceKind,
		Body:           m.Text,
		ExternalID:     m.MessageID,
		SentAt:         sentAt,
	})
	if err != nil {
		return false, err
	}

	if err := tx.Commit(ctx); err != nil {
		return false, fmt.Errorf("commit: %w", err)
	}
	return stored != nil, nil
}

// HandleWAWebContactName records a display name for a WhatsApp contact that
// wa-web's history sync knows about but has no message history to attach it
// to (e.g. a saved phone contact with no chat yet, or a chat whose only
// messages were media/stickers that handleWAWebBackfillOne's text-only
// import skips). Without this, such contacts would show up in the inbox
// contact list — or never show up at all — with nothing but a raw phone
// number, even though WhatsApp already told us their real name during sync.
//
// Deliberately does not create a conversation or a lead — same
// no-phantom-leads contract as HandleInboundWAWebBackfill — it only ever
// upserts the contact_identities row (and fixes up an already-existing
// lead's placeholder name, exactly like the backfill path does).
func (s *Service) HandleWAWebContactName(ctx context.Context, studioID uuid.UUID, jid, displayName string) error {
	displayName = strings.TrimSpace(displayName)
	if jid == "" || displayName == "" {
		return nil
	}

	tx, err := s.repo.Pool().BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	numericPart := jid
	if idx := strings.Index(jid, "@"); idx > 0 {
		numericPart = jid[:idx]
	}
	identityKey := jid
	if strings.HasSuffix(jid, "@c.us") {
		var lidValue string
		_ = tx.QueryRow(ctx, `
			SELECT value FROM contact_identities
			WHERE studio_id = $1 AND kind = 'phone' AND value LIKE $2
			LIMIT 1
		`, studioID, numericPart+"%@lid").Scan(&lidValue)
		if lidValue != "" {
			identityKey = lidValue
		}
	}

	identity, err := s.repo.FindOrCreateIdentity(ctx, tx, studioID, IdentityPhone, identityKey, displayName)
	if err != nil {
		return err
	}
	if identity.LeadID != nil {
		if err := s.repo.UpdateLeadNameIfPlaceholder(ctx, tx, *identity.LeadID, displayName); err != nil {
			return fmt.Errorf("sync wa-web contact-name lead name: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return nil
}

// HandleStatus updates an outbound message's delivery state when Meta tells
// us it was delivered/read/failed. Looked up by Meta wamid.
func (s *Service) HandleStatus(ctx context.Context, st channels.WhatsAppWebhookStatus) error {
	if st.ID == "" || st.Status == "" {
		return nil
	}
	ts := channels.ParseTimestamp(st.Timestamp)
	var studioID, convID, msgID uuid.UUID
	var err error
	switch st.Status {
	case "delivered":
		err = s.repo.Pool().QueryRow(ctx, `
			UPDATE messages SET delivered_at = $2, status = 'delivered'
			WHERE external_id = $1 AND direction = 'outbound'
			RETURNING id, conversation_id, studio_id
		`, st.ID, ts).Scan(&msgID, &convID, &studioID)
	case "read":
		err = s.repo.Pool().QueryRow(ctx, `
			UPDATE messages SET read_at = $2, status = 'read'
			WHERE external_id = $1 AND direction = 'outbound'
			RETURNING id, conversation_id, studio_id
		`, st.ID, ts).Scan(&msgID, &convID, &studioID)
	case "failed":
		err = s.repo.Pool().QueryRow(ctx, `
			UPDATE messages SET status = 'failed' WHERE external_id = $1 AND direction = 'outbound'
			RETURNING id, conversation_id, studio_id
		`, st.ID).Scan(&msgID, &convID, &studioID)
	default:
		return nil
	}
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil // no matching outbound message — nothing to notify
		}
		return err
	}
	s.bus.Publish(ctx, Event{Kind: EvtMessageStatusUpdated, StudioID: studioID, ConversationID: convID, MessageID: &msgID})
	return nil
}

// HandleWAWebStatus is HandleStatus's WA-Web equivalent — Baileys' message
// IDs aren't globally unique like Meta's wamid, so this also scopes by
// studio_id.
func (s *Service) HandleWAWebStatus(ctx context.Context, studioID uuid.UUID, messageID, status string) error {
	if messageID == "" || status == "" {
		return nil
	}
	var convID, msgID uuid.UUID
	var err error
	switch status {
	case "delivered":
		err = s.repo.Pool().QueryRow(ctx, `
			UPDATE messages SET delivered_at = now(), status = 'delivered'
			WHERE external_id = $1 AND studio_id = $2 AND direction = 'outbound'
			RETURNING id, conversation_id
		`, messageID, studioID).Scan(&msgID, &convID)
	case "read":
		err = s.repo.Pool().QueryRow(ctx, `
			UPDATE messages SET read_at = now(), status = 'read'
			WHERE external_id = $1 AND studio_id = $2 AND direction = 'outbound'
			RETURNING id, conversation_id
		`, messageID, studioID).Scan(&msgID, &convID)
	case "failed":
		err = s.repo.Pool().QueryRow(ctx, `
			UPDATE messages SET status = 'failed' WHERE external_id = $1 AND studio_id = $2 AND direction = 'outbound'
			RETURNING id, conversation_id
		`, messageID, studioID).Scan(&msgID, &convID)
	default:
		return nil
	}
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	}
	s.bus.Publish(ctx, Event{Kind: EvtMessageStatusUpdated, StudioID: studioID, ConversationID: convID, MessageID: &msgID})
	return nil
}

// ============================================================
// Outbound (called by the UI via REST → enqueues)
// ============================================================

type SendInput struct {
	StudioID       uuid.UUID
	ConversationID uuid.UUID
	UserID         uuid.UUID // who in the studio is sending
	Body           string
	Attachments    []Attachment
}

// EnqueueReply queues a manual reply on an existing conversation. Worker
// dispatches via the channel adapter. Returns the job id so the UI can
// optimistically render.
func (s *Service) EnqueueReply(ctx context.Context, in SendInput) (int64, error) {
	in.Body = strings.TrimSpace(in.Body)
	if in.Body == "" && len(in.Attachments) == 0 {
		return 0, errors.New("body or attachments are required")
	}
	conv, err := s.repo.GetConversation(ctx, in.StudioID, in.ConversationID)
	if err != nil {
		return 0, err
	}
	if conv.Status == ConvClosed {
		return 0, errors.New("conversation is closed")
	}
	id, err := s.repo.EnqueueOutbound(ctx, OutboundJob{
		StudioID:       in.StudioID,
		ConversationID: in.ConversationID,
		Body:           in.Body,
		Attachments:    in.Attachments,
		SourceKind:     SourceStudioUser,
		SourceUserID:   &in.UserID,
		ScheduledFor:   time.Now().UTC(),
	})
	if err != nil {
		return 0, err
	}

	// A human just replied to this lead — clear any pending "needs manual
	// followup" flag (set by SendTrialPaymentLink when trial payment
	// collection is disabled for this studio). Best-effort: a failure here
	// shouldn't fail the reply that was just sent.
	if conv.LeadID != nil {
		_ = s.repo.SetLeadNeedsManualFollowup(ctx, *conv.LeadID, false)
	}

	// A human has taken over — cancel any other pending automated send for this
	// conversation so it doesn't land on top of the reply just sent.
	if _, err := s.repo.CancelPendingAutomatedJobsForConversation(ctx, in.StudioID, in.ConversationID); err != nil {
		slog.Warn("manual reply: failed to cancel pending automated jobs", "conversation_id", in.ConversationID, "err", err)
	}

	s.bus.Publish(ctx, Event{
		Kind:           EvtOutboundJobEnqueued,
		StudioID:       in.StudioID,
		ConversationID: in.ConversationID,
	})

	return id, nil
}

// ============================================================
// Listing / reading (REST endpoints call these)
// ============================================================

func (s *Service) ListConversations(ctx context.Context, studioID uuid.UUID, f ListConversationsFilter) ([]Conversation, int, error) {
	return s.repo.ListConversations(ctx, studioID, f)
}

func (s *Service) GetConversation(ctx context.Context, studioID, id uuid.UUID) (*Conversation, error) {
	return s.repo.GetConversation(ctx, studioID, id)
}

func (s *Service) ListMessages(ctx context.Context, studioID, conversationID uuid.UUID, limit int, before *time.Time) ([]Message, error) {
	return s.repo.ListMessages(ctx, studioID, conversationID, limit, before)
}

func (s *Service) MarkRead(ctx context.Context, studioID, conversationID uuid.UUID) error {
	if err := s.repo.MarkConversationRead(ctx, studioID, conversationID); err != nil {
		return err
	}
	s.bus.Publish(ctx, Event{
		Kind:           EvtConversationUpdated,
		StudioID:       studioID,
		ConversationID: conversationID,
	})
	return nil
}

// DeleteMessage requests a real WhatsApp "delete for everyone" (not a local
// hide) for one message. Only ever possible for: a whatsapp_web
// conversation (no equivalent exists on any other channel today — Meta
// Cloud API, Twilio, Telegram bot/MTProto all lack a usable delete-for-
// everyone capability, see apps/wa-web/src/sessions.js's deleteMessage doc
// comment), an outbound message (WhatsApp's protocol has no mechanism to
// delete a message the OTHER party sent, for anyone, ever — not a
// limitation this code could lift), and only within whatever time window
// WhatsApp's own servers currently enforce (not something this code
// controls or can predict — surfaced here as whatever error wa-web's call
// returns). The local database row is only marked deleted (body cleared)
// AFTER WhatsApp itself confirms the delete — never optimistically, so a
// rejected/expired-window delete never desyncs this inbox from reality.
func (s *Service) DeleteMessage(ctx context.Context, studioID, conversationID, messageID uuid.UUID) error {
	msg, err := s.repo.GetMessageByID(ctx, studioID, messageID)
	if err != nil {
		return err
	}
	if msg.ConversationID != conversationID {
		return fmt.Errorf("message does not belong to this conversation")
	}
	if msg.DeletedAt != nil {
		return fmt.Errorf("message already deleted")
	}
	if msg.Direction != DirectionOutbound {
		return fmt.Errorf("only messages sent by this studio can be deleted — WhatsApp has no way to delete a message the other person sent")
	}
	if msg.ExternalID == "" {
		return fmt.Errorf("message has no WhatsApp message ID on file, can't request a delete")
	}

	conv, err := s.repo.GetConversation(ctx, studioID, conversationID)
	if err != nil {
		return err
	}
	if conv.ChannelKind != KindWhatsAppWeb {
		return fmt.Errorf("deleting messages isn't supported on this channel (%s) yet — only WhatsApp (QR-linked) conversations support it", conv.ChannelKind)
	}

	if err := waWebDeleteMessage(ctx, studioID, conv.ContactValue, msg.ExternalID); err != nil {
		return fmt.Errorf("whatsapp rejected the delete request (likely outside its time window): %w", err)
	}

	if err := s.repo.MarkMessageDeleted(ctx, studioID, messageID); err != nil {
		return err
	}
	s.bus.Publish(ctx, Event{
		Kind:           EvtConversationUpdated,
		StudioID:       studioID,
		ConversationID: conversationID,
	})
	return nil
}

// SetStarred toggles the shared, studio-wide starred flag and publishes an
// update event so every staff member's inbox reflects the change live,
// instead of each browser tracking its own (previously localStorage-only)
// starred state.
func (s *Service) SetStarred(ctx context.Context, studioID, conversationID uuid.UUID, starred bool) error {
	if err := s.repo.SetConversationStarred(ctx, studioID, conversationID, starred); err != nil {
		return err
	}
	s.bus.Publish(ctx, Event{
		Kind:           EvtConversationUpdated,
		StudioID:       studioID,
		ConversationID: conversationID,
	})
	return nil
}

func (s *Service) CloseConversation(ctx context.Context, studioID, conversationID uuid.UUID) error {
	if err := s.repo.CloseConversation(ctx, studioID, conversationID); err != nil {
		return err
	}
	s.bus.Publish(ctx, Event{
		Kind:           EvtConversationUpdated,
		StudioID:       studioID,
		ConversationID: conversationID,
	})
	return nil
}

// ============================================================
// message_templates
// ============================================================

func (s *Service) ListTemplates(ctx context.Context, studioID uuid.UUID) ([]MessageTemplate, error) {
	return s.repo.ListTemplates(ctx, studioID)
}

func (s *Service) CreateTemplate(ctx context.Context, studioID uuid.UUID, name, body string, channelKinds []string, attachments []Attachment) (*MessageTemplate, error) {
	name = strings.TrimSpace(name)
	body = strings.TrimSpace(body)
	if name == "" {
		return nil, errors.New("template name is required")
	}
	if body == "" {
		return nil, errors.New("template body is required")
	}
	mt := &MessageTemplate{
		StudioID:     studioID,
		Name:         name,
		Body:         body,
		ChannelKinds: channelKinds,
		Attachments:  attachments,
	}
	if err := s.repo.CreateTemplate(ctx, mt); err != nil {
		return nil, err
	}
	return mt, nil
}

func (s *Service) DeleteTemplate(ctx context.Context, studioID, id uuid.UUID) error {
	return s.repo.DeleteTemplate(ctx, studioID, id)
}

func (s *Service) UpdateTemplate(ctx context.Context, studioID, id uuid.UUID, name, body string, channelKinds []string, attachments []Attachment) (*MessageTemplate, error) {
	name = strings.TrimSpace(name)
	body = strings.TrimSpace(body)
	if name == "" {
		return nil, errors.New("template name is required")
	}
	if body == "" {
		return nil, errors.New("template body is required")
	}
	mt := &MessageTemplate{
		ID:           id,
		StudioID:     studioID,
		Name:         name,
		Body:         body,
		ChannelKinds: channelKinds,
		Attachments:  attachments,
	}
	if err := s.repo.UpdateTemplate(ctx, mt); err != nil {
		return nil, err
	}
	return mt, nil
}

// ============================================================
// trigger_links
// ============================================================

func (s *Service) ListTriggerLinks(ctx context.Context, studioID uuid.UUID) ([]TriggerLink, error) {
	return s.repo.ListTriggerLinks(ctx, studioID)
}

// ListColdLeads returns leads the automation contacted but who never
// replied — see Repo.ListColdLeads for the exact "cold" definition.
func (s *Service) ListColdLeads(ctx context.Context, studioID uuid.UUID) ([]ColdLead, error) {
	return s.repo.ListColdLeads(ctx, studioID)
}

// GetEscalationStats returns the Dashboard's escalated/resolved KPI snapshot
// — see Repo.GetEscalationStats.
func (s *Service) GetEscalationStats(ctx context.Context, studioID uuid.UUID) (EscalationStats, error) {
	escalated, resolved, err := s.repo.GetEscalationStats(ctx, studioID)
	if err != nil {
		return EscalationStats{}, err
	}
	return EscalationStats{Escalated: escalated, Resolved: resolved}, nil
}

// ReEngageColdLeads resends an opening greeting to each given lead and
// resets their automation stage to awaiting_interest — the same "reply 1 for
// trial / 2 for membership" entry point a brand-new lead gets, mirroring
// autocontact_worker's initial-contact flow (greeting template + follow-up
// cascade) rather than inventing a separate message. Best-effort per lead:
// one lead failing (e.g. no conversation on record) doesn't stop the rest.
// Returns how many were actually re-sent.
//
// overrideTemplateID / overrideMessage customize what gets sent instead of
// the studio's plain greeting_message, and are remembered for next time.
func (s *Service) ReEngageColdLeads(ctx context.Context, studioID uuid.UUID, conversationIDs []uuid.UUID, overrideMessage string, overrideTemplateID *uuid.UUID) (int, error) {
	hasOverride := overrideTemplateID != nil || strings.TrimSpace(overrideMessage) != ""
	var overrideText string
	if hasOverride {
		resolved, err := resolveFollowupText(ctx, s.repo, studioID, FollowupStep{TemplateID: overrideTemplateID, MessageTemplate: overrideMessage})
		if err != nil {
			return 0, fmt.Errorf("resolve re-engage override: %w", err)
		}
		overrideText = resolved
		if err := s.repo.UpsertReengagePrefs(ctx, studioID, overrideMessage, overrideTemplateID); err != nil {
			slog.Warn("re-engage: save prefs failed", "studio_id", studioID, "err", err)
		}
	}

	sent := 0
	for _, convID := range conversationIDs {
		cl, err := s.repo.GetColdLeadContext(ctx, studioID, convID)
		if err != nil {
			slog.Warn("re-engage: skipping conversation", "conversation_id", convID, "err", err)
			continue
		}

		// Backfilled WhatsApp Web history has no lead at all (deliberate
		// no-phantom-leads import contract — see HandleInboundWAWebBackfill)
		// so it never shows up in the Pipeline. Actively re-engaging is a
		// deliberate outreach decision, not passive import, so mint a real
		// lead now — otherwise the message goes out but the contact stays
		// invisible everywhere except the Cold column itself.
		if cl.LeadID == nil {
			newLeadID, err := s.repo.CreateLeadFromColdConversation(ctx, studioID, convID)
			if err != nil {
				slog.Warn("re-engage: failed to create lead for cold conversation", "conversation_id", convID, "err", err)
			} else {
				cl.LeadID = &newLeadID
				cl.LeadStatus = "contacted"
			}
		}

		// Backfilled WhatsApp Web history imports with ai_enabled=false by
		// default (a deliberate safety default so the AI doesn't auto-reply
		// to old history on connect) — re-engaging means we're actively
		// starting a new conversation with them, so turn it on now, or any
		// reply they send back would just sit there unanswered.
		if err := s.repo.SetConversationAIEnabled(ctx, studioID, convID, true); err != nil {
			slog.Warn("re-engage: failed to enable AI for conversation", "conversation_id", convID, "err", err)
		}

		studio := &studios.Studio{Name: cl.StudioName, GreetingMessage: cl.StudioGreeting}
		lead := leads.Lead{Name: cl.ContactName, Status: leads.LeadStatus(cl.LeadStatus)}
		template := overrideText
		if !hasOverride {
			template = studio.GreetingMessage
			if template == "" {
				template = defaultGreetingTemplate
			}
		}
		body := renderGreeting(template, studio, lead)
		refKey := "conv:" + convID.String()
		if cl.LeadID != nil {
			refKey = "lead:" + cl.LeadID.String()
		}

		if _, err := s.repo.EnqueueOutbound(ctx, OutboundJob{
			StudioID:       studioID,
			ConversationID: cl.ConversationID,
			Body:           body,
			SourceKind:     SourceAutomation,
			SourceRef:      fmt.Sprintf("%s:re_engage", refKey),
			ScheduledFor:   time.Now().UTC(),
		}); err != nil {
			slog.Warn("re-engage: enqueue failed", "conversation_id", convID, "err", err)
			continue
		}
		// cl.LeadID is only still nil here if lead creation above failed.
		if cl.LeadID != nil {
			if err := s.repo.MarkLeadContacted(ctx, *cl.LeadID); err != nil {
				slog.Warn("re-engage: mark contacted failed", "lead_id", *cl.LeadID, "err", err)
			}
		}

		// Re-schedule the same no-reply follow-up cascade a fresh lead gets,
		// so this isn't a one-off message with no further nudge if they stay
		// quiet again.
		steps, err := s.repo.ListFollowupSteps(ctx, studioID)
		if err != nil {
			slog.Warn("re-engage: load followup steps failed", "studio_id", studioID, "err", err)
		}
		for _, step := range steps {
			text, err := resolveFollowupText(ctx, s.repo, studioID, step)
			if err != nil {
				slog.Warn("re-engage: resolve followup text failed", "conversation_id", convID, "step", step.StepOrder, "err", err)
				continue
			}
			stepBody := renderGreeting(text, studio, lead)
			if _, err := s.repo.EnqueueOutbound(ctx, OutboundJob{
				StudioID:       studioID,
				ConversationID: cl.ConversationID,
				Body:           stepBody,
				SourceKind:     SourceAutomation,
				SourceRef:      fmt.Sprintf("%s:re_engage_followup:%d", refKey, step.StepOrder),
				ScheduledFor:   time.Now().UTC().Add(time.Duration(step.DelayMinutes) * time.Minute),
			}); err != nil {
				slog.Warn("re-engage: schedule followup failed", "conversation_id", convID, "step", step.StepOrder, "err", err)
			}
		}

		// Clear the cold flag right away instead of waiting for the
		// scanner's next tick — the admin just took the re-engage action, so
		// the Pipeline should reflect it on the very next refresh.
		if err := s.repo.ClearColdStatus(ctx, studioID, cl.ConversationID); err != nil {
			slog.Warn("re-engage: clear cold status failed", "conversation_id", cl.ConversationID, "err", err)
		}

		sent++
	}
	return sent, nil
}

// MoveColdLeadToStatus handles a Cold Leads card being dragged into another
// Pipeline column. Same lazy lead-creation as ReEngageColdLeads — a
// backfilled conversation with no lead gets one minted on the spot (this is
// an even more deliberate action than re-engaging: the admin is explicitly
// placing them in the funnel), then the status update applies to that lead
// like any normal drag-and-drop move.
func (s *Service) MoveColdLeadToStatus(ctx context.Context, studioID, conversationID uuid.UUID, status string) (uuid.UUID, error) {
	cl, err := s.repo.GetColdLeadContext(ctx, studioID, conversationID)
	if err != nil {
		return uuid.Nil, err
	}
	leadID := cl.LeadID
	if leadID == nil {
		newLeadID, err := s.repo.CreateLeadFromColdConversation(ctx, studioID, conversationID)
		if err != nil {
			return uuid.Nil, err
		}
		leadID = &newLeadID
	}
	if err := s.repo.SetLeadStatus(ctx, studioID, *leadID, status); err != nil {
		return uuid.Nil, err
	}
	if err := s.repo.ClearColdStatus(ctx, studioID, conversationID); err != nil {
		slog.Warn("move cold lead: clear cold status failed", "conversation_id", conversationID, "err", err)
	}
	return *leadID, nil
}

func (s *Service) GetColdLeadThresholds(ctx context.Context, studioID uuid.UUID) (neverRepliedDays, stalledDays int, err error) {
	return s.repo.GetColdLeadThresholds(ctx, studioID)
}

func (s *Service) SetColdLeadThresholds(ctx context.Context, studioID uuid.UUID, neverRepliedDays, stalledDays int) error {
	return s.repo.SetColdLeadThresholds(ctx, studioID, neverRepliedDays, stalledDays)
}

func (s *Service) GetAIActiveHours(ctx context.Context, studioID uuid.UUID) (AIActiveHoursConfig, error) {
	return s.repo.GetAIActiveHours(ctx, studioID)
}

func (s *Service) SetAIActiveHours(ctx context.Context, studioID uuid.UUID, enabled bool, start, end, timezone string) error {
	return s.repo.SetAIActiveHours(ctx, studioID, enabled, start, end, timezone)
}

func (s *Service) CreateTriggerLink(ctx context.Context, studioID uuid.UUID, name, url string) (*TriggerLink, error) {
	name = strings.TrimSpace(name)
	url = strings.TrimSpace(url)
	if name == "" {
		return nil, errors.New("trigger link name is required")
	}
	if url == "" {
		return nil, errors.New("trigger link target url is required")
	}
	tl := &TriggerLink{
		StudioID: studioID,
		Name:     name,
		URL:      url,
	}
	if err := s.repo.CreateTriggerLink(ctx, tl); err != nil {
		return nil, err
	}
	return tl, nil
}

func (s *Service) DeleteTriggerLink(ctx context.Context, studioID, id uuid.UUID) error {
	return s.repo.DeleteTriggerLink(ctx, studioID, id)
}

func (s *Service) UpdateTriggerLink(ctx context.Context, studioID, id uuid.UUID, name, url string) (*TriggerLink, error) {
	name = strings.TrimSpace(name)
	url = strings.TrimSpace(url)
	if name == "" {
		return nil, errors.New("trigger link name is required")
	}
	if url == "" {
		return nil, errors.New("trigger link target url is required")
	}
	tl := &TriggerLink{
		ID:       id,
		StudioID: studioID,
		Name:     name,
		URL:      url,
	}
	if err := s.repo.UpdateTriggerLink(ctx, tl); err != nil {
		return nil, err
	}
	return tl, nil
}

func (s *Service) GetTriggerLinkByID(ctx context.Context, id uuid.UUID) (*TriggerLink, error) {
	return s.repo.GetTriggerLinkByID(ctx, id)
}

func (s *Service) RecordTriggerLinkClick(ctx context.Context, linkID uuid.UUID, leadID *uuid.UUID) error {
	return s.repo.RecordTriggerLinkClick(ctx, linkID, leadID)
}

// ============================================================
// outbound_jobs / automated messages log
// ============================================================

func (s *Service) ListPendingJobs(ctx context.Context, studioID uuid.UUID) ([]PendingJobInfo, error) {
	return s.repo.ListPendingJobs(ctx, studioID)
}

func (s *Service) DeleteJob(ctx context.Context, studioID uuid.UUID, id int64) error {
	return s.repo.DeleteJob(ctx, studioID, id)
}

func (s *Service) TriggerJobNow(ctx context.Context, studioID uuid.UUID, id int64) error {
	return s.repo.SetJobScheduledForNow(ctx, studioID, id)
}

// RetryAllBlockedJobs re-queues every blocked job for a studio at once. See
// Repo.RetryAllBlockedJobs.
func (s *Service) RetryAllBlockedJobs(ctx context.Context, studioID uuid.UUID) (int, error) {
	return s.repo.RetryAllBlockedJobs(ctx, studioID)
}

func (s *Service) CreateJob(ctx context.Context, studioID uuid.UUID, conversationID uuid.UUID, body string, scheduledFor time.Time, attachments []Attachment) (int64, error) {
	body = strings.TrimSpace(body)
	if body == "" && len(attachments) == 0 {
		return 0, errors.New("message body or attachment is required")
	}
	if conversationID == uuid.Nil {
		return 0, errors.New("recipient conversation is required")
	}
	// Tagged SourceAutomation (not SourceStudioUser) even though a staff
	// member scheduled it: this is the "Manual Actions" bulk/scheduled-send
	// panel, not a live typed reply, so it counts against and is blocked by
	// the studio's WhatsApp daily automated-message cap the same as real
	// automation/AI sends (see OutboundWorker.dispatch). A live reply typed
	// directly in a conversation goes through EnqueueReply instead, which
	// keeps SourceStudioUser and is never capped.
	job := OutboundJob{
		StudioID:       studioID,
		ConversationID: conversationID,
		Body:           body,
		Attachments:    attachments,
		SourceKind:     SourceAutomation,
		ScheduledFor:   scheduledFor,
	}
	return s.repo.EnqueueOutbound(ctx, job)
}

func (s *Service) UpdateJob(ctx context.Context, studioID uuid.UUID, id int64, body string, scheduledFor time.Time, attachments []Attachment) error {
	body = strings.TrimSpace(body)
	if body == "" && len(attachments) == 0 {
		return errors.New("message body or attachment is required")
	}
	return s.repo.UpdateJob(ctx, studioID, id, body, scheduledFor, attachments)
}

func format12Hour(tm string) string {
	tm = strings.TrimSpace(tm)
	parsed, err := time.Parse("15:04", tm)
	if err != nil {
		if parsed12, err12 := time.Parse("03:04 PM", tm); err12 == nil {
			return parsed12.Format("03:04 PM")
		}
		if parsed12NoZero, err12NoZero := time.Parse("3:04 PM", tm); err12NoZero == nil {
			return parsed12NoZero.Format("03:04 PM")
		}
		return tm
	}
	return parsed.Format("03:04 PM")
}

func cleanPhoneNumber(in string) string {
	var sb strings.Builder
	for _, r := range in {
		if r >= '0' && r <= '9' {
			sb.WriteRune(r)
		}
	}
	s := sb.String()
	if len(s) == 10 {
		s = "91" + s
	}
	return s
}

// matchPlanIndex finds which plan a free-text reply refers to: an exact
// numbered choice ("2"), or the plan's name appearing in the message. Returns
// -1 if nothing matches clearly enough to act on.
func matchPlanIndex(text string, plans []Plan) int {
	selectedIndex := -1
	var matchedPlanLength int
	lowerText := strings.ToLower(text)
	for idx := range plans {
		choiceStr := fmt.Sprintf("%d", idx+1)
		cleanPlanName := strings.TrimSpace(strings.ReplaceAll(strings.ToLower(plans[idx].PlanName), "plan", ""))

		if text == choiceStr || strings.Contains(text, "choice_"+choiceStr) {
			return idx
		}

		if strings.Contains(lowerText, strings.ToLower(plans[idx].PlanName)) || (cleanPlanName != "" && strings.Contains(lowerText, cleanPlanName)) {
			if len(plans[idx].PlanName) > matchedPlanLength {
				selectedIndex = idx
				matchedPlanLength = len(plans[idx].PlanName)
			}
		}
	}
	return selectedIndex
}

// formatPlanReprompt lists the available plans under a lead-in line, used
// when a reply couldn't be matched to a specific plan.
func formatPlanReprompt(intro string, plans []Plan) string {
	var sb strings.Builder
	sb.WriteString(intro + "\n")
	for idx, p := range plans {
		sb.WriteString(fmt.Sprintf("%d. %s (S$ %.2f/%s)\n", idx+1, p.PlanName, float64(p.PriceSGD)/100.0, p.BillingCycle))
	}
	return sb.String()
}

// formatMoneyCents renders cents as "SGD 10.00" — matches the frontend's
// Intl.NumberFormat currency style (no $ sign for non-USD currencies).
func formatMoneyCents(amountCents int, currency string) string {
	if currency == "" {
		currency = "SGD"
	}
	return fmt.Sprintf("%s %.2f", strings.ToUpper(currency), float64(amountCents)/100)
}

// alreadyPaidBody tells a lead what they already paid for and when,
// instead of re-sending a payment link (and risking a second charge).
// kind is "trial" or "membership", only used in the fallback message when
// no user_subscriptions row is found (the purchased flag is set but the
// subscription record itself is missing — shouldn't happen, but the
// customer still shouldn't get billed twice over a data gap).
func alreadyPaidBody(ctx context.Context, repo *Repo, leadID uuid.UUID, firstName, kind string) string {
	sub, err := repo.GetLatestSubscriptionForLead(ctx, leadID)
	if err != nil || sub == nil {
		return fmt.Sprintf("Hi %s! Looks like your %s is already booked and paid for — no need to pay again. Let us know if something looks off and we'll sort it out. See you soon!", firstName, kind)
	}
	return fmt.Sprintf(
		"Hi %s! You're all set — you already paid %s for the %s plan on %s. No need to pay again! Let us know if something looks off and we'll sort it out.",
		firstName, formatMoneyCents(sub.AmountPaid, sub.Currency), sub.PlanName, sub.PaidAt.Format("2 Jan 2006"),
	)
}

// trialIneligibleBody tells a lead who has ever been a trialist (see
// leads.Lead.HasBeenTrialist) that they can't book another trial, and
// points them at membership instead — studio policy, not a bug: one trial
// per lead, lifetime, regardless of what their status moved on to since.
func trialIneligibleBody(firstName string) string {
	return fmt.Sprintf("Hi %s! So sorry, you're not able to book another trial once you've already been a trialist with us before — but we'd love to have you as a member! Want me to send over our membership rates?", firstName)
}

// escalateForManualMembership flags the lead and puts the conversation in
// the Inbox's Escalation tab — the same two-signal pattern
// SendTrialPaymentLink already uses when the Trial plan is inactive — for
// every membership fallback that dead-ends on a "team will reach out"
// placeholder (no active plans configured, matching a plan failed, etc.).
// Without this, that placeholder message goes out but nothing ever surfaces
// the conversation to a human, so it can sit unanswered indefinitely.
func (s *Service) escalateForManualMembership(ctx context.Context, studioID, convID, leadID uuid.UUID, reason string) {
	if err := s.repo.SetLeadNeedsManualFollowup(ctx, leadID, true); err != nil {
		slog.Error("escalate for manual membership: failed to flag lead", "lead", leadID, "err", err)
	}
	if err := s.EscalateAndNotify(ctx, studioID, convID, reason); err != nil {
		slog.Error("escalate for manual membership: failed to escalate conversation", "conv", convID, "err", err)
	}
}

// EscalateAndNotify is the one call site every "this needs a human" trigger
// goes through (decision-tree escalate_human node, explicit "talk to a
// human" phrase, low-confidence AI answer, billing complaint, inactive
// plan) — it marks the conversation, publishes the live-update event for
// the inbox UI exactly as before, and best-effort emails the studio.
//
// The email send never blocks or fails this call: it's fired from a
// detached goroutine (the inbound ctx may already be gone by the time SMTP
// responds) with its own timeout, and any error is only logged.
func (s *Service) EscalateAndNotify(ctx context.Context, studioID, convID uuid.UUID, reason string) error {
	if err := s.repo.EscalateConversation(ctx, studioID, convID, reason); err != nil {
		return err
	}
	s.bus.Publish(ctx, Event{Kind: EvtConversationEscalated, StudioID: studioID, ConversationID: convID, Reason: reason})

	if s.mailer != nil && s.mailer.Enabled() && s.studiosRepo != nil {
		go func() {
			tCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
			defer cancel()
			if err := s.sendEscalationEmail(tCtx, studioID, convID, reason); err != nil {
				slog.Warn("escalation alert email failed", "component", "escalation_email",
					"studio_id", studioID, "conversation_id", convID, "error", err.Error())
			}
		}()
	}
	return nil
}

// sendEscalationEmail builds and sends the alert — real last-few-messages
// transcript, not an AI summary (see mail.SendEscalationAlert's doc
// comment for why), so it works identically whether or not the studio has
// an AI provider configured.
func (s *Service) sendEscalationEmail(ctx context.Context, studioID, convID uuid.UUID, reason string) error {
	studio, err := s.studiosRepo.GetByID(ctx, studioID)
	if err != nil {
		return fmt.Errorf("get studio: %w", err)
	}
	if studio.ContactEmail == "" {
		return fmt.Errorf("studio has no contact email on file")
	}

	conv, err := s.repo.GetConversation(ctx, studioID, convID)
	if err != nil {
		return fmt.Errorf("get conversation: %w", err)
	}

	msgs, err := s.repo.ListMessages(ctx, studioID, convID, 6, nil)
	if err != nil {
		return fmt.Errorf("list messages: %w", err)
	}
	lines := make([]mail.EscalationMessageLine, 0, len(msgs))
	for _, m := range msgs {
		lines = append(lines, mail.EscalationMessageLine{FromLead: m.Direction == DirectionInbound, Body: m.Body})
	}

	link := fmt.Sprintf("%s/admin/studios/%s/inbox?tab=escalation&conversationId=%s",
		strings.TrimRight(s.frontendURL, "/"), studioID, convID)

	return s.mailer.SendEscalationAlert(
		studio.ContactEmail, studio.Name, conv.ContactDisplayName, conv.ContactValue, reason, lines, link,
	)
}

// buildPlanCheckoutBody creates a Stripe subscription checkout for the
// selected plan and returns the confirmation message to send. When
// oldSubscriptionID is non-empty (an existing member changing plans, not a
// new signup), it's tagged in the session metadata so the webhook cancels
// that subscription once the new one is confirmed — otherwise the customer
// would end up billed on both the old and new plan.
func (s *Service) buildPlanCheckoutBody(ctx context.Context, tx pgx.Tx, studioID, convID, leadID uuid.UUID, selectedPlan Plan, oldSubscriptionID string) string {
	secretKey, _, studioName, studioSlug, currency, errStripe := s.repo.GetStripeConfig(ctx, studioID)
	if errStripe != nil || secretKey == "" {
		s.escalateForManualMembership(ctx, studioID, convID, leadID,
			fmt.Sprintf("Can't send a membership payment link — Stripe isn't configured for this studio (plan: %s)", selectedPlan.PlanName))
		return "Thank you! Our team will reach out to you shortly."
	}

	var leadPhone, leadNameStr string
	_ = tx.QueryRow(ctx, "SELECT phone, name FROM leads WHERE id = $1", leadID).Scan(&leadPhone, &leadNameStr)

	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:3000"
	}

	// New signups go to the studio's own branded page (same design as the
	// trial page) instead of a hosted Stripe Checkout redirect — payment is
	// confirmed inline via publicCreatePlanPaymentIntent. Existing members
	// changing plans keep the Checkout Session path below, which already
	// knows how to swap the old subscription out once the new one confirms.
	if oldSubscriptionID == "" {
		detailsURL := fmt.Sprintf("%s/plan-details/%s?studio=%s&planId=%s", frontendURL, leadID.String(), studioSlug, selectedPlan.ID.String())
		tl := &TriggerLink{StudioID: studioID, Name: fmt.Sprintf("%s Plan - %s", selectedPlan.PlanName, leadNameStr), URL: detailsURL}
		linkURL := detailsURL
		if errLink := s.repo.CreateTriggerLink(ctx, tl); errLink == nil {
			linkURL = fmt.Sprintf("%s/api/v1/links/%s", frontendURL, tl.ID.String())
		}
		return fmt.Sprintf("Great choice! You selected the %s Plan. Here's your secure payment link:\n\n%s\n\nJust a couple of quick details and payment to get started!", selectedPlan.PlanName, linkURL)
	}

	sc := &client.API{}
	sc.Init(secretKey, nil)
	interval, intervalCount, recurring := billing.Resolve(selectedPlan.BillingCycle, selectedPlan.BillingInterval, int64(selectedPlan.BillingIntervalCount))
	lineItemPriceData := &stripe.CheckoutSessionLineItemPriceDataParams{
		Currency:   stripe.String(strings.ToLower(currency)),
		UnitAmount: stripe.Int64(int64(selectedPlan.PriceSGD)),
		ProductData: &stripe.CheckoutSessionLineItemPriceDataProductDataParams{
			Name: stripe.String(fmt.Sprintf("%s - %s Plan", studioName, selectedPlan.PlanName)),
		},
	}
	params := &stripe.CheckoutSessionParams{
		PaymentMethodTypes: stripe.StringSlice([]string{"card"}),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				PriceData: lineItemPriceData,
				Quantity:  stripe.Int64(1),
			},
		},
		SuccessURL: stripe.String(fmt.Sprintf("%s/payment-success?studio=%s&session_id={CHECKOUT_SESSION_ID}", frontendURL, studioSlug)),
		CancelURL:  stripe.String(fmt.Sprintf("%s/payment-cancelled?studio=%s", frontendURL, studioSlug)),
	}
	mode := "payment"
	var metadata map[string]string
	if leadPhone != "" {
		metadata = map[string]string{
			"customer_phone": leadPhone,
			"customer_name":  leadNameStr,
			"studio_id":      studioID.String(),
			"plan_id":        selectedPlan.ID.String(),
		}
		if oldSubscriptionID != "" {
			metadata["old_subscription_id"] = oldSubscriptionID
		}
		params.Metadata = metadata
	}
	if recurring {
		mode = "subscription"
		lineItemPriceData.Recurring = &stripe.CheckoutSessionLineItemPriceDataRecurringParams{
			Interval:      stripe.String(interval),
			IntervalCount: stripe.Int64(intervalCount),
		}
		if metadata != nil {
			params.SubscriptionData = &stripe.CheckoutSessionSubscriptionDataParams{Metadata: metadata}
		}
	}
	params.Mode = stripe.String(mode)

	session, errSess := sc.CheckoutSessions.New(params)
	if errSess == nil && session != nil && session.URL != "" {
		verb := "confirm your plan change"
		// Stripe's hosted Checkout URLs are extremely long (embedded, encoded
		// session state) — wrap it the same way SendTrialPaymentLink does so
		// WhatsApp shows a short, clean link instead.
		checkoutURL := session.URL
		tl := &TriggerLink{StudioID: studioID, Name: fmt.Sprintf("%s Plan - %s", selectedPlan.PlanName, leadNameStr), URL: checkoutURL}
		if errLink := s.repo.CreateTriggerLink(ctx, tl); errLink == nil {
			checkoutURL = fmt.Sprintf("%s/api/v1/links/%s", frontendURL, tl.ID.String())
		}
		return fmt.Sprintf("Great choice! You selected the %s Plan. To %s, please subscribe here:\n%s", selectedPlan.PlanName, verb, checkoutURL)
	}
	s.escalateForManualMembership(ctx, studioID, convID, leadID,
		fmt.Sprintf("Couldn't create a Stripe checkout session for the %s plan — customer picked it but no payment link could be generated", selectedPlan.PlanName))
	return "Thank you! Our team will reach out to you shortly to finalize your membership."
}

func (s *Service) processInboundLeadAutomation(ctx context.Context, tx pgx.Tx, studioID uuid.UUID, conv *Conversation, stored *Message, body string) error {
	if conv.LeadID == nil || stored == nil {
		return nil
	}
	// AI reply off means off — including this deterministic 1/2 stage machine
	// and the trial/booking payment link it sends. Previously this ran
	// regardless of ai_enabled (see the AI worker's own equivalent gate at
	// the top of processMessage), which meant a studio that turned AI off
	// for a conversation would still see an automatic booking link go out.
	if !conv.AIEnabled {
		return nil
	}
	var leadName, leadStatus, leadNotes, autoContactStage, studioSlug, campaignSlug string
	var slotsJSON []byte
	var timezone string
	var leadDND, leadTrialPurchased, leadTrialAttended bool
	err := tx.QueryRow(ctx, `
		SELECT l.name, l.status, l.notes, l.auto_contact_stage, s.slug, COALESCE(c.slug, ''), s.availability_slots, s.availability_timezone, l.dnd_enabled, l.trial_purchased, l.trial_attended
		FROM leads l
		JOIN studios s ON s.id = l.studio_id
		LEFT JOIN campaigns c ON c.id = l.campaign_id
		WHERE l.studio_id = $1 AND l.id = $2
	`, studioID, *conv.LeadID).Scan(&leadName, &leadStatus, &leadNotes, &autoContactStage, &studioSlug, &campaignSlug, &slotsJSON, &timezone, &leadDND, &leadTrialPurchased, &leadTrialAttended)

	if err != nil {
		slog.Warn("auto-contact: lead query failed, skipping", "err", err, "lead_id", conv.LeadID)
		return nil // Lead not found or other db error, skip automation
	}

	// Do Not Disturb — same intent as the ai_enabled gate above, just a
	// separate flag: a lead/conversation with DND on gets no automated
	// message from this deterministic stage machine either (trial links,
	// numbered-menu prompts, etc.), not just no free-text AI reply. Checked
	// here (not just in ai_worker.go) because this function runs first,
	// synchronously, on every inbound message — ai_worker's own DND check
	// never even gets a chance to matter for this path otherwise.
	if leadDND || conv.DNDEnabled {
		slog.Info("auto-contact: dnd active — skipping automation", "lead_id", conv.LeadID, "conversation_id", conv.ID)
		return nil
	}

	slog.Info("auto-contact: processing inbound", "lead_id", conv.LeadID, "stage", autoContactStage, "status", leadStatus, "body", body)

	text := strings.ToLower(strings.TrimSpace(body))

	// Billing complaint — takes priority over the stage machine below.
	// Without this, a free-text message like "yes but I was charged twice"
	// still contains "yes" and trips the numbered-menu matching further
	// down, so the complaint gets silently swallowed and the customer is
	// walked right back into another payment prompt. Plain keyword match
	// (mirrors the human-handoff check in ai_worker.go) so it fires
	// deterministically ahead of any stage-specific interpretation.
	billingComplaintPhrases := []string{
		"charged twice", "charged 2 times", "double charge", "double charged",
		"billed twice", "charged again", "paid twice", "two charges",
		"duplicate charge", "duplicate payment",
	}
	for _, phrase := range billingComplaintPhrases {
		if !strings.Contains(text, phrase) {
			continue
		}
		slog.Info("auto-contact: billing complaint detected, escalating", "lead_id", conv.LeadID, "conversation_id", conv.ID)
		if err := s.EscalateAndNotify(ctx, studioID, conv.ID, "Customer reported being charged twice"); err != nil {
			slog.Warn("auto-contact: failed to escalate billing complaint", "err", err, "conversation_id", conv.ID)
			break
		}
		_, _ = s.repo.EnqueueOutbound(ctx, OutboundJob{
			StudioID:       studioID,
			ConversationID: conv.ID,
			Body:           "I'm really sorry about that — I've flagged this for our team to check your payment and sort it out right away. A real team member will follow up with you shortly.",
			SourceKind:     SourceAI,
			SourceRef:      "billing_complaint_escalation",
			ScheduledFor:   time.Now().UTC(),
		})
		return nil
	}

	targetStage := autoContactStage
	targetStatus := leadStatus
	targetNotes := leadNotes
	var outboundBody string
	// Set true only by branches that enqueue their own outbound message
	// directly (e.g. SendTrialPaymentLink) — keeps has_reply logging honest
	// without letting the generic "if outboundBody != ''" send below fire a
	// second, duplicate message for the same reply.
	alreadySent := false

	// Derive first name for personalised messages
	firstName := leadName
	if idx := strings.Index(firstName, " "); idx >= 0 {
		firstName = firstName[:idx]
	}
	if firstName == "" {
		firstName = "there"
	}

	// Parse availability timezone and slots
	loc, errLoc := time.LoadLocation(timezone)
	if errLoc != nil {
		loc = time.UTC
	}
	now := time.Now().In(loc)

	type availabilitySlot struct {
		Day   string   `json:"day"`
		Times []string `json:"times"`
	}
	var slots []availabilitySlot
	if len(slotsJSON) > 0 {
		_ = json.Unmarshal(slotsJSON, &slots)
	}
	slotsMap := make(map[string][]string)
	for _, s := range slots {
		if len(s.Times) > 0 {
			slotsMap[strings.ToLower(s.Day)] = s.Times
		}
	}

	getAvailableDays := func() ([]string, []string) {
		var days []string
		var daysWeekdayStr []string

		// Only show dates if availability is configured
		if len(slotsMap) == 0 {
			return days, daysWeekdayStr // Return empty if no availability configured
		}

		t := now
		for i := 0; i < 30 && len(days) < 3; i++ {
			weekdayStr := strings.ToLower(t.Weekday().String())
			if _, hasSlots := slotsMap[weekdayStr]; hasSlots {
				days = append(days, t.Format("Mon, Jan 02"))
				daysWeekdayStr = append(daysWeekdayStr, weekdayStr)
			}
			t = t.Add(24 * time.Hour)
		}
		return days, daysWeekdayStr
	}

	isInterested := text == "1" || text == "interested" || (strings.Contains(text, "interested") && !strings.Contains(text, "not interested")) ||
		strings.Contains(text, "book a trial") || strings.Contains(text, "book trial") ||
		strings.Contains(text, "want to book") || strings.Contains(text, "want to join") ||
		strings.Contains(text, "want to try") || strings.Contains(text, "i want trial") ||
		strings.Contains(text, "book a trail") || strings.Contains(text, "book trail")
	isNotInterested := text == "2" || text == "not interested" || strings.Contains(text, "not interested") || strings.Contains(text, "not_interested")
	// Only treat as a bot choice if the message is a short clear selection (≤8 words),
	// not a question. Long messages containing "trial" or "member" are questions for AI.
	isQuestion := strings.Contains(text, "?") || strings.HasPrefix(text, "what") ||
		strings.HasPrefix(text, "how") || strings.HasPrefix(text, "when") ||
		strings.HasPrefix(text, "where") || strings.HasPrefix(text, "why") ||
		strings.HasPrefix(text, "is ") || strings.HasPrefix(text, "are ") ||
		strings.HasPrefix(text, "do ") || strings.HasPrefix(text, "can ")
	wordCount := len(strings.Fields(text))
	isShortChoice := !isQuestion && wordCount <= 8

	isTrial := text == "1" ||
		(!isQuestion && (strings.Contains(text, "book a trial") || strings.Contains(text, "book trial") ||
			strings.Contains(text, "want to book") || strings.Contains(text, "want to try") ||
			strings.Contains(text, "book a trail") || strings.Contains(text, "book trail") ||
			strings.Contains(text, "want trial") || strings.Contains(text, "i want trial") ||
			(isShortChoice && (strings.Contains(text, "trial") || strings.Contains(text, "trail")))))
	isMember := text == "2" ||
		(isShortChoice && (strings.Contains(text, "become a member") || strings.Contains(text, "become member") ||
			strings.Contains(text, "member")))

	everTrialed := leadTrialPurchased || leadTrialAttended || leads.LeadStatus(leadStatus) == leads.StatusTrialBooked || leads.LeadStatus(leadStatus) == leads.StatusMember

	if autoContactStage == "awaiting_interest" {
		if isInterested && !isNotInterested && everTrialed {
			// Lifetime rule (see leads.Lead.HasBeenTrialist) — don't even
			// offer the "1. Book a Trial" menu to someone who's already
			// been a trialist before.
			targetStage = "completed"
			outboundBody = trialIneligibleBody(firstName)
		} else if isInterested && !isNotInterested {
			targetStage = "awaiting_options"
			targetStatus = "contacted"
			outboundBody = fmt.Sprintf("Hi %s! Great to hear from you. Please select an option:\n1. Book a Trial\n2. Become a Member", firstName)
		} else if isNotInterested {
			targetStage = "awaiting_reason"
			targetStatus = "dropped"
			outboundBody = "We would like to know why are u not interested."
		}
	} else if autoContactStage == "awaiting_options" {
		if isTrial && !isMember {
			targetStage = "completed"
			// status becomes "trial_booked" only once Stripe confirms actual
			// payment (webhook_stripe.go's handleCheckoutComplete) — sending
			// the link here is not a completed trial booking yet.
			// SendTrialPaymentLink enqueues the outbound itself — capture the
			// body only for the has_reply log below, not for re-sending.
			sentBody, _ := s.SendTrialPaymentLink(ctx, studioID, conv.ID, conv.LeadID, firstName)
			alreadySent = sentBody != ""
		} else if isMember && !isTrial {
			var memberSold bool
			_ = tx.QueryRow(ctx, "SELECT member_sold FROM leads WHERE id = $1", *conv.LeadID).Scan(&memberSold)
			if memberSold {
				// Already a paying member — tell them what they have instead
				// of sending a fresh checkout link (and a second charge).
				targetStage = "completed"
				outboundBody = alreadyPaidBody(ctx, s.repo, *conv.LeadID, firstName, "membership")
			} else {
				// Show the actual plan list and move into awaiting_plan_selection
				// instead of dead-ending on a "team will reach out" placeholder —
				// the awaiting_plan_selection stage (below) already knows how to
				// match a reply to a plan and send a real Stripe checkout link.
				plans, errPlans := s.repo.ListActivePlans(ctx, studioID)
				if errPlans == nil && len(plans) > 0 {
					targetStage = "awaiting_plan_selection"
					outboundBody = formatPlanReprompt("Awesome! Here are our membership plans — reply with the number of the one you'd like:", plans)
				} else {
					targetStage = "completed"
					outboundBody = "Awesome! Our team will reach out to you ASAP to discuss membership options."
					s.escalateForManualMembership(ctx, studioID, conv.ID, *conv.LeadID, "All membership plans are currently inactive — customer asked to become a member")
				}
			}
		}
		// Unrecognised message at awaiting_options — let the AI worker answer the question.
		// The AI prompt already appends "1. Book a Trial / 2. Become a Member" for new/contacted leads.
	} else if autoContactStage == "awaiting_plan_selection" {
		plans, errPlans := s.repo.ListActivePlans(ctx, studioID)
		if errPlans == nil && len(plans) > 0 {
			selectedIndex := matchPlanIndex(text, plans)
			if selectedIndex == -1 {
				// Unparseable reply (e.g. a question, or something unrelated) — do
				// NOT default to a plan and fire off a real checkout link for a
				// purchase the customer never asked for. Re-prompt and stay in this
				// stage instead; for a genuine question, leave outboundBody empty
				// (matching the convention used elsewhere in this function) so the
				// AI worker answers it instead of automation.
				if !isQuestion {
					outboundBody = formatPlanReprompt("Sorry, I didn't catch that. Please reply with the number of the plan you'd like:", plans)
				}
			} else {
				targetStage = "completed"
				outboundBody = s.buildPlanCheckoutBody(ctx, tx, studioID, conv.ID, *conv.LeadID, plans[selectedIndex], "")
			}
		} else {
			targetStage = "completed"
			outboundBody = "Thank you! Our team will reach out to you shortly to finalize your membership."
			s.escalateForManualMembership(ctx, studioID, conv.ID, *conv.LeadID, "All membership plans are currently inactive — customer was choosing a plan")
		}
	} else if autoContactStage == "awaiting_plan_change_selection" {
		// Existing member confirmed they want to change/upgrade their plan
		// (triggered from the AI worker's yes-to-upgrade shortcut). Reuses the
		// same safe plan-matching as a new signup, but tags the checkout with
		// the member's current subscription so the webhook cancels it once the
		// new one is confirmed — otherwise they'd end up billed on both.
		plans, errPlans := s.repo.ListActivePlans(ctx, studioID)
		if errPlans == nil && len(plans) > 0 {
			selectedIndex := matchPlanIndex(text, plans)
			if selectedIndex == -1 {
				if !isQuestion {
					outboundBody = formatPlanReprompt("Sorry, I didn't catch that. Please reply with the number of the plan you'd like to switch to:", plans)
				}
			} else {
				var oldSubID string
				_ = tx.QueryRow(ctx, "SELECT stripe_subscription_id FROM leads WHERE id = $1", *conv.LeadID).Scan(&oldSubID)
				targetStage = "completed"
				outboundBody = s.buildPlanCheckoutBody(ctx, tx, studioID, conv.ID, *conv.LeadID, plans[selectedIndex], oldSubID)
			}
		} else {
			targetStage = "completed"
			outboundBody = "Thank you! Our team will reach out to you shortly to update your plan."
			s.escalateForManualMembership(ctx, studioID, conv.ID, *conv.LeadID, "All membership plans are currently inactive — existing member was changing plan")
		}
	} else if autoContactStage == "awaiting_trial_date" {
		days, daysWeekdayStr := getAvailableDays()
		if len(days) == 0 {
			// Availability was removed after stage was set — reset to completed gracefully.
			targetStage = "completed"
			outboundBody = "Great! Our team will reach out to you within 24 hours to schedule your trial."
		} else {
			selectedDate := ""
			selectedWeekday := ""
			dayOf := func(i int, s []string) string {
				if i < len(s) {
					return strings.ToLower(s[i])
				}
				return ""
			}
			isOption1 := text == "1" || strings.Contains(text, "choice_1") || (dayOf(0, days) != "" && strings.Contains(text, dayOf(0, days)))
			isOption2 := text == "2" || strings.Contains(text, "choice_2") || (dayOf(1, days) != "" && strings.Contains(text, dayOf(1, days)))
			isOption3 := text == "3" || strings.Contains(text, "choice_3") || (dayOf(2, days) != "" && strings.Contains(text, dayOf(2, days)))

			if isOption1 {
				selectedDate = days[0]
				selectedWeekday = daysWeekdayStr[0]
			} else if isOption2 && len(days) > 1 {
				selectedDate = days[1]
				selectedWeekday = daysWeekdayStr[1]
			} else if isOption3 && len(days) > 2 {
				selectedDate = days[2]
				selectedWeekday = daysWeekdayStr[2]
			} else {
				selectedDate = days[0]
				selectedWeekday = daysWeekdayStr[0]
			}

			targetNotes = strings.TrimSpace(targetNotes + "\n[Selected Trial Date]: " + selectedDate)
			targetStage = "awaiting_trial_time"

			var timeSlots []string
			if len(slotsMap) > 0 {
				if times, ok := slotsMap[selectedWeekday]; ok && len(times) > 0 {
					for _, tm := range times {
						timeSlots = append(timeSlots, format12Hour(tm))
					}
				}
			}
			if len(timeSlots) == 0 {
				timeSlots = []string{"09:00 AM", "12:00 PM", "04:00 PM"}
			}

			var sb strings.Builder
			sb.WriteString("Please select a time slot:")
			for idx, ts := range timeSlots {
				sb.WriteString(fmt.Sprintf("\n%d. %s", idx+1, ts))
			}
			outboundBody = sb.String()
		} // end else (days available)
	} else if autoContactStage == "awaiting_trial_time" {
		dateStr := ""
		idx := strings.Index(targetNotes, "[Selected Trial Date]: ")
		if idx != -1 {
			dateStr = targetNotes[idx+len("[Selected Trial Date]: "):]
			if end := strings.Index(dateStr, "\n"); end != -1 {
				dateStr = dateStr[:end]
			}
			dateStr = strings.TrimSpace(dateStr)
		}
		if dateStr == "" {
			dateStr = now.Format("Mon, Jan 02")
		}

		// Determine weekday from dateStr in local timezone
		dateStrWithYear := fmt.Sprintf("%s %d", dateStr, now.Year())
		parsedDate, errDate := time.ParseInLocation("Mon, Jan 02 2006", dateStrWithYear, loc)
		selectedWeekday := ""
		if errDate == nil {
			selectedWeekday = strings.ToLower(parsedDate.Weekday().String())
		} else {
			selectedWeekday = strings.ToLower(now.Weekday().String())
		}

		var timeSlots []string
		if len(slotsMap) > 0 {
			if times, ok := slotsMap[selectedWeekday]; ok && len(times) > 0 {
				for _, tm := range times {
					timeSlots = append(timeSlots, format12Hour(tm))
				}
			}
		}
		if len(timeSlots) == 0 {
			timeSlots = []string{"09:00 AM", "12:00 PM", "04:00 PM"}
		}

		selectedIndex := -1
		for idx := range timeSlots {
			choiceStr := fmt.Sprintf("%d", idx+1)
			if text == choiceStr || strings.Contains(text, "choice_"+choiceStr) {
				selectedIndex = idx
				break
			}
		}
		if selectedIndex == -1 {
			for idx, ts := range timeSlots {
				cleanText := strings.ReplaceAll(strings.ReplaceAll(text, " ", ""), ":", "")
				cleanTs := strings.ReplaceAll(strings.ReplaceAll(strings.ToLower(ts), " ", ""), ":", "")
				if strings.Contains(cleanText, cleanTs) {
					selectedIndex = idx
					break
				}
			}
		}
		if selectedIndex == -1 || selectedIndex >= len(timeSlots) {
			selectedIndex = 0
		}
		selectedTime := timeSlots[selectedIndex]

		targetNotes = strings.ReplaceAll(targetNotes, "[Selected Trial Date]: "+dateStr, "")
		targetNotes = strings.TrimSpace(targetNotes + "\n[Selected Trial Slot]: " + dateStr + " " + selectedTime)
		targetStage = "completed"
		// status becomes "trial_booked" only once Stripe confirms actual
		// payment (webhook_stripe.go's handleCheckoutComplete), not here at
		// checkout-session creation time.

		secretKey, _, studioName, studioSlug, currency, errStripe := s.repo.GetStripeConfig(ctx, studioID)
		if errStripe == nil && secretKey != "" {
			var leadPhone, leadNameStr string
			var trialPrice int64
			_ = tx.QueryRow(ctx, "SELECT phone, name FROM leads WHERE id = $1", *conv.LeadID).Scan(&leadPhone, &leadNameStr)

			// Get Trial plan price from the studio's plans. Matches on
			// "contains trial" rather than an exact "Trial" name — a studio
			// can name this plan something descriptive (e.g. "Trial Offer:
			// 8 Sessions for $68") rather than the bare word.
			_ = tx.QueryRow(ctx, `
				SELECT COALESCE(price_sgd, 0) FROM plans
				WHERE studio_id = $1 AND plan_name ILIKE '%trial%' AND is_active = true
				LIMIT 1
			`, studioID).Scan(&trialPrice)

			amount := trialPrice
			cur := strings.ToLower(currency)
			if amount == 0 {
				amount = 2500
			}

			frontendURL := os.Getenv("FRONTEND_URL")
			if frontendURL == "" {
				frontendURL = "http://localhost:3000"
			}

			sc := &client.API{}
			sc.Init(secretKey, nil)
			params := &stripe.CheckoutSessionParams{
				PaymentMethodTypes: stripe.StringSlice([]string{"card"}),
				LineItems: []*stripe.CheckoutSessionLineItemParams{
					{
						PriceData: &stripe.CheckoutSessionLineItemPriceDataParams{
							Currency:   stripe.String(cur),
							UnitAmount: stripe.Int64(int64(amount)),
							ProductData: &stripe.CheckoutSessionLineItemPriceDataProductDataParams{
								Name:        stripe.String(fmt.Sprintf("%s Trial Session", studioName)),
								Description: stripe.String("Secure your trial workout session at " + studioName),
							},
						},
						Quantity: stripe.Int64(1),
					},
				},
				Mode: stripe.String("payment"),
				InvoiceCreation: &stripe.CheckoutSessionInvoiceCreationParams{
					Enabled: stripe.Bool(true),
				},
				SuccessURL: stripe.String(fmt.Sprintf("%s/payment-success?studio=%s&session_id={CHECKOUT_SESSION_ID}", frontendURL, studioSlug)),
				CancelURL:  stripe.String(fmt.Sprintf("%s/payment-cancelled?studio=%s", frontendURL, studioSlug)),
			}
			if leadPhone != "" {
				params.Metadata = map[string]string{
					"customer_phone": leadPhone,
					"customer_name":  leadNameStr,
					"studio_id":      studioID.String(),
				}
			}
			session, errSess := sc.CheckoutSessions.New(params)
			if errSess == nil && session != nil && session.URL != "" {
				outboundBody = fmt.Sprintf("Great! Your trial is booked for %s at %s. To secure your spot, please complete your payment here:\n%s", dateStr, selectedTime, session.URL)
			} else {
				outboundBody = "Thank you! Our team will reach out to you shortly."
			}
		} else {
			outboundBody = "Thank you! Our team will reach out to you shortly."
		}
	} else if autoContactStage == "awaiting_reason" {
		targetNotes = strings.TrimSpace(targetNotes + "\n[Dropped Reason]: " + body)
		targetStage = "completed"
		outboundBody = "Thank you for your time we would get back to u."
	} else if autoContactStage == "completed" && leadStatus == "trial_booked" {
		// Customer is responding to the 1-day trial followup.
		// Any non-declining message → show membership plans and move to plan selection.
		// A question ("what is my current plan?") is neither a decline nor an
		// intent to buy — it must fall through to the AI, not get funneled into
		// a purchase flow just because it happens to contain a broad word like
		// "plan" or "pro" (matches "process", "problem", etc. too).
		isDecline := text == "2" || text == "no" ||
			strings.Contains(text, "not now") ||
			strings.Contains(text, "maybe later") ||
			strings.Contains(text, "not interested")
		wantsMembership := !isDecline && !isQuestion && (text == "1" ||
			strings.Contains(text, "yes") ||
			strings.Contains(text, "ready") ||
			strings.Contains(text, "sign") ||
			strings.Contains(text, "become a member") ||
			strings.Contains(text, "become member") ||
			strings.Contains(text, "membership") ||
			strings.Contains(text, "join") ||
			strings.Contains(text, "premium") ||
			strings.Contains(text, "package"))
		if wantsMembership {
			var memberSold bool
			_ = tx.QueryRow(ctx, "SELECT member_sold FROM leads WHERE id = $1", *conv.LeadID).Scan(&memberSold)
			if memberSold {
				targetStage = "completed"
				outboundBody = alreadyPaidBody(ctx, s.repo, *conv.LeadID, firstName, "membership")
			} else {
				plans, errPlans := s.repo.ListActivePlans(ctx, studioID)
				if errPlans == nil && len(plans) > 0 {
					targetStage = "awaiting_plan_selection"
					outboundBody = formatPlanReprompt("Awesome! Here are our membership plans — reply with the number of the one you'd like:", plans)
				} else {
					targetStage = "completed"
					outboundBody = "Awesome! Our team will reach out to you ASAP to discuss membership options."
					s.escalateForManualMembership(ctx, studioID, conv.ID, *conv.LeadID, "All membership plans are currently inactive — customer asked to become a member")
				}
			}
		}
	}

	slog.Info("auto-contact: result", "lead_id", conv.LeadID, "old_stage", autoContactStage, "new_stage", targetStage, "has_reply", outboundBody != "" || alreadySent)

	// Update the lead if anything changed
	if targetStage != autoContactStage || targetStatus != leadStatus || targetNotes != leadNotes {
		_, err = tx.Exec(ctx, `
			UPDATE leads
			SET status = $3, notes = $4, auto_contact_stage = $5, updated_at = now()
			WHERE studio_id = $1 AND id = $2
		`, studioID, *conv.LeadID, targetStatus, targetNotes, targetStage)
		if err != nil {
			return err
		}
	}

	// Send outbound reply whenever automation produced one (stage may or may not have changed).
	// Skip if a branch above (e.g. SendTrialPaymentLink) already enqueued its
	// own message directly — outboundBody is empty in that case, so this is
	// belt-and-suspenders against a future branch making the same mistake.
	if outboundBody != "" && !alreadySent {
		_, err = tx.Exec(ctx, `
			INSERT INTO outbound_jobs (studio_id, conversation_id, body, attachments,
			                           source_kind, source_ref, scheduled_for, next_attempt_at)
			VALUES ($1, $2, $3, '[]'::jsonb, 'automation', $4, $5, $5)
		`, studioID, conv.ID, outboundBody, fmt.Sprintf("lead:%s:auto_reply:%s", conv.LeadID.String(), targetStage), time.Now().UTC())
		if err != nil {
			return err
		}
	}

	// Enqueue Google Sheets update if status or notes changed
	if targetStatus != leadStatus || targetNotes != leadNotes {
		var l leads.Lead
		var ipText *string
		row := tx.QueryRow(ctx, `
			SELECT l.id, l.studio_id, l.campaign_id, l.name, COALESCE(l.first_name, ''), COALESCE(l.last_name, ''), l.email, l.phone, l.fitness_plan, l.goals,
			       l.source, l.status, l.notes, l.contact_attempts, l.last_contacted_at, l.contact_made, l.hot_lead, l.trial_purchased, l.auto_contact_stage, l.referrer, l.user_agent, l.ip_address::text, l.created_at, l.updated_at,
			       s.name, s.slug, c.name, c.slug
			FROM leads l
			JOIN campaigns c ON c.id = l.campaign_id
			JOIN studios s ON s.id = l.studio_id
			WHERE l.id = $1
		`, *conv.LeadID)
		scanErr := row.Scan(&l.ID, &l.StudioID, &l.CampaignID, &l.Name, &l.FirstName, &l.LastName, &l.Email, &l.Phone, &l.FitnessPlan, &l.Goals,
			&l.Source, &l.Status, &l.Notes, &l.ContactAttempts, &l.LastContactedAt, &l.ContactMade, &l.HotLead, &l.TrialPurchased, &l.AutoContactStage, &l.Referrer, &l.UserAgent, &ipText, &l.CreatedAt, &l.UpdatedAt,
			&l.StudioName, &l.StudioSlug, &l.CampaignName, &l.CampaignSlug)
		if scanErr == nil {
			payload, mErr := json.Marshal(l)
			if mErr == nil {
				_, _ = tx.Exec(ctx, `
					INSERT INTO outbox (aggregate_type, aggregate_id, event_type, destination, payload)
					VALUES ('lead', $1, 'lead.updated', 'google_sheets', $2)
				`, l.ID, string(payload))
			}
		}
	}
	return nil
}

type ConnectXInput struct {
	ConsumerKey       string `json:"consumer_key"`
	ConsumerSecret    string `json:"consumer_secret"`
	AccessToken       string `json:"access_token"`
	AccessTokenSecret string `json:"access_token_secret"`
	XHandle           string `json:"x_handle"`
}

func (s *Service) ConnectXChannel(ctx context.Context, studioID uuid.UUID, in ConnectXInput) (*ChannelAccount, error) {
	in.ConsumerKey = strings.TrimSpace(in.ConsumerKey)
	in.ConsumerSecret = strings.TrimSpace(in.ConsumerSecret)
	in.AccessToken = strings.TrimSpace(in.AccessToken)
	in.AccessTokenSecret = strings.TrimSpace(in.AccessTokenSecret)
	in.XHandle = strings.TrimSpace(in.XHandle)

	if in.ConsumerKey == "" || in.ConsumerSecret == "" || in.AccessToken == "" || in.AccessTokenSecret == "" || in.XHandle == "" {
		return nil, errors.New("consumer key, consumer secret, access token, token secret, and x handle are required")
	}

	accessTokenJSON, err := json.Marshal(map[string]string{
		"consumer_key":        in.ConsumerKey,
		"consumer_secret":     in.ConsumerSecret,
		"access_token":        in.AccessToken,
		"access_token_secret": in.AccessTokenSecret,
	})
	if err != nil {
		return nil, err
	}

	return s.repo.CreateChannel(ctx, CreateChannelInput{
		StudioID:      studioID,
		Kind:          KindXDM,
		BSP:           "x_dm",
		ExternalID:    in.XHandle,
		ParentID:      in.ConsumerKey,
		DisplayHandle: in.XHandle,
		AccessToken:   string(accessTokenJSON),
	})
}

// SendTrialPaymentLink creates a Stripe one-time checkout for a trial session,
// shortens it via trigger_links, enqueues the outbound message, and returns the
// message body. Called by both the automation flow and the AI worker.
func frontendBaseURL() string {
	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:3000"
	}
	return frontendURL
}

// createTrialCheckoutSession builds a Stripe Checkout Session for a trial
// payment and returns its hosted URL plus the studio's name/slug. Only
// SendTrialPaymentLink's no-lead fallback still uses this hosted-redirect
// path — once a lead exists, the trial-details page embeds Stripe Elements
// directly instead (studios.publicCreateTrialPaymentIntent).
func (s *Service) createTrialCheckoutSession(ctx context.Context, studioID uuid.UUID, leadID *uuid.UUID) (checkoutURL, studioName, studioSlug string, err error) {
	secretKey, trialAmountSGD, sName, sSlug, currency, errStripe := s.repo.GetStripeConfig(ctx, studioID)
	if errStripe != nil || secretKey == "" {
		return "", sName, sSlug, fmt.Errorf("stripe not configured for studio")
	}

	// Resolve amount: studio trial_amount_sgd → lowest active plan → 2500 fallback
	amount := int64(trialAmountSGD)
	if amount == 0 {
		plans, _ := s.repo.ListActivePlans(ctx, studioID)
		for _, p := range plans {
			if amount == 0 || int64(p.PriceSGD) < amount {
				amount = int64(p.PriceSGD)
			}
		}
	}
	if amount == 0 {
		amount = 2500
	}

	var leadPhone, leadName string
	if leadID != nil {
		_ = s.repo.pool.QueryRow(ctx, "SELECT phone, name FROM leads WHERE id = $1", *leadID).Scan(&leadPhone, &leadName)
	}

	frontendURL := frontendBaseURL()

	sc := &client.API{}
	sc.Init(secretKey, nil)
	metadata := map[string]string{
		"customer_phone": leadPhone,
		"customer_name":  leadName,
		"studio_id":      studioID.String(),
	}
	if leadID != nil {
		metadata["lead_id"] = leadID.String()
	}
	params := &stripe.CheckoutSessionParams{
		PaymentMethodTypes: stripe.StringSlice([]string{"card"}),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				PriceData: &stripe.CheckoutSessionLineItemPriceDataParams{
					Currency:   stripe.String(strings.ToLower(currency)),
					UnitAmount: stripe.Int64(amount),
					ProductData: &stripe.CheckoutSessionLineItemPriceDataProductDataParams{
						Name:        stripe.String(fmt.Sprintf("%s Trial Session", sName)),
						Description: stripe.String("Secure your trial workout session at " + sName),
					},
				},
				Quantity: stripe.Int64(1),
			},
		},
		Mode:       stripe.String("payment"),
		SuccessURL: stripe.String(fmt.Sprintf("%s/payment-success?studio=%s&session_id={CHECKOUT_SESSION_ID}", frontendURL, sSlug)),
		CancelURL:  stripe.String(fmt.Sprintf("%s/payment-cancelled?studio=%s", frontendURL, sSlug)),
		Metadata:   metadata,
	}

	session, errSess := sc.CheckoutSessions.New(params)
	if errSess != nil || session == nil || session.URL == "" {
		return "", sName, sSlug, fmt.Errorf("create checkout session: %w", errSess)
	}
	return session.URL, sName, sSlug, nil
}

// TrialCheckoutLeadInfo is the minimal, safe-to-expose-publicly info shown
// on the pre-payment trial-details page.
type TrialCheckoutLeadInfo struct {
	LeadName         string `json:"leadName"`
	StudioName       string `json:"studioName"`
	AlreadyPurchased bool   `json:"alreadyPurchased"`
}

// GetTrialCheckoutLeadInfo loads what the pre-payment trial-details page
// needs to render — no auth, the lead's own UUID is the only credential.
// forMembership toggles which "already paid" flag AlreadyPurchased reflects —
// trial_purchased for the trial page, member_sold for the plan-purchase page
// (same design, different purpose per publicCreatePlanPaymentIntent).
func (s *Service) GetTrialCheckoutLeadInfo(ctx context.Context, leadID uuid.UUID, forMembership bool) (*TrialCheckoutLeadInfo, error) {
	purchasedCol := "l.trial_purchased"
	if forMembership {
		purchasedCol = "l.member_sold"
	}
	var info TrialCheckoutLeadInfo
	err := s.repo.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COALESCE(l.name, ''), s.name, %s
		FROM leads l JOIN studios s ON s.id = l.studio_id
		WHERE l.id = $1
	`, purchasedCol), leadID).Scan(&info.LeadName, &info.StudioName, &info.AlreadyPurchased)
	if err != nil {
		return nil, fmt.Errorf("get trial checkout lead info: %w", err)
	}
	return &info, nil
}

// SaveTrialCheckoutDetails saves the full name/email/gender/date-of-birth
// collected on the pre-payment trial-details page, right before the Stripe
// Checkout Session gets created.
func (s *Service) SaveTrialCheckoutDetails(ctx context.Context, leadID uuid.UUID, fullName, email, gender, dob string) error {
	fullName = strings.TrimSpace(fullName)
	parts := strings.SplitN(fullName, " ", 2)
	firstName := parts[0]
	lastName := ""
	if len(parts) > 1 {
		lastName = parts[1]
	}
	var dobArg any
	if dob != "" {
		dobArg = dob
	}
	_, err := s.repo.pool.Exec(ctx, `
		UPDATE leads SET name = $2, first_name = $3, last_name = $4, email = $5, gender = $6, date_of_birth = $7, updated_at = now()
		WHERE id = $1
	`, leadID, fullName, firstName, lastName, email, gender, dobArg)
	if err != nil {
		return fmt.Errorf("save trial checkout details: %w", err)
	}
	return nil
}

// SendTrialPaymentLink sends the customer a link to confirm/pay for their
// trial. When a lead is attached, this is a link to our own pre-payment
// details page (collects full name/gender/date of birth) rather than
// jumping straight to Stripe — the actual Checkout Session is only created
// once that form is submitted, via CreateTrialCheckoutSessionForLead.
func (s *Service) SendTrialPaymentLink(ctx context.Context, studioID, convID uuid.UUID, leadID *uuid.UUID, firstName string) (string, error) {
	frontendURL := frontendBaseURL()
	var body string

	if leadID != nil {
		var trialPurchased, trialAttended bool
		var leadStatus string
		_ = s.repo.pool.QueryRow(ctx, "SELECT trial_purchased, trial_attended, status FROM leads WHERE id = $1", *leadID).Scan(&trialPurchased, &trialAttended, &leadStatus)
		trialPlanActive, errActive := s.repo.IsTrialPlanActive(ctx, studioID)
		everTrialed := trialPurchased || trialAttended || leads.LeadStatus(leadStatus) == leads.StatusTrialBooked || leads.LeadStatus(leadStatus) == leads.StatusMember
		if trialPurchased {
			body = alreadyPaidBody(ctx, s.repo, *leadID, firstName, "trial")
		} else if everTrialed {
			// Lifetime rule, not tied to the *current* status — once a lead
			// has ever been a trialist (status moved on since, or they
			// attended without the trial_purchased flag being set), never
			// offer another trial. Mirrors leads.Lead.HasBeenTrialist.
			body = trialIneligibleBody(firstName)
		} else if errActive == nil && !trialPlanActive {
			// The Trial plan itself is switched off (Settings → Plans →
			// its Active/Inactive toggle) — skip Stripe entirely and send
			// a holding message. Two signals, on purpose:
			//   - EscalateConversation puts this thread in the Inbox's
			//     existing Escalation tab (same mechanism a decision-tree
			//     "escalate" node uses) and turns off AI auto-reply, since
			//     the AI just told the customer a human will take over —
			//     it shouldn't keep auto-replying until staff resolve it.
			//   - SetLeadNeedsManualFollowup flags the lead itself for the
			//     Leads-page badge; that one clears as soon as a
			//     studio_user sends any reply (EnqueueReply), independent
			//     of the escalation, which stays open until explicitly
			//     resolved via the same "Resolve escalation" button every
			//     other escalation reason uses.
			body = fmt.Sprintf("Hi %s! Great choice. Our team will reach out to you shortly to confirm your trial — no payment needed from you right now.", firstName)
			if errFlag := s.repo.SetLeadNeedsManualFollowup(ctx, *leadID, true); errFlag != nil {
				slog.Error("send trial payment link: failed to flag lead for manual followup", "lead", leadID, "err", errFlag)
			}
			if errEsc := s.EscalateAndNotify(ctx, studioID, convID, "Trial plan is inactive — confirm the trial with the customer manually"); errEsc != nil {
				slog.Error("send trial payment link: failed to escalate conversation", "conv", convID, "err", errEsc)
			}
		} else {
			_, _, _, studioSlug, _, errStripe := s.repo.GetStripeConfig(ctx, studioID)
			if errStripe == nil && studioSlug != "" {
				detailsURL := fmt.Sprintf("%s/trial-details/%s?studio=%s", frontendURL, leadID.String(), studioSlug)
				tl := &TriggerLink{StudioID: studioID, Name: fmt.Sprintf("Trial - %s", firstName), URL: detailsURL}
				if errLink := s.repo.CreateTriggerLink(ctx, tl); errLink == nil {
					shortURL := fmt.Sprintf("%s/api/v1/links/%s", frontendURL, tl.ID.String())
					body = fmt.Sprintf("Hi %s! Great choice. Here's your secure trial booking link:\n\n%s\n\nJust a couple of quick details and payment to confirm your spot. We look forward to seeing you!", firstName, shortURL)
				} else {
					body = fmt.Sprintf("Hi %s! Great choice. Here's your secure trial booking link:\n\n%s\n\nWe look forward to seeing you!", firstName, detailsURL)
				}
			} else {
				// Stripe not configured — flag and escalate instead of a silent holding message.
				body = fmt.Sprintf("Hi %s! Great choice. Our team will reach out to you within 24 hours to schedule your trial. We look forward to seeing you!", firstName)
				if errFlag := s.repo.SetLeadNeedsManualFollowup(ctx, *leadID, true); errFlag != nil {
					slog.Error("send trial payment link: failed to flag lead for manual followup", "lead", leadID, "err", errFlag)
				}
				if errEsc := s.EscalateAndNotify(ctx, studioID, convID, "Can't send a trial payment link — Stripe isn't configured for this studio"); errEsc != nil {
					slog.Error("send trial payment link: failed to escalate conversation", "conv", convID, "err", errEsc)
				}
			}
		}
	} else {
		// No lead attached — nothing to collect details against, fall back
		// to the old immediate-Stripe-session behavior.
		checkoutURL, studioName, _, err := s.createTrialCheckoutSession(ctx, studioID, leadID)
		if err == nil && checkoutURL != "" {
			body = fmt.Sprintf("Hi %s! Great choice. Here's your secure trial booking link for %s:\n\n%s\n\nWe look forward to seeing you!", firstName, studioName, checkoutURL)
		} else {
			// Stripe not configured — escalate instead of a silent holding message.
			body = fmt.Sprintf("Hi %s! Great choice. Our team will reach out to you within 24 hours to confirm your trial. We look forward to seeing you!", firstName)
			if errEsc := s.EscalateAndNotify(ctx, studioID, convID, "Can't send a trial payment link — Stripe isn't configured for this studio"); errEsc != nil {
				slog.Error("send trial payment link: failed to escalate conversation", "conv", convID, "err", errEsc)
			}
		}
	}

	_, err := s.repo.EnqueueOutbound(ctx, OutboundJob{
		StudioID: studioID, ConversationID: convID,
		Body: body, SourceKind: SourceAI, SourceRef: "trial_link",
		ScheduledFor: time.Now().UTC(),
	})
	return body, err
}
