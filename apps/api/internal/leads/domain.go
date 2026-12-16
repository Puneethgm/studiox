package leads

import (
	"errors"
	"net"
	"time"

	"github.com/google/uuid"
)

type Campaign struct {
	ID           uuid.UUID `json:"id"`
	StudioID     uuid.UUID `json:"studioId"`
	StudioSlug   string    `json:"studioSlug,omitempty"`
	StudioName   string    `json:"studioName,omitempty"`
	Slug         string    `json:"slug"`
	Name         string    `json:"name"`
	Description  string    `json:"description"`
	FitnessPlans []string  `json:"fitnessPlans"`
	Active       bool      `json:"active"`
	CreatedBy    uuid.UUID `json:"createdBy"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
	LeadCount    int       `json:"leadCount,omitempty"`
}

type LeadStatus string

const (
	StatusNew         LeadStatus = "new"
	StatusContacted   LeadStatus = "contacted"
	StatusTrialBooked LeadStatus = "trial_booked"
	StatusMember      LeadStatus = "member"
	StatusDropped     LeadStatus = "dropped"
	StatusPaused      LeadStatus = "paused"
)

func (s LeadStatus) Valid() bool {
	switch s {
	case StatusNew, StatusContacted, StatusTrialBooked, StatusMember, StatusDropped, StatusPaused:
		return true
	}
	return false
}

// allowedAIStatusTransitions is the narrow forward-progress allowlist for
// status changes the AI itself initiates via the update_lead_status tool
// (expand-ai-reply-tools design.md's "AI-initiated lead status changes are
// restricted to forward progress"). This is deliberately stricter than
// Valid() above, which only checks enum membership and is used by the
// unrestricted staff-facing update path (UpdateLead/UpdateStatus) — a human
// can move a lead anywhere, including to member/dropped, but the model
// cannot, since those transitions carry side effects (Glofox membership
// sync, billing fields) the business treats as human-ownership moments.
var allowedAIStatusTransitions = map[LeadStatus]LeadStatus{
	StatusNew:       StatusContacted,
	StatusContacted: StatusTrialBooked,
}

// IsAllowedAIStatusTransition reports whether the AI tool-calling path may
// move a lead from current to target. Only the two forward-progress steps
// above are allowed; every other pair — including member/dropped/paused as
// a target from any current status — is rejected.
func IsAllowedAIStatusTransition(current, target LeadStatus) bool {
	next, ok := allowedAIStatusTransitions[current]
	return ok && next == target
}

type Lead struct {
	ID               uuid.UUID  `json:"id"`
	StudioID         uuid.UUID  `json:"studioId"`
	StudioName       string     `json:"studioName,omitempty"`
	StudioSlug       string     `json:"studioSlug,omitempty"`
	CampaignID       uuid.UUID  `json:"campaignId"`
	CampaignName     string     `json:"campaignName,omitempty"`
	CampaignSlug     string     `json:"campaignSlug,omitempty"`
	Name             string     `json:"name"`
	FirstName        string     `json:"firstName"`
	LastName         string     `json:"lastName"`
	Email            string     `json:"email"`
	Phone            string     `json:"phone"`
	FitnessPlan      string     `json:"fitnessPlan"`
	Goals            string     `json:"goals"`
	Source           string     `json:"source"`
	Status           LeadStatus `json:"status"`
	Currency         string     `json:"currency"`
	Notes            string     `json:"notes"`
	ContactAttempts  int        `json:"contactAttempts"`
	LastContactedAt  *time.Time `json:"lastContactedAt,omitempty"`
	ContactMade      bool       `json:"contactMade"`
	HotLead          bool       `json:"hotLead"`
	TrialPurchased   bool       `json:"trialPurchased"`
	AutoContactStage string     `json:"autoContactStage"`
	DNDEnabled       bool       `json:"dndEnabled"`
	AssignedTo       string     `json:"assignedTo"`
	// NeedsManualFollowup is set when a trial-booking attempt hit a studio
	// with trial payment collection disabled — the AI sent a holding
	// message instead of a Stripe link, and this flags the lead for a
	// human to actually reach out. Cleared automatically the next time a
	// studio_user (not the AI) sends that lead a message.
	NeedsManualFollowup bool    `json:"needsManualFollowup"`
	TrialAttended       bool    `json:"trialAttended"`
	MemberSold          bool    `json:"memberSold"`
	MonthlyFee          float64 `json:"monthlyFee"`
	Offer               string  `json:"offer"`
	FurtherNotes        string  `json:"furtherNotes"`
	Referrer            string  `json:"referrer,omitempty"`
	UserAgent           string  `json:"userAgent,omitempty"`
	IPAddress           *net.IP `json:"ipAddress,omitempty"`
	// Gender / DateOfBirth are collected on the pre-payment trial details
	// page, right before Stripe checkout — optional, used to send real
	// values to Glofox instead of a neutral placeholder birth date.
	Gender      string     `json:"gender,omitempty"`
	DateOfBirth *time.Time `json:"dateOfBirth,omitempty"`
	// GlofoxMemberID is the external member/barcode ID from a Glofox member export
	// (the "BarcodeID" column), set when the lead was bulk-imported from one — see
	// ImportLeads/mapHeaders. Empty for leads from any other source.
	GlofoxMemberID string `json:"glofoxMemberId,omitempty"`
	// ImportCreatedAt, when set, is stored as the lead's created_at instead of now() —
	// used by the Glofox importer so an imported person is dated by when they joined
	// Glofox, not by the day the import ran. Never serialised.
	ImportCreatedAt *time.Time `json:"-"`
	// ExternalSheetID is set when this lead was imported from a studio's
	// external leads sheet (internal/integrations/sheets/inbound.Worker),
	// pointing at the ExternalLeadsSheetSettings row it came from. Nil for
	// every lead from any other source. Lets the KPI dashboard's "by landing
	// page" breakdown attribute a lead to the specific sheet it came from
	// even when a studio has several — campaign_id alone can't do this,
	// since all sheet-imported leads share one default/oldest-active
	// campaign.
	ExternalSheetID *uuid.UUID `json:"externalSheetId,omitempty"`
	// Tags is free-form, studio-defined labels (e.g. "vip", "referral") —
	// no separate tags table, same free-text-dimension approach as Source/
	// FitnessPlan elsewhere on this struct. Filterable via ListLeadsFilter.Tag
	// and editable through PATCH /leads/{id} (see http.go's patchLeadReq).
	Tags []string `json:"tags"`
	// ReminderAt/ReminderNote are a manual, staff-set follow-up reminder —
	// distinct from NeedsManualFollowup above (that one is AI/system-owned,
	// set and cleared automatically; this one only a human ever sets, via
	// PATCH /leads/{id}). Nil ReminderAt means no reminder set.
	ReminderAt   *time.Time `json:"reminderAt,omitempty"`
	ReminderNote string     `json:"reminderNote,omitempty"`
	CreatedAt    time.Time  `json:"createdAt"`
	UpdatedAt    time.Time  `json:"updatedAt"`
}

// HasBeenTrialist reports whether this lead is currently trial_booked or a
// member, or has ever taken a trial before (TrialPurchased/TrialAttended
// survive even if Status later moved on to contacted/dropped). Used to stop
// the AI/menu flow from offering or re-sending the trial booking link to
// someone who's already booked one, already a member, or already used their
// trial before, per studio policy ("not able to become a trial again if you
// have been a trialist before").
func (l *Lead) HasBeenTrialist() bool {
	return l.TrialPurchased || l.TrialAttended || l.Status == StatusTrialBooked || l.Status == StatusMember
}

type StudioSheetsSettings struct {
	ID            uuid.UUID `json:"id"`
	StudioID      uuid.UUID `json:"studioId"`
	SpreadsheetID string    `json:"spreadsheetId"`
	TabName       string    `json:"tabName"`
	Active        bool      `json:"active"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

// ExternalLeadsSheetSettings configures read-only polling of a third-party
// company's Google Sheet for new leads. Unlike StudioSheetsSettings (which is
// our own export destination), we never write to this sheet — column letters
// are configurable since we don't control its layout.
type ExternalLeadsSheetSettings struct {
	ID                      uuid.UUID `json:"id"`
	StudioID                uuid.UUID `json:"studioId"`
	SpreadsheetID           string    `json:"spreadsheetId"`
	TabName                 string    `json:"tabName"`
	NameColumn              string    `json:"nameColumn"`
	FirstNameColumn         string    `json:"firstNameColumn"`
	LastNameColumn          string    `json:"lastNameColumn"`
	EmailColumn             string    `json:"emailColumn"`
	PhoneColumn             string    `json:"phoneColumn"`
	SourceColumn            string    `json:"sourceColumn"`
	NotesColumn             string    `json:"notesColumn"`
	DateColumn              string    `json:"dateColumn"`
	HotLeadColumn           string    `json:"hotLeadColumn"`
	TrialPurchasedColumn    string    `json:"trialPurchasedColumn"`
	ContinueAIAfterGreeting bool      `json:"continueAiAfterGreeting"`
	// AutoContactEnabled controls whether newly-synced leads get an initial
	// outreach message. When false, leads are imported silently regardless
	// of what the sheet's HOT/COLD column says.
	AutoContactEnabled bool `json:"autoContactEnabled"`
	// LandingPageURL/LandingPageName label this sheet as its own "landing
	// page" for the KPI dashboard's "by landing page" breakdown
	// (GetCampaignConversionBreakdown) — leads imported via this sheet carry
	// its ID on Lead.ExternalSheetID and get counted under LandingPageName
	// there, alongside (not instead of) the per-campaign buckets. Both are
	// optional free text; a sheet with an empty LandingPageName gets no
	// bucket of its own.
	LandingPageURL  string    `json:"landingPageUrl"`
	LandingPageName string    `json:"landingPageName"`
	Active          bool      `json:"active"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

var (
	ErrCampaignNotFound = errors.New("campaign not found")
	ErrLeadNotFound     = errors.New("lead not found")
	ErrSlugTaken        = errors.New("slug already in use within this studio")
	ErrInvalidPlan      = errors.New("fitness plan not offered by this campaign")
	// ErrExternalSheetExists: this studio already imports from that spreadsheet + tab.
	ErrExternalSheetExists   = errors.New("this spreadsheet and tab is already added")
	ErrExternalSheetNotFound = errors.New("external sheet not found")
	// ErrLeadHasPayments blocks deleting a lead with payment/subscription
	// history — user_subscriptions.lead_id is ON DELETE CASCADE, so deleting
	// the lead would silently wipe their payment records too.
	ErrLeadHasPayments = errors.New("this lead has payment/subscription history and cannot be deleted")
)

type AnalyticsSummary struct {
	TotalLeads                 int                 `json:"totalLeads"`
	NewLeads                   int                 `json:"newLeads"`
	TrialBookedLeads           int                 `json:"trialBookedLeads"`
	MemberLeads                int                 `json:"memberLeads"`
	DroppedLeads               int                 `json:"droppedLeads"`
	PausedLeads                int                 `json:"pausedLeads"`
	TrialToMemberRate          float64             `json:"trialToMemberRate"`
	DroppedRate                float64             `json:"droppedRate"`
	PausedRate                 float64             `json:"pausedRate"`
	FollowupsRequired          int                 `json:"followupsRequired"`
	UnrespondedMessages        int                 `json:"unrespondedMessages"`
	AvgResponseTimeLapseSecs   float64             `json:"avgResponseTimeLapseSecs"`
	LeadToTrialTimeLapseSecs   float64             `json:"leadToTrialTimeLapseSecs"`
	TrialToMemberTimeLapseSecs float64             `json:"trialToMemberTimeLapseSecs"`
	OutboundMessagesSent       int                 `json:"outboundMessagesSent"`
	PurchasedLeads             int                 `json:"purchasedLeads"` // status in (trial_booked, member)
	ConnectionRate             float64             `json:"connectionRate"` // % of contacted leads (contact_attempts > 0) who ever sent an inbound reply
	ConversionRate             float64             `json:"conversionRate"` // % of all leads that reached trial_booked or member
	ByCampaign                 []CampaignAnalytics `json:"byCampaign"`
	ByPlatform                 []PlatformAnalytics `json:"byPlatform"`
}

// ConvertedLead is one row of the "Download Report" CSV on the dashboard —
// a lead that reached trial_booked or member, for the same studio/date
// window GetAnalytics' aggregate conversion-rate figure is computed over.
// ConvertedAt is proxied by updated_at, the same convention
// DailyAnalyticsPoint.ConvertedLeads already uses (leads has no dedicated
// status-change timestamp).
type ConvertedLead struct {
	Name        string
	Email       string
	Phone       string
	Status      LeadStatus
	ConvertedAt time.Time
}

// DailyAnalyticsPoint is one day's bucket for the Detailed Analytics trend
// chart. ConnectedLeads counts leads whose first-ever inbound reply landed
// on this day (i.e. newly connected, not every reply); ConvertedLeads counts
// leads whose status reached trial_booked/member on this day (proxied by
// updated_at, same convention GetAnalytics' trial-time metrics already use).
type DailyAnalyticsPoint struct {
	Date                 string `json:"date"`
	OutboundMessagesSent int    `json:"outboundMessagesSent"`
	ConnectedLeads       int    `json:"connectedLeads"`
	ConvertedLeads       int    `json:"convertedLeads"`
}

type CampaignAnalytics struct {
	ID             string  `json:"id"`
	Name           string  `json:"name"`
	Slug           string  `json:"slug"`
	TotalLeads     int     `json:"totalLeads"`
	ConvertedLeads int     `json:"convertedLeads"`
	ConversionRate float64 `json:"conversionRate"`
}

type PlatformAnalytics struct {
	Platform       string  `json:"platform"`
	TotalLeads     int     `json:"totalLeads"`
	ConvertedLeads int     `json:"convertedLeads"`
	ConversionRate float64 `json:"conversionRate"`
}
