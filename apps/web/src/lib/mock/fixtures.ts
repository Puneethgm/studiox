// Static fixture data for MOCK_MODE (see ./mockFetch.ts) — lets the whole
// admin app render with zero backend/database, for a colleague doing
// frontend-only work. Not used when MOCK_MODE is off; never imported by
// real data-fetching code paths otherwise.

export const MOCK_ME = {
  id: 'mock-user-1',
  email: 'demo@1herosocial.local',
  role: 'super_admin' as const,
  username: 'demo',
  permissions: null,
  mustResetPassword: false,
  themeMode: 'light' as const,
  accentColor: 'ocean-blue' as const,
};

export const MOCK_STUDIOS = [
  {
    id: 'studio-1',
    slug: 'greenleaf-fitness',
    name: 'GreenLeaf Fitness',
    brandColor: '#266df0',
    logoUrl: '',
    contactEmail: 'hello@greenleaffitness.com',
    contactPhone: '+1 555 0101',
    active: true,
    managedBy1Hero: true,
    aiAccessEnabled: true,
    createdAt: '2026-06-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
    campaignCount: 3,
    leadCount: 42,
  },
  {
    id: 'studio-2',
    slug: 'ironcore-gym',
    name: 'IronCore Gym',
    brandColor: '#266df0',
    logoUrl: '',
    contactEmail: 'team@ironcoregym.com',
    contactPhone: '+1 555 0102',
    active: true,
    managedBy1Hero: true,
    aiAccessEnabled: true,
    createdAt: '2026-04-12T10:00:00Z',
    updatedAt: '2026-10-20T10:00:00Z',
    campaignCount: 5,
    leadCount: 98,
  },
  {
    id: 'studio-3',
    slug: 'pulse-yoga-studio',
    name: 'Pulse Yoga Studio',
    brandColor: '#266df0',
    logoUrl: '',
    contactEmail: 'studio@pulseyoga.com',
    contactPhone: '+1 555 0103',
    active: false,
    managedBy1Hero: true,
    aiAccessEnabled: false,
    createdAt: '2026-02-05T10:00:00Z',
    updatedAt: '2026-09-15T10:00:00Z',
    campaignCount: 4,
    leadCount: 47,
  },
];

export const MOCK_CAMPAIGNS = [
  {
    id: 'campaign-1',
    studioId: 'studio-1',
    studioSlug: 'greenleaf-fitness',
    studioName: 'GreenLeaf Fitness',
    slug: 'new-year-trial',
    name: 'New Year Trial',
    description: '2-week free trial for new members',
    fitnessPlans: ['Trial'],
    active: true,
    createdBy: 'mock-user-1',
    createdAt: '2026-09-01T10:00:00Z',
    updatedAt: '2026-10-01T10:00:00Z',
    leadCount: 18,
    shareUrl: 'https://example.com/l/greenleaf-fitness/new-year-trial',
  },
  {
    id: 'campaign-2',
    studioId: 'studio-2',
    studioSlug: 'ironcore-gym',
    studioName: 'IronCore Gym',
    slug: 'summer-shred',
    name: 'Summer Shred',
    description: '6-week transformation challenge',
    fitnessPlans: ['Pro'],
    active: true,
    createdBy: 'mock-user-1',
    createdAt: '2026-05-01T10:00:00Z',
    updatedAt: '2026-08-01T10:00:00Z',
    leadCount: 31,
    shareUrl: 'https://example.com/l/ironcore-gym/summer-shred',
  },
];

