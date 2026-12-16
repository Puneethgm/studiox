export type Role = 'super_admin' | 'studio_admin' | 'studio_staff';

// Keep in sync with apps/api/internal/identity/domain.go's
// ValidThemeModes/ValidAccentColors and apps/web/src/lib/theme/accents.ts.
export type ThemeMode = 'light' | 'dark' | 'glass-light' | 'glass-dark';
export type AccentColorKey =
  | 'ocean-blue' | 'teal' | 'terracotta' | 'linear-violet' | 'warm-paper-forest'
  | 'boutique-rose' | 'royal-navy' | 'burgundy' | 'mustard-gold' | 'plum'
  | 'copper' | 'moss-olive' | 'neon-green' | 'monochrome';

export interface StudioBrand {
  slug: string;
  name: string;
  brandColor: string;
  logoUrl: string;
  active: boolean;
  socialPlannerEnabled?: boolean;
  subscriptionTier?: string;
  // Not sent by the API yet (see web-developer-handoff/BACKEND-NEEDS.md §2.1) — undefined
  // reads as false, which correctly hides the Attendance nav item until the backend adds it.
  glofoxConnected?: boolean;
}

export interface Me {
  id: string;
  email: string;
  role: Role;
  username?: string;
  studioId?: string;
  studio?: StudioBrand; // present for studio_admin
  // null = full access (super_admin/studio_admin); a list of granted
  // nav-section keys for studio_staff — see AppShell's nav filter.
  permissions: string[] | null;
  mustResetPassword: boolean;
  themeMode: ThemeMode;
  accentColor: AccentColorKey;
}

export interface Permission {
  key: string;
  label: string;
}

export interface StudioRole {
  id: string;
  name: string;
  description: string;
  permissionKeys: string[];
  // Reversible — deactivating a role blocks login for every user assigned
  // to it, distinct from deleting the role.
  active: boolean;
}

export interface StudioUser {
  id: string;
  email: string;
  role: Role;
  username?: string;
  firstName?: string;
  lastName?: string;
  roleId?: string;
  roleName?: string;
  mustResetPassword: boolean;
  // Reversible login gate, distinct from the permanent "Deactivate"
  // (soft-delete) action — an inactive user just can't log in until
  // reactivated.
  active: boolean;
  createdAt: string;
}

export interface Studio {
  id: string;
  slug: string;
  name: string;
  brandColor: string;
  logoUrl: string;
  contactEmail: string;
  contactPhone?: string;
  active: boolean;
  managedBy1Hero?: boolean;
  // Superadmin-only master switch for whether this studio gets AI replies
  // at all — separate from a conversation's own per-conversation toggle.
  // Defaults true.
  aiAccessEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
  availabilitySlots?: { day: string; times: string[] }[];
  availabilityTimezone?: string;
  metaAppId?: string;
  googleClientId?: string;
  hasMetaAppSecret?: boolean;
  hasGoogleClientSecret?: boolean;
  hasGoogleDeveloperToken?: boolean;
  hasStripeSecretKey?: boolean;
  hasStripeWebhookSecret?: boolean;
  campaignCount?: number;
  leadCount?: number;
  knowledgeBase?: string;
  knowledgeBaseFiles?: { name: string; url: string; text: string; platform?: string }[];
  greetingMessage?: string;
  communicationStyleProfile?: string;
  styleProfileUpdatedAt?: string;
  styleRefreshIntervalMinutes?: number;
  replyTone?: 'professional' | 'casual' | 'friendly';
  // "YYYY-MM-DD" — Week 1's first day of a parsed week-by-week program
  // document, so the AI can compute exactly which week/day today falls on.
  programStartDate?: string;
  bookingHeroImageUrl?: string;
  bookingHeroVideoUrl?: string;
  trialAmountSgd?: number;
  // ISO 4217 currency code (e.g. "SGD", "MYR") this studio charges in —
  // applies to both trialAmountSgd and membership plan prices.
  currency?: string;
  subscriptionTier?: string;
  trialConfirmationMessage?: string;
  membershipConfirmationMessage?: string;
  trialGlofoxMembershipId?: string;
  trialGlofoxPlanCode?: string;
  membershipGlofoxMembershipId?: string;
  membershipGlofoxPlanCode?: string;
}

