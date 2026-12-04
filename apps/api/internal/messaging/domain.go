package messaging

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

// ----- channel kinds -----

type ChannelKind string

const (
	KindWhatsAppMeta    ChannelKind = "whatsapp_meta"
	KindWhatsAppWeb     ChannelKind = "whatsapp_web" // QR-linked via Baileys (no Meta API needed)
	KindInstagramMeta   ChannelKind = "instagram_meta"
	KindMessengerMeta   ChannelKind = "messenger_meta"
	KindXDM             ChannelKind = "x_dm"
	KindSMS             ChannelKind = "sms"
	KindGoogleAds       ChannelKind = "google_ads"
	KindTelegram        ChannelKind = "telegram"
	KindTelegramMTProto ChannelKind = "telegram_mtproto" // QR-linked via tg-web/teleproto (no bot needed)
	KindEmailSMTP       ChannelKind = "email_smtp"       // studio's own outbound-email account; outbound-only, no inbox
	KindLine            ChannelKind = "line"
)

func (k ChannelKind) Valid() bool {
	switch k {
	case KindWhatsAppMeta, KindWhatsAppWeb, KindInstagramMeta, KindMessengerMeta, KindXDM, KindSMS, KindGoogleAds, KindTelegram, KindTelegramMTProto, KindEmailSMTP, KindLine:
		return true
	}
	return false
}

// ----- identity -----

type IdentityKind string

const (
	IdentityPhone          IdentityKind = "phone"
	IdentityEmail          IdentityKind = "email"
	IdentityIGPSID         IdentityKind = "ig_psid"
	IdentityFBPSID         IdentityKind = "fb_psid"
	IdentityXID            IdentityKind = "x_id"
	IdentityTelegramChatID IdentityKind = "telegram_chat_id"
	IdentityLineUserID     IdentityKind = "line_user_id"
)

type ContactIdentity struct {
	ID          uuid.UUID    `json:"id"`
	StudioID    uuid.UUID    `json:"studioId"`
	LeadID      *uuid.UUID   `json:"leadId,omitempty"`
	Kind        IdentityKind `json:"kind"`
	Value       string       `json:"value"`
	DisplayName string       `json:"displayName"`
	CreatedAt   time.Time    `json:"createdAt"`
}

// ----- channel account -----

type ChannelStatus string

const (
	StatusActive       ChannelStatus = "active"
	StatusPaused       ChannelStatus = "paused"
	StatusDisconnected ChannelStatus = "disconnected"
	StatusError        ChannelStatus = "error"
)

type ChannelAccount struct {
	ID             uuid.UUID     `json:"id"`
	StudioID       uuid.UUID     `json:"studioId"`
	Kind           ChannelKind   `json:"kind"`
	BSP            string        `json:"bsp"`
	ExternalID     string        `json:"externalId"`    // WhatsApp: phone_number_id
	ParentID       string        `json:"parentId"`      // WhatsApp: WABA id
	DisplayHandle  string        `json:"displayHandle"` // human-readable phone or @handle
	Status         ChannelStatus `json:"status"`
	LastError      string        `json:"lastError,omitempty"`
	ConnectedAt    time.Time     `json:"connectedAt"`
	DisconnectedAt *time.Time    `json:"disconnectedAt,omitempty"`
	CreatedAt      time.Time     `json:"createdAt"`
	UpdatedAt      time.Time     `json:"updatedAt"`

	// AccessToken is the *decrypted* access token. Populated only by the repo
	// methods that need it (e.g. OutboxClaim) — list endpoints leave it empty.
	AccessToken string `json:"-"`
}

// TGWebSession is one studio's decrypted tg-web (QR-linked Telegram) session
// string, used to rehydrate the tg-web Node service after a restart.
type TGWebSession struct {
	StudioID      uuid.UUID
	SessionString string
}

// ----- conversation -----

type ConvStatus string

const (
	ConvOpen    ConvStatus = "open"
	ConvSnoozed ConvStatus = "snoozed"
	ConvClosed  ConvStatus = "closed"
)

type Direction string

const (
	DirectionInbound  Direction = "inbound"
	DirectionOutbound Direction = "outbound"
)