export const MOCK_LEADS = [
  {
    id: 'lead-1',
    studioId: 'studio-1',
    studioName: 'GreenLeaf Fitness',
    studioSlug: 'greenleaf-fitness',
    campaignId: 'campaign-1',
    campaignName: 'New Year Trial',
    campaignSlug: 'new-year-trial',
    name: 'Alex Rivera',
    firstName: 'Alex',
    lastName: 'Rivera',
    email: 'alex.rivera@example.com',
    phone: '+1 555 0111',
    fitnessPlan: 'Trial',
    goals: 'Lose weight, build strength',
    source: 'instagram',
    status: 'trial_booked' as const,
    currency: 'USD',
    notes: '',
    contactAttempts: 2,
    contactMade: true,
    hotLead: true,
    trialPurchased: true,
    trialAttended: false,
    memberSold: false,
    monthlyFee: 0,
    offer: '',
    furtherNotes: '',
    dndEnabled: false,
    tags: ['vip'],
    createdAt: '2026-11-10T10:00:00Z',
    updatedAt: '2026-11-12T10:00:00Z',
  },
  {
    id: 'lead-2',
    studioId: 'studio-2',
    studioName: 'IronCore Gym',
    studioSlug: 'ironcore-gym',
    campaignId: 'campaign-2',
    campaignName: 'Summer Shred',
    campaignSlug: 'summer-shred',
    name: 'Jordan Lee',
    firstName: 'Jordan',
    lastName: 'Lee',
    email: 'jordan.lee@example.com',
    phone: '+1 555 0112',
    fitnessPlan: 'Pro',
    goals: 'Train for a marathon',
    source: 'referral',
    status: 'member' as const,
    currency: 'USD',
    notes: '',
    contactAttempts: 1,
    contactMade: true,
    hotLead: false,
    trialPurchased: true,
    trialAttended: true,
    memberSold: true,
    monthlyFee: 89,
    offer: 'Founding member rate',
    furtherNotes: '',
    dndEnabled: false,
    tags: [],
    createdAt: '2026-10-02T10:00:00Z',
    updatedAt: '2026-10-20T10:00:00Z',
  },
];

export const MOCK_LEAD_STATS = {
  total: 187,
  byStatus: {
    new: 64,
    contacted: 48,
    trial_booked: 29,
    member: 31,
    dropped: 11,
    paused: 4,
  },
  trend: {
    totalLeads: { current: 187, previous: 152 },
    newLeads: { current: 64, previous: 58 },
    trialBookings: { current: 29, previous: 21 },
    activeMembers: { current: 31, previous: 24 },
  },
};

export const MOCK_CRM_PROVIDERS = [
  { id: 'glofox', name: 'Glofox', connected: true, studiosConnected: 2 },
  { id: 'mindbody', name: 'Mindbody', connected: false, studiosConnected: 0 },
];

export const MOCK_AI_TASK_CONFIG = {
  purpose: 'crm_doc_parsing',
  model: 'claude-sonnet-5-5',
  enabled: true,
};

export const MOCK_GOOGLE_CREDENTIALS_STATUS = {
  configured: false,
};

// ───────── Inbox ─────────

export const MOCK_CONVERSATIONS = [
  {
    id: 'conv-1',
    studioId: 'studio-1',
    channelAccountId: 'channel-1',
    channelKind: 'whatsapp_meta' as const,
    channelHandle: '+1 555 0199',
    contactIdentityId: 'contact-1',
    contactDisplayName: 'Alex Rivera',
    contactValue: '+1 555 0111',
    externalThreadId: 'ext-1',
    leadId: 'lead-1',
    leadStatus: 'trial_booked' as const,
    status: 'open' as const,
    unreadCount: 2,
    lastMessageAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    lastMessagePreview: "Yes, 6pm works great — see you then!",
    lastMessageDirection: 'inbound' as const,
    aiEnabled: true,
    dndEnabled: false,
    createdAt: '2026-11-10T10:00:00Z',
    updatedAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    isStarred: true,
  },
  {
    id: 'conv-2',
    studioId: 'studio-1',
    channelAccountId: 'channel-1',
    channelKind: 'instagram_meta' as const,
    channelHandle: '@greenleaffitness',
    contactIdentityId: 'contact-2',
    contactDisplayName: 'Jordan Lee',
    contactValue: '@jordanleefit',
    externalThreadId: 'ext-2',
    leadId: 'lead-2',
    leadStatus: 'member' as const,
    status: 'open' as const,
    unreadCount: 0,
    lastMessageAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(),
    lastMessagePreview: "Thanks for the welcome pack!",
    lastMessageDirection: 'inbound' as const,
    aiEnabled: true,
    dndEnabled: false,
    createdAt: '2026-10-02T10:00:00Z',
    updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(),
    isStarred: false,
  },
  {
    id: 'conv-3',
    studioId: 'studio-1',
    channelAccountId: 'channel-2',
    channelKind: 'sms' as const,
    contactIdentityId: 'contact-3',
    contactDisplayName: 'Priya Nair',
    contactValue: '+1 555 0133',
    externalThreadId: 'ext-3',
    status: 'snoozed' as const,
    unreadCount: 0,
    lastMessageAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
    lastMessagePreview: "Can I get a refund for this month?",
    lastMessageDirection: 'inbound' as const,
    aiEnabled: false,
    dndEnabled: false,
    createdAt: '2026-09-15T10:00:00Z',
    updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
    isStarred: false,
  },
];