export interface Plan {
  id: string;
  studioId: string;
  planName: string;
  priceSgd: number;
  billingCycle: string;
  /** Only meaningful when billingCycle === 'custom': the Stripe interval unit ('day' | 'week' | 'month' | 'year'). */
  billingInterval: string;
  /** Only meaningful when billingCycle === 'custom': how many of billingInterval between charges. */
  billingIntervalCount: number;
  features: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A conversation that's gone dead — never replied, or replied once then stalled. May or may not have a lead attached (backfilled WhatsApp Web history has a conversation but no lead). */
export interface ColdLead {
  conversationId: string;
  leadId: string | null;
  name: string;
  phone: string;
  status: string;
  contactAttempts: number;
  lastContactedAt: string | null;
  lastMessageAt: string | null;
  /** 'never_replied' | 'stalled' */
  reason: string;
}

/** A lead's real Stripe subscription record — who paid what, on what cadence, and when the next charge lands. */
export interface MemberSubscription {
  id: string;
  leadId: string;
  leadName: string;
  leadPhone: string;
  planName: string;
  amountPaid: number;
  currency: string;
  paymentStatus: string;
  /** 'active' | 'past_due' | 'canceled' | 'superseded' | 'completed' */
  subscriptionStatus: string;
  billingInterval: string;
  billingIntervalCount: number;
  startDate: string;
  nextRenewalAt: string | null;
  canceledAt: string | null;
  createdAt: string;
  stripeSubscriptionId: string;
  stripeCustomerId: string;
  receiptUrl: string;
}

export interface Campaign {
  id: string;
  studioId: string;
  studioSlug?: string;
  studioName?: string;
  slug: string;
  name: string;
  description: string;
  fitnessPlans: string[];
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  leadCount?: number;
  shareUrl: string;
}

export type LeadStatus = 'new' | 'contacted' | 'trial_booked' | 'member' | 'dropped' | 'paused';

export const LEAD_STATUSES: LeadStatus[] = [
  'new',
  'contacted',
  'trial_booked',
  'member',
  'dropped',
  'paused',
];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  trial_booked: 'Trial booked',
  member: 'Member',
  dropped: 'Dropped',
  paused: 'Paused',
};