type Conversation struct {
	ID                   uuid.UUID   `json:"id"`
	StudioID             uuid.UUID   `json:"studioId"`
	ChannelAccountID     uuid.UUID   `json:"channelAccountId"`
	ChannelKind          ChannelKind `json:"channelKind"`             // joined for the UI
	ChannelHandle        string      `json:"channelHandle,omitempty"` // joined for the UI
	ContactIdentityID    uuid.UUID   `json:"contactIdentityId"`
	ContactDisplayName   string      `json:"contactDisplayName"`
	ContactValue         string      `json:"contactValue"` // phone or handle
	ExternalThreadID     string      `json:"externalThreadId"`
	LeadID               *uuid.UUID  `json:"leadId,omitempty"`
	Status               ConvStatus  `json:"status"`
	AssignedTo           *uuid.UUID  `json:"assignedTo,omitempty"`
	UnreadCount          int         `json:"unreadCount"`
	LastMessageAt        time.Time   `json:"lastMessageAt"`
	LastMessagePreview   string      `json:"lastMessagePreview"`
	LastMessageDirection *Direction  `json:"lastMessageDirection,omitempty"`
	LeadStatus           *string     `json:"leadStatus,omitempty"`
	AIEnabled            bool        `json:"aiEnabled"`
	// DNDEnabled silences automation for this conversation even when there's
	// no linked lead to carry the (older, lead-scoped) leads.dnd_enabled
	// flag — see ai_worker.go, which checks both.
	DNDEnabled bool      `json:"dndEnabled"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
	// EscalatedAt is set when a decision-tree escalate_human node matches for
	// this conversation; it gates the conversation out of the regular Inbox
	// list and into the Escalation tab until resolved. See EscalateConversation.
	EscalatedAt     *time.Time `json:"escalatedAt,omitempty"`
	EscalatedReason string     `json:"escalatedReason,omitempty"`
	// CurrentTreeNodeID is the last decision-tree node this conversation
	// matched — the next inbound message is checked against this node's
	// children first (continuing the "flow") before falling back to a full
	// root match. Nil means start from the tree root. See
	// decisiontree.Service.TraverseActiveTree and Repo.SetConversationTreeNode.
	CurrentTreeNodeID *uuid.UUID `json:"currentTreeNodeId,omitempty"`
	// IsStarred is shared across the whole studio, not per-staff-member —
	// starring is meant to flag a conversation for the team, so everyone who
	// opens the inbox sees the same starred state. See Repo.SetConversationStarred.
	IsStarred bool `json:"isStarred"`
}

// ----- message -----

type SourceKind string

const (
	SourceCustomer   SourceKind = "customer"
	SourceStudioUser SourceKind = "studio_user"
	SourceAutomation SourceKind = "automation"
	SourceAI         SourceKind = "ai"
)

type MessageStatus string

const (
	MsgPending   MessageStatus = "pending"
	MsgSent      MessageStatus = "sent"
	MsgDelivered MessageStatus = "delivered"
	MsgRead      MessageStatus = "read"
	MsgFailed    MessageStatus = "failed"
)

type Attachment struct {
	Type string `json:"type"` // image | video | audio | document
	URL  string `json:"url"`
	Mime string `json:"mime,omitempty"`
	Name string `json:"name,omitempty"`
	// OcrText is text extracted from an image attachment by the local OCR
	// backend (see internal/integrations/localocr) — set best-effort at
	// inbound time, empty when OCR wasn't run or found nothing.
	OcrText string `json:"ocrText,omitempty"`
}

type Message struct {
	ID             uuid.UUID    `json:"id"`
	ConversationID uuid.UUID    `json:"conversationId"`
	StudioID       uuid.UUID    `json:"studioId"`
	Direction      Direction    `json:"direction"`
	SourceKind     SourceKind   `json:"sourceKind"`
	SourceUserID   *uuid.UUID   `json:"sourceUserId,omitempty"`
	SourceRef      string       `json:"sourceRef,omitempty"`
	Body           string       `json:"body"`
	Attachments    []Attachment `json:"attachments,omitempty"`
	// SenderJID/SenderName identify the specific group member who sent this
	// message — only ever set for a WhatsApp group conversation, where
	// SourceKind/ConversationID alone can't distinguish one member from
	// another. Empty for 1:1 DMs.
	SenderJID     string        `json:"senderJid,omitempty"`
	SenderName    string        `json:"senderName,omitempty"`
	ExternalID    string        `json:"externalId,omitempty"`
	InReplyTo     string        `json:"inReplyTo,omitempty"`
	Status        MessageStatus `json:"status"`
	FailureReason string        `json:"failureReason,omitempty"`
	SentAt        time.Time     `json:"sentAt"`
	DeliveredAt   *time.Time    `json:"deliveredAt,omitempty"`
	ReadAt        *time.Time    `json:"readAt,omitempty"`
	CreatedAt     time.Time     `json:"createdAt"`
	// DeletedAt is set for a real WhatsApp "delete for everyone" (only
	// supported for whatsapp_web conversations today) — body/attachments
	// are cleared server-side at the same time, mirroring that the content
	// is actually gone on WhatsApp's own servers too, not just hidden here.
	DeletedAt *time.Time `json:"deletedAt,omitempty"`
}

// ----- outbound job -----

type OutboundJobStatus string

const (
	JobPending OutboundJobStatus = "pending"
	JobSent    OutboundJobStatus = "sent"
	JobFailed  OutboundJobStatus = "failed"
	JobDead    OutboundJobStatus = "dead"
)

type OutboundJob struct {
	ID             int64
	StudioID       uuid.UUID
	ConversationID uuid.UUID
	Subject        string // email only; ignored by every other channel
	Body           string
	Attachments    []Attachment
	TemplateName   string
	SourceKind     SourceKind
	SourceUserID   *uuid.UUID
	SourceRef      string
	ScheduledFor   time.Time
	Status         OutboundJobStatus
	Attempts       int
	NextAttemptAt  time.Time
	LastError      string
	MessageID      *uuid.UUID
	CreatedAt      time.Time
	SentAt         *time.Time
}

// EscalationStats is the Dashboard's escalated/resolved KPI snapshot.
type EscalationStats struct {
	Escalated int `json:"escalated"`
	Resolved  int `json:"resolved"`
}

// ReengagePrefs is the admin's last-used text/template for Pipeline's
// Cold-column "Re-engage" action.
type ReengagePrefs struct {
	Message    string     `json:"message"`
	TemplateID *uuid.UUID `json:"templateId,omitempty"`
}

// ----- follow-up cadence -----

// FollowupStep is one step of a studio's configurable no-reply follow-up
// cascade — see AutoContactWorker.processItem, which enqueues one
// OutboundJob per step at DelayMinutes after the lead's initial greeting.
type FollowupStep struct {
	ID              uuid.UUID `json:"id"`
	StepOrder       int       `json:"stepOrder"`
	DelayMinutes    int       `json:"delayMinutes"`
	MessageTemplate string    `json:"messageTemplate"`
	// TemplateID optionally links to a saved message_templates row; when set
	// it's the source of truth and MessageTemplate is just a fallback.
	TemplateID *uuid.UUID `json:"templateId,omitempty"`
}

// ----- errors -----

var (
	ErrNotFound           = errors.New("not found")
	ErrChannelMismatch    = errors.New("channel does not belong to this studio")
	ErrEmptyBroadcastList = errors.New("broadcast list has no contacts")
)

// ----- trigger link -----

type TriggerLink struct {
	ID        uuid.UUID `json:"id"`
	StudioID  uuid.UUID `json:"studioId"`
	Name      string    `json:"name"`
	URL       string    `json:"url"`
	Clicks    int       `json:"clicks"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type TriggerLinkClick struct {
	ID        uuid.UUID  `json:"id"`
	LinkID    uuid.UUID  `json:"linkId"`
	LeadID    *uuid.UUID `json:"leadId,omitempty"`
	ClickedAt time.Time  `json:"clickedAt"`
}

// ----- message template -----

type MessageTemplate struct {
	ID                   uuid.UUID    `json:"id"`
	StudioID             uuid.UUID    `json:"studioId"`
	Name                 string       `json:"name"`
	Body                 string       `json:"body"`
	ChannelKinds         []string     `json:"channelKinds"`
	Attachments          []Attachment `json:"attachments"`
	WhatsAppTemplateName string       `json:"whatsappTemplateName,omitempty"`
	WhatsAppTemplateLang string       `json:"whatsappTemplateLang,omitempty"`
	CreatedAt            time.Time    `json:"createdAt"`
	UpdatedAt            time.Time    `json:"updatedAt"`
}