export const MOCK_MESSAGES_BY_CONVERSATION: Record<string, unknown[]> = {
  'conv-1': [
    { id: 'msg-1', conversationId: 'conv-1', studioId: 'studio-1', direction: 'inbound', sourceKind: 'customer', body: 'Hi! Do you have any trial slots open this week?', status: 'read', sentAt: new Date(Date.now() - 1000 * 60 * 40).toISOString(), createdAt: new Date(Date.now() - 1000 * 60 * 40).toISOString() },
    { id: 'msg-2', conversationId: 'conv-1', studioId: 'studio-1', direction: 'outbound', sourceKind: 'ai', body: "Hi Alex! Yes — we've got 6pm and 7:30pm open this Thursday. Which works better for you?", status: 'read', sentAt: new Date(Date.now() - 1000 * 60 * 35).toISOString(), createdAt: new Date(Date.now() - 1000 * 60 * 35).toISOString() },
    { id: 'msg-3', conversationId: 'conv-1', studioId: 'studio-1', direction: 'inbound', sourceKind: 'customer', body: 'Yes, 6pm works great — see you then!', status: 'delivered', sentAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(), createdAt: new Date(Date.now() - 1000 * 60 * 12).toISOString() },
  ],
  'conv-2': [
    { id: 'msg-4', conversationId: 'conv-2', studioId: 'studio-1', direction: 'outbound', sourceKind: 'studio_user', body: 'Welcome to the studio, Jordan! Your welcome pack is on its way.', status: 'read', sentAt: new Date(Date.now() - 1000 * 60 * 60 * 4).toISOString(), createdAt: new Date(Date.now() - 1000 * 60 * 60 * 4).toISOString() },
    { id: 'msg-5', conversationId: 'conv-2', studioId: 'studio-1', direction: 'inbound', sourceKind: 'customer', body: 'Thanks for the welcome pack!', status: 'read', sentAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(), createdAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString() },
  ],
  'conv-3': [
    { id: 'msg-6', conversationId: 'conv-3', studioId: 'studio-1', direction: 'inbound', sourceKind: 'customer', body: 'Can I get a refund for this month?', status: 'delivered', sentAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(), createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString() },
  ],
};

export const MOCK_CHANNELS = [
  { id: 'channel-1', studioId: 'studio-1', kind: 'whatsapp_meta', handle: '+1 555 0199', status: 'connected' },
  { id: 'channel-2', studioId: 'studio-1', kind: 'sms', handle: '+1 555 0133', status: 'connected' },
];

export const MOCK_TEMPLATES = [
  { id: 'tpl-1', studioId: 'studio-1', name: 'Trial reminder', body: "Hi {{firstName}}, just a reminder about your trial session tomorrow at {{time}}!" },
  { id: 'tpl-2', studioId: 'studio-1', name: 'Welcome message', body: "Welcome to {{studioName}}, {{firstName}}! We're excited to have you." },
];

export const MOCK_ANALYTICS_SUMMARY = {
  totalLeads: 187,
  newLeads: 64,
  trialBookedLeads: 29,
  memberLeads: 31,
  droppedLeads: 11,
  pausedLeads: 4,
  trialToMemberRate: 0.42,
  droppedRate: 0.06,
  pausedRate: 0.02,
  followupsRequired: 7,
  unrespondedMessages: 3,
  avgResponseTimeLapseSecs: 420,
  leadToTrialTimeLapseSecs: 7200,
  trialToMemberTimeLapseSecs: 259200,
  outboundMessagesSent: 512,
  purchasedLeads: 29,
  connectionRate: 0.71,
  conversionRate: 0.31,
  byCampaign: [],
  byPlatform: [],
};