export interface Lead {
  id: string;
  studioId: string;
  studioName?: string;
  studioSlug?: string;
  campaignId: string;
  campaignName?: string;
  campaignSlug?: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  fitnessPlan: string;
  goals: string;
  source: string;
  status: LeadStatus;
  currency: string;
  notes: string;
  contactAttempts: number;
  lastContactedAt?: string;
  contactMade: boolean;
  hotLead: boolean;
  trialPurchased: boolean;
  // Set when a trial booking hit a studio with trial payment collection
  // disabled — the AI sent a holding message instead of a payment link,
  // and a human needs to actually reach out. Clears automatically once a
  // studio_user replies to this lead.
  needsManualFollowup?: boolean;
  assignedTo?: string;
  trialAttended: boolean;
  memberSold: boolean;
  monthlyFee: number;
  offer: string;
  furtherNotes: string;
  dndEnabled: boolean;
  referrer?: string;
  autoContactStage?: string;
  // Set when this lead was bulk-imported from a Glofox member export (the
  // "BarcodeID" column) — see apps/api/internal/leads/service.go mapHeaders.
  glofoxMemberId?: string;
  // Free-form, studio-defined labels (e.g. "vip", "referral") — no
  // separate tags admin UI, same free-text-dimension approach as source/
  // fitnessPlan. Editable via the lead detail page, filterable from the
  // Leads tab (single tag at a time, matching the `source` filter's own
  // shape — no multi-select widget exists anywhere in this app yet).
  tags: string[];
  // Manual, staff-set follow-up reminder — distinct from
  // needsManualFollowup above (AI/system-owned). reminderAt is ISO 8601;
  // undefined/missing means no reminder set.
  reminderAt?: string;
  reminderNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudioSheetsSettings {
  id?: string;
  studioId: string;
  spreadsheetId: string;
  tabName: string;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

// ===== Messaging =====

export type ChannelKind = 'whatsapp_meta' | 'whatsapp_web' | 'instagram_meta' | 'messenger_meta' | 'x_dm' | 'sms' | 'google_ads' | 'telegram' | 'telegram_mtproto' | 'email_smtp' | 'line';

export type ChannelStatus = 'active' | 'paused' | 'disconnected' | 'error';

export interface ChannelAccount {
  id: string;
  studioId: string;
  kind: ChannelKind;
  bsp: string;
  externalId: string;
  parentId: string;
  displayHandle: string;
  status: ChannelStatus;
  lastError?: string;
  connectedAt: string;
  disconnectedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type ConversationStatus = 'open' | 'snoozed' | 'closed';

export type Direction = 'inbound' | 'outbound';
export type SourceKind = 'customer' | 'studio_user' | 'automation' | 'ai';
export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface Conversation {
  id: string;
  studioId: string;
  channelAccountId: string;
  channelKind: ChannelKind;
  channelHandle?: string;
  contactIdentityId: string;
  contactDisplayName: string;
  contactValue: string;
  externalThreadId: string;
  leadId?: string;
  leadStatus?: LeadStatus;
  status: ConversationStatus;
  assignedTo?: string;
  unreadCount: number;
  lastMessageAt: string;
  lastMessagePreview: string;
  lastMessageDirection?: Direction;
  aiEnabled: boolean;
  dndEnabled: boolean;
  createdAt: string;
  updatedAt: string;
  escalatedAt?: string;
  escalatedReason?: string;
  isStarred: boolean;
}

export interface Attachment {
  type: string;
  url?: string;
  mime?: string;
  name?: string;
  /** Text extracted by the local OCR backend, when this is an image — unset if OCR wasn't run or found nothing. */
  ocrText?: string;
}

export interface Message {
  id: string;
  conversationId: string;
  studioId: string;
  direction: Direction;
  sourceKind: SourceKind;
  sourceUserId?: string;
  sourceRef?: string;
  body: string;
  attachments?: Attachment[];
  // Only set for a WhatsApp group message — the specific member who sent it.
  senderJid?: string;
  senderName?: string;
  externalId?: string;
  inReplyTo?: string;
  status: MessageStatus;
  failureReason?: string;
  sentAt: string;
  deliveredAt?: string;
  readAt?: string;
  createdAt: string;
  // Set after a real WhatsApp "delete for everyone" — body/attachments are
  // cleared server-side at the same time, so render a placeholder instead.
  deletedAt?: string;
}

// ===== Decision Trees =====

export type ConditionType = 'keyword' | 'intent' | 'sentiment' | 'default' | 'lead_status';
export type NodeAction = 'reply' | 'escalate_human' | 'book_trial' | 'send_link' | 'change_status';

export interface TreeNode {
  id: string;
  treeId: string;
  parentId?: string;
  label: string;
  conditionType: ConditionType;
  conditionValue: Record<string, unknown>;
  replyTemplate: string;
  action: NodeAction;
  actionValue: Record<string, unknown>;
  sortOrder: number;
  positionX?: number | null;
  positionY?: number | null;
  children?: TreeNode[];
  createdAt: string;
  updatedAt: string;
}

export interface DecisionTree {
  id: string;
  studioId: string;
  name: string;
  isActive: boolean;
  targetStatuses: string[];
  nodes?: TreeNode[];
  createdAt: string;
  updatedAt: string;
}

export interface FollowupStep {
  id: string;
  stepOrder: number;
  delayMinutes: number;
  messageTemplate: string;
  // Optional link to a saved message_templates row (Inbox "Snippets"). When
  // set, the linked template's body is what actually gets sent —
  // messageTemplate is the fallback text used only if the template is later
  // deleted.
  templateId?: string | null;
}

// A saved reusable message (Inbox "Snippets" tab). Mirrors the backend's
// MessageTemplate struct.
export interface MessageTemplate {
  id: string;
  name: string;
  body: string;
  channelKinds: string[];
  createdAt: string;
}

// ===== Trial Payment Page Builder =====

export type PageBlockType =
  | 'text'
  | 'image'
  | 'video'
  | 'name_field'
  | 'email_field'
  | 'gender_field'
  | 'dob_field'
  | 'amount_display'
  | 'pay_button'
  | 'card_fields';

export interface PageBlockGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
}

export type PageFontFamily =
  | 'system' | 'serif' | 'monospace' | 'georgia' | 'times' | 'courier' | 'verdana' | 'trebuchet';

export const FONT_FAMILY_STACKS: Record<PageFontFamily, string> = {
  system: 'system-ui, -apple-system, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  monospace: '"Courier New", monospace',
  georgia: 'Georgia, serif',
  times: '"Times New Roman", Times, serif',
  courier: '"Courier New", Courier, monospace',
  verdana: 'Verdana, Geneva, sans-serif',
  trebuchet: '"Trebuchet MS", sans-serif',
};

export type PageTextAlign = 'left' | 'center' | 'right';

// italic/underline/align are optional so layouts saved before these existed
// keep rendering exactly as before (left-aligned, not italic, not underlined).
export interface TextBlockContent {
  text: string; fontSize: number; color: string; weight: 'normal' | 'bold'; fontFamily: PageFontFamily;
  italic?: boolean; underline?: boolean; align?: PageTextAlign;
}
export interface ImageBlockContent { url: string; }
export interface VideoBlockContent { url: string; }
// backgroundColor/textColor/labelColor are optional so layouts saved before
// these existed keep rendering with their old hardcoded white/gray look.
export interface FieldBlockContent { label: string; backgroundColor?: string; textColor?: string; labelColor?: string; }
export interface AmountBlockContent { label: string; backgroundColor?: string; textColor?: string; labelColor?: string; }
export interface PayButtonBlockContent { label: string; color: string; }

export interface PageBlock extends PageBlockGeometry {
  id: string;
  type: PageBlockType;
  content:
    | TextBlockContent
    | ImageBlockContent
    | VideoBlockContent
    | FieldBlockContent
    | AmountBlockContent
    | PayButtonBlockContent
    | Record<string, never>; // card_fields — no configurable content
}

export interface PageBackground {
  color: string;
  imageUrl?: string;
}

export interface TrialPageLayout {
  blocks: PageBlock[] | null;
  background: PageBackground | null;
}

export interface SimulateResult {
  matched: boolean;
  nodeId?: string;
  nodeLabel?: string;
  reply?: string;
  action?: NodeAction;
  targetStatus?: string;
  traversalPath: string[];
}

// ===== Campaign Analytics =====

export interface CampaignAnalytics {
  id: string;
  name: string;
  slug: string;
  totalLeads: number;
  convertedLeads: number;
  conversionRate: number;
}

export interface PlatformAnalytics {
  platform: string;
  totalLeads: number;
  convertedLeads: number;
  conversionRate: number;
}

export interface AnalyticsSummary {
  totalLeads: number;
  newLeads: number;
  trialBookedLeads: number;
  memberLeads: number;
  droppedLeads: number;
  pausedLeads: number;
  trialToMemberRate: number;
  droppedRate: number;
  pausedRate: number;
  followupsRequired: number;
  unrespondedMessages: number;
  avgResponseTimeLapseSecs: number;
  leadToTrialTimeLapseSecs: number;
  trialToMemberTimeLapseSecs: number;
  outboundMessagesSent: number;
  purchasedLeads: number;
  connectionRate: number;
  conversionRate: number;
  byCampaign: CampaignAnalytics[];
  byPlatform: PlatformAnalytics[];
}

export interface DailyAnalyticsPoint {
  date: string;
  outboundMessagesSent: number;
  connectedLeads: number;
  convertedLeads: number;
}

// ===== KPI dashboard (studio-kpi-dashboard) =====

export type KPIPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface AITrendPoint {
  label: string;
  value: number;
}

export interface AIActivityKPI {
  aiRepliesSent: number;
  leadsHandledByAI: number;
  estimatedHoursSaved: number;
  humanHandoffRate: number;
  /** The totals behind humanHandoffRate (absent from an older API). */
  conversationsActive?: number;
  conversationsWithStaff?: number;
  trend: AITrendPoint[];
}

export interface BroadcastChannelStats {
  channel: string;
  sent: number;
  responded: number;
  responseRate: number;
}

export interface BroadcastKPI {
  byChannel: BroadcastChannelStats[];
  responseToTrial: number;
  responseToMember: number;
}

export interface LeadConversionBucket {
  converted: number;
  total: number;
  rate: number;
}

export interface CampaignConversion {
  name: string;
  slug: string;
  total: number;
  converted: number;
  rate: number;
  /** True when this bucket is an external leads sheet's landing page rather than a platform campaign. */
  isExternalSheet?: boolean;
}

export interface PlatformConversion {
  platform: string;
  total: number;
  converted: number;
  rate: number;
}

export interface LeadConversionKPI {
  hotToTrial: LeadConversionBucket;
  coldToTrial: LeadConversionBucket;
  trialToMember: LeadConversionBucket;
  byCampaign: CampaignConversion[];
  byPlatform: PlatformConversion[];
}

export interface AIVsHumanGroup {
  leads: number;
  trialBookedRate: number;
  memberRate: number;
}

export interface AIVsHumanComparisonKPI {
  aiAssisted: AIVsHumanGroup;
  humanHandled: AIVsHumanGroup;
}

export interface KPIDashboard {
  period: KPIPeriod;
  periodStart: string;
  periodEnd: string;
  aiActivity: AIActivityKPI;
  broadcast: BroadcastKPI;
  leadConversion: LeadConversionKPI;
  aiVsHuman: AIVsHumanComparisonKPI;
}

// ===== Glofox attendance =====

export interface GlofoxAttendanceRow {
  glofoxUserId: string;
  name: string;
  phone: string;
  email: string;
  planName: string;
  planLimit: number; // 0 means unlimited/unknown
  planStart: string | null;
  planEnd: string | null;
  classesAttended: number;
  updatedAt: string;
}

