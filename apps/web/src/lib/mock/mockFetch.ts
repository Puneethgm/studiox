// Router for MOCK_MODE (frontend-only, no backend/database). Set
// NEXT_PUBLIC_MOCK_MODE=1 (see package.json's "dev:mock" script) and every
// /admin/* page renders off these fixtures instead of calling the Go API —
// `requireSession`/`serverFetch`/`serverMutate` (lib/auth.ts) and the
// browser-side `api()` helper (lib/api.ts) all check `isMockMode()` first.
//
// `mockFetch` returns a specific fixture for the endpoints the pages this
// app actively develops against actually call (Studios, its per-studio
// dashboard, Analytics, CRM Integrations). For everything else it returns
// `undefined`, and the caller falls back to a generic empty object — so an
// unmocked endpoint renders an empty state instead of crashing the page.
import {
  MOCK_AI_TASK_CONFIG,
  MOCK_ANALYTICS_SUMMARY,
  MOCK_CAMPAIGNS,
  MOCK_CHANNELS,
  MOCK_CONVERSATIONS,
  MOCK_CRM_PROVIDERS,
  MOCK_DAILY_ANALYTICS,
  MOCK_GOOGLE_CREDENTIALS_STATUS,
  MOCK_LEADS,
  MOCK_LEAD_STATS,
  MOCK_LLM_STATS,
  MOCK_LLM_STUDIO_STATS,
  MOCK_MESSAGES_BY_CONVERSATION,
  MOCK_STUDIOS,
  MOCK_TEMPLATES,
} from './fixtures';
import { getMockStudio } from './settingsGeneral';

export function isMockMode(): boolean {
  return process.env.NEXT_PUBLIC_MOCK_MODE === '1';
}

// Strips the querystring — every lookup below matches on the path only,
// since the fixtures don't need to honor filters/pagination params.
function pathOnly(path: string): string {
  return path.split('?')[0] ?? path;
}

export function mockFetch(method: string, path: string): unknown {
  const p = pathOnly(path);
  const m = method.toUpperCase();

  if (m === 'GET' && p === '/api/v1/admin/studios') {
    return { studios: MOCK_STUDIOS };
  }
  const studioMatch = p.match(/^\/api\/v1\/admin\/studios\/([^/]+)$/);
  if (m === 'GET' && studioMatch) {
    return MOCK_STUDIOS.find((s) => s.id === studioMatch[1]) ?? MOCK_STUDIOS[0];
  }
  // GET /api/v1/me/studios/:id — used by both Settings and the super-admin sidebar header
  // (AppShell's useOpenedBusiness). settingsGeneral.ts owns reads/writes for this route's body
  // (patches, delete-account, password); here we only need to answer the plain GET with real fields
  // (name, slug, brandColor, …) so the sidebar doesn't try to initial a studio with no name.
  const meStudioMatch = p.match(/^\/api\/v1\/me\/studios\/([^/]+)$/);
  if (m === 'GET' && meStudioMatch) {
    return getMockStudio(meStudioMatch[1]!);
  }
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/campaigns$/.test(p)) {
    return { campaigns: MOCK_CAMPAIGNS };
  }
  if (m === 'GET' && p === '/api/v1/admin/campaigns') {
    return { campaigns: MOCK_CAMPAIGNS };
  }
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/leads\/stats$/.test(p)) {
    return MOCK_LEAD_STATS;
  }
  if (m === 'GET' && p === '/api/v1/admin/leads/stats') {
    return MOCK_LEAD_STATS;
  }
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/leads$/.test(p)) {
    return { leads: MOCK_LEADS, total: MOCK_LEADS.length };
  }
  // Single-lead detail (e.g. the Inbox's ContactDetailsPanel) — matched
  // after the plain /leads list above and the /leads/stats, /leads/sources
  // checks below so it doesn't swallow those more specific paths.
  const leadDetailMatch = p.match(/^\/api\/v1\/studios\/[^/]+\/leads\/([^/]+)$/);
  if (m === 'GET' && leadDetailMatch && !['stats', 'sources', 'tags'].includes(leadDetailMatch[1]!)) {
    return MOCK_LEADS.find((l) => l.id === leadDetailMatch[1]) ?? MOCK_LEADS[0];
  }
  if (m === 'GET' && (/\/leads\/sources$/.test(p))) {
    return ['instagram', 'referral', 'facebook', 'walk-in'];
  }
  if (m === 'GET' && (/\/leads\/tags$/.test(p))) {
    return ['vip', 'referral'];
  }
  if (m === 'GET' && p === '/api/v1/admin/leads') {
    return { leads: MOCK_LEADS, total: MOCK_LEADS.length };
  }
  if (m === 'GET' && p === '/api/v1/admin/crm-providers') {
    return { providers: MOCK_CRM_PROVIDERS };
  }
  if (m === 'GET' && /^\/api\/v1\/admin\/ai-task-configs\//.test(p)) {
    return MOCK_AI_TASK_CONFIG;
  }
  if (m === 'GET' && p === '/api/v1/admin/google-credentials') {
    return MOCK_GOOGLE_CREDENTIALS_STATUS;
  }
  // Studio/global dashboard analytics — DashboardClient.tsx calls these
  // two in parallel for whatever date range is selected.
  if (m === 'GET' && /\/analytics\/daily$/.test(p)) {
    return { points: MOCK_DAILY_ANALYTICS };
  }
  if (m === 'GET' && /\/analytics$/.test(p)) {
    return MOCK_ANALYTICS_SUMMARY;
  }
  if (m === 'GET' && p === '/api/v1/admin/llm-stats') {
    return { stats: MOCK_LLM_STATS, studioStats: MOCK_LLM_STUDIO_STATS };
  }

  // ───────── Inbox ─────────
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/messaging\/conversations$/.test(p)) {
    return { conversations: MOCK_CONVERSATIONS, total: MOCK_CONVERSATIONS.length };
  }
  const conversationMessagesMatch = p.match(/^\/api\/v1\/studios\/[^/]+\/messaging\/conversations\/([^/]+)\/messages$/);
  if (m === 'GET' && conversationMessagesMatch) {
    const id = conversationMessagesMatch[1]!;
    return { messages: MOCK_MESSAGES_BY_CONVERSATION[id] ?? [] };
  }
  const conversationMatch = p.match(/^\/api\/v1\/studios\/[^/]+\/messaging\/conversations\/([^/]+)$/);
  if (m === 'GET' && conversationMatch) {
    return MOCK_CONVERSATIONS.find((c) => c.id === conversationMatch[1]) ?? MOCK_CONVERSATIONS[0];
  }
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/messaging\/channels$/.test(p)) {
    return { channels: MOCK_CHANNELS };
  }
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/messaging\/templates$/.test(p)) {
    return { templates: MOCK_TEMPLATES };
  }
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/messaging\/trigger-links$/.test(p)) {
    return { triggerLinks: [] };
  }
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/messaging\/jobs$/.test(p)) {
    return { jobs: [] };
  }
  if (m === 'GET' && /^\/api\/v1\/studios\/[^/]+\/users$/.test(p)) {
    return { users: [{ id: 'mock-user-1', email: 'demo@1herosocial.local', role: 'super_admin' }] };
  }

  // Any mutating call (toggle active, save settings, etc.) — accepted and
  // no-op'd rather than hitting a backend that isn't there.
  if (m !== 'GET') {
    return { ok: true };
  }

  return undefined;
}