// LLM Monitor page — a handful of rows across providers/days so its
// charts and tables have something to draw instead of an empty state.
export const MOCK_LLM_STATS = Array.from({ length: 6 }, (_, i) => {
  const d = new Date();
  d.setDate(d.getDate() - i);
  const providers = ['groq', 'claude', 'gemini'];
  const provider = providers[i % providers.length]!;
  return {
    provider,
    model: provider === 'groq' ? 'openai/gpt-oss-120b' : provider === 'claude' ? 'claude-sonnet-5-5' : 'gemini-2.5-flash',
    count: 40 + i * 6,
    successCount: 38 + i * 6,
    avgLatencyMs: 420 + i * 15,
    tokensIn: 12000 + i * 900,
    tokensOut: 4200 + i * 300,
    costUsd: 0.42 + i * 0.05,
    date: d.toISOString().slice(0, 10),
  };
});

export const MOCK_LLM_STUDIO_STATS = [
  { studioId: 'studio-1', studioName: 'GreenLeaf Fitness', provider: 'groq', model: 'openai/gpt-oss-120b', count: 120, successCount: 116, avgLatencyMs: 440, tokensIn: 38000, tokensOut: 12000, costUsd: 1.9 },
  { studioId: 'studio-2', studioName: 'IronCore Gym', provider: 'claude', model: 'claude-sonnet-5-5', count: 86, successCount: 84, avgLatencyMs: 510, tokensIn: 29000, tokensOut: 9500, costUsd: 2.4 },
];

// 14 days of fake daily points, most recent last — shaped for
// PerformanceTrendsChart (DailyAnalyticsPoint[]).
export const MOCK_DAILY_ANALYTICS = Array.from({ length: 14 }, (_, i) => {
  const d = new Date();
  d.setDate(d.getDate() - (13 - i));
  return {
    date: d.toISOString().slice(0, 10),
    outboundMessagesSent: 20 + Math.round(Math.sin(i / 2) * 10 + i),
    connectedLeads: 2 + (i % 5),
    convertedLeads: i % 3 === 0 ? 1 : 0,
  };
});

// ───────── Decision trees + follow-ups (demo mode only — ./businessDecisionTrees.ts) ─────────

const DT_NOW = Date.now();
const DT_DAY = 24 * 60 * 60 * 1000;
const dtAgo = (ms: number) => new Date(DT_NOW - ms).toISOString();

export const MOCK_FOLLOWUP_STEPS = [
  { id: 'fs-1', stepOrder: 1, delayMinutes: 60, messageTemplate: 'Hi {{firstName}}, just checking you saw our last message?', templateId: null },
  { id: 'fs-2', stepOrder: 2, delayMinutes: 1440, messageTemplate: 'Still keen? Happy to answer any questions.', templateId: 'tpl-2' },
  { id: 'fs-3', stepOrder: 3, delayMinutes: 4320, messageTemplate: 'Last nudge from us — reply any time and we’ll pick it up.', templateId: null },
];

function dtNode(id: string, treeId: string, label: string, conditionType: string, conditionValue: Record<string, unknown>, reply: string, action: string, children: unknown[] = [], parentId?: string, actionValue: Record<string, unknown> = {}) {
  return { id, treeId, parentId, label, conditionType, conditionValue, replyTemplate: reply, action, actionValue, sortOrder: 0, positionX: null, positionY: null, children, createdAt: dtAgo(20 * DT_DAY), updatedAt: dtAgo(2 * DT_DAY) };
}

export const MOCK_DECISION_TREES = [
  {
    id: 'tree-1', studioId: 'studio-1', name: 'New enquiry triage', isActive: true, targetStatuses: ['new', 'contacted'], createdAt: dtAgo(40 * DT_DAY), updatedAt: dtAgo(2 * DT_DAY),
    nodes: [
      dtNode('n-1', 'tree-1', 'Booking request', 'keyword', { keywords: ['book', 'table', 'reservation'] }, 'Happy to book you in! What day and how many guests?', 'book_trial', [
        dtNode('n-1a', 'tree-1', 'Large group (8+)', 'keyword', { keywords: ['8', 'party', 'group'] }, 'For groups of 8+ we take a small deposit. Here’s the link.', 'send_link', [], 'n-1', { url: 'https://example.com/deposit' }),
      ]),
      dtNode('n-2', 'tree-1', 'Catering', 'intent', { intent: 'catering_enquiry' }, 'Here’s our catering menu — how many people?', 'reply'),
      dtNode('n-3', 'tree-1', 'Complaint', 'sentiment', { sentiment: 'negative' }, 'Sorry to hear that — a team member will reply shortly.', 'escalate_human'),
      dtNode('n-4', 'tree-1', 'Fallback', 'default', {}, 'Thanks for your message! A team member will be with you soon.', 'reply'),
    ],
  },
  { id: 'tree-2', studioId: 'studio-1', name: 'Win-back (paused leads)', isActive: false, targetStatuses: ['paused', 'dropped'], createdAt: dtAgo(25 * DT_DAY), updatedAt: dtAgo(10 * DT_DAY), nodes: [dtNode('n-5', 'tree-2', 'Re-engage', 'lead_status', { statuses: ['paused'] }, 'We miss you! Here’s 10% off your next visit.', 'change_status', [], undefined, { target_status: 'contacted' })] },
  { id: 'tree-3', studioId: 'studio-1', name: 'Untitled tree (empty)', isActive: false, targetStatuses: [], createdAt: dtAgo(1 * DT_DAY), updatedAt: dtAgo(1 * DT_DAY), nodes: [] },
  { id: 'tree-4', studioId: 'studio-2', name: 'Appointment requests', isActive: true, targetStatuses: ['new'], createdAt: dtAgo(60 * DT_DAY), updatedAt: dtAgo(5 * DT_DAY), nodes: [dtNode('n-6', 'tree-4', 'Appointment', 'keyword', { keywords: ['appointment', 'book'] }, 'We have openings Tuesday and Thursday — which suits you?', 'book_trial')] },
];

const SHEET_BASE = { tabName: 'Leads', nameColumn: 'A', firstNameColumn: '', lastNameColumn: '', emailColumn: 'B', phoneColumn: 'C', sourceColumn: 'D', notesColumn: 'E', dateColumn: 'F', hotLeadColumn: '', trialPurchasedColumn: '', continueAiAfterGreeting: true, autoContactEnabled: true, active: true };
export const MOCK_EXTERNAL_SHEETS = [
  { ...SHEET_BASE, id: 'sheet-1', spreadsheetId: '1AbCdEfGhIjKlMnOpQrStUvWxYz-demo' },
  { ...SHEET_BASE, id: 'sheet-2', spreadsheetId: '1ZyXwVuTsRqPoNmLkJiHgFeDcBa-events', tabName: 'Event enquiries', autoContactEnabled: false, active: false },
];

export const MOCK_STUDIO_SETTINGS: Record<string, unknown> = {
  'sheets-settings': { spreadsheetId: '1AbCdEfGhIjKlMnOpQrStUvWxYz-demo', tabName: 'Leads', active: true },
  'initial-contact-delay': { initialContactDelayMinutes: 5 },
  'daily-message-limit': { whatsappDailyMessageLimit: 250 },
  'glofox-first-session': { enabled: true },
  'cold-lead-thresholds': { coldNeverRepliedDays: 3, coldStalledDays: 7 },
  'send-spacing': { whatsappSendSpacingSeconds: 8 },
  'staff-active-window': { staffActiveWindowMinutes: 30 },
  'ai-reply-delay': { aiReplyDelaySeconds: 20 },
  'ai-active-hours': { aiActiveHoursEnabled: true, aiActiveHoursStart: '07:00', aiActiveHoursEnd: '22:00', aiActiveHoursTimezone: 'America/New_York' },
  'external-sheet-settings': MOCK_EXTERNAL_SHEETS[0],
  'mistral-key': { hasApiKey: true, keySuffix: 'M7tw' },
};
