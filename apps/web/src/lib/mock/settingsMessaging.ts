// Demo-mode handlers for Business Settings (screen 34): Integrations, messages and AI timing, document reading.
// Return `undefined` for anything you don't handle, so the rest of mockFetch still sees it.
// Everything here is per business and writable, so a save shows after a refresh. State lives on `globalThis`, not in module
// variables: Next compiles instrumentation.ts (which answers Server Action fetches) separately from the pages, so each side
// gets its own copy of this module, and a plain `const` would be saved by one copy and read by the other.
import { MOCK_STUDIO_SETTINGS } from './fixtures';
import { patchMockStudio } from './settingsGeneral';

// One flat record per business, named exactly like the API fields (`enabled` is the Glofox first-visit switch).
type State = {
  whatsappSendSpacingSeconds: number; whatsappDailyMessageLimit: number; enabled: boolean;
  coldNeverRepliedDays: number; coldStalledDays: number;
  initialContactDelayMinutes: number; aiReplyDelaySeconds: number; staffActiveWindowMinutes: number;
  aiActiveHoursEnabled: boolean; aiActiveHoursStart: string; aiActiveHoursEnd: string; aiActiveHoursTimezone: string;
  hasApiKey: boolean; keySuffix?: string;
};

// What the API answers for a business that never saved anything (the defaults the old settings page showed).
const DEFAULTS: State = {
  whatsappSendSpacingSeconds: 20, whatsappDailyMessageLimit: 48, enabled: false,
  coldNeverRepliedDays: 1, coldStalledDays: 7,
  initialContactDelayMinutes: 0, aiReplyDelaySeconds: 0, staffActiveWindowMinutes: 10,
  aiActiveHoursEnabled: false, aiActiveHoursStart: '00:00', aiActiveHoursEnd: '23:59', aiActiveHoursTimezone: 'UTC',
  hasApiKey: false,
};

// Harbour Café keeps the original fixture values. The others differ on purpose, so scoping by business can be seen:
// Northwind has its own limits and a saved key, Lumen Legal an overnight window, Maple Lane no daily limit, Fresh Start
// (brand new) has nothing saved. Only Harbour Café has the Glofox switch on.
const fx = MOCK_STUDIO_SETTINGS as Record<string, Record<string, unknown>>;
const SEEDS: Record<string, Partial<State>> = {
  'studio-1': Object.assign({}, ...['send-spacing', 'daily-message-limit', 'glofox-first-session', 'cold-lead-thresholds', 'initial-contact-delay', 'ai-reply-delay', 'staff-active-window', 'ai-active-hours', 'mistral-key'].map((k) => fx[k])),
  'studio-2': { whatsappSendSpacingSeconds: 15, whatsappDailyMessageLimit: 120, coldNeverRepliedDays: 2, coldStalledDays: 10, initialContactDelayMinutes: 2, aiReplyDelaySeconds: 10, staffActiveWindowMinutes: 20, aiActiveHoursEnabled: true, aiActiveHoursStart: '08:00', aiActiveHoursEnd: '18:00', aiActiveHoursTimezone: 'America/New_York', hasApiKey: true, keySuffix: 'Q4xz' },
  'studio-3': { aiActiveHoursTimezone: 'Europe/London' },
  'studio-4': { whatsappSendSpacingSeconds: 30, aiActiveHoursEnabled: true, aiActiveHoursStart: '07:00', aiActiveHoursEnd: '19:00', aiActiveHoursTimezone: 'Australia/Sydney' },
  'studio-7': { aiActiveHoursEnabled: true, aiActiveHoursStart: '22:00', aiActiveHoursEnd: '02:00', aiActiveHoursTimezone: 'America/New_York' },
  'studio-9': { whatsappDailyMessageLimit: 0 },
};

const g = globalThis as typeof globalThis & { __mockMessagingState?: Map<string, State> };
const store = (g.__mockMessagingState ??= new Map<string, State>());
const stateOf = (id: string): State => {
  let s = store.get(id);
  if (!s) store.set(id, (s = { ...DEFAULTS, ...SEEDS[id] }));
  return s;
};

// Which fields each endpoint reads and writes (the GET answer and the PUT body use the same names).
const FIELDS: Record<string, (keyof State)[]> = {
  'send-spacing': ['whatsappSendSpacingSeconds'],
  'daily-message-limit': ['whatsappDailyMessageLimit'],
  'glofox-first-session': ['enabled'],
  'cold-lead-thresholds': ['coldNeverRepliedDays', 'coldStalledDays'],
  'ai-active-hours': ['aiActiveHoursEnabled', 'aiActiveHoursStart', 'aiActiveHoursEnd', 'aiActiveHoursTimezone'],
  'initial-contact-delay': ['initialContactDelayMinutes'],
  'ai-reply-delay': ['aiReplyDelaySeconds'],
  'staff-active-window': ['staffActiveWindowMinutes'],
  'mistral-key': ['hasApiKey', 'keySuffix'],
};

/**
 * Demo of "Test and save" for the Mistral key. Empty key = test the saved one. Any typed key passes, except one containing
 * "invalid" (so the failure message can be seen); a key that passes is saved and its last four characters become the suffix.
 */
export function mockMistralTest(studioId: string, apiKey: string): { ok: true } | { ok: false; error: string } {
  const s = stateOf(studioId);
  const key = apiKey.trim();
  if (!key) return s.hasApiKey ? { ok: true } : { ok: false, error: 'Add a key to test.' };
  if (/invalid/i.test(key)) return { ok: false, error: 'Mistral rejected this key. Check it and try again.' };
  s.hasApiKey = true;
  s.keySuffix = key.slice(-4);
  return { ok: true };
}

/** Demo of saving Meta / Google Ads on the business record (the real call is PATCH /me/studios/:id). Secrets are never kept, only the "has…" flags. */
export function saveMockIntegrations(studioId: string, f: Partial<Record<'metaAppId' | 'metaAppSecret' | 'googleClientId' | 'googleClientSecret' | 'googleDeveloperToken', string>>) {
  const patch: Record<string, unknown> = {};
  if (f.metaAppId !== undefined) patch.metaAppId = f.metaAppId;
  if (f.googleClientId !== undefined) patch.googleClientId = f.googleClientId;
  if (f.metaAppSecret) patch.hasMetaAppSecret = true;
  if (f.googleClientSecret) patch.hasGoogleClientSecret = true;
  if (f.googleDeveloperToken) patch.hasGoogleDeveloperToken = true;
  patchMockStudio(studioId, patch);
}

const MESSAGING = /^\/api\/v1\/studios\/([^/]+)\/(?:messaging\/settings\/(send-spacing|daily-message-limit|glofox-first-session|cold-lead-thresholds|ai-active-hours)|(initial-contact-delay|ai-reply-delay|staff-active-window))$/;
const MISTRAL = /^\/api\/v1\/me\/studios\/([^/]+)\/mistral-key(\/test)?$/;

export function mockMessaging(method: string, path: string, _q: URLSearchParams, body: unknown): unknown {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

  const mistral = path.match(MISTRAL);
  if (mistral?.[2]) return method === 'POST' ? mockMistralTest(mistral[1]!, String(b.apiKey ?? '')) : undefined;

  const messaging = mistral ? null : path.match(MESSAGING);
  const id = (mistral ?? messaging)?.[1];
  const key = mistral ? 'mistral-key' : messaging?.[2] ?? messaging?.[3];
  if (!id || !key) return undefined;

  const s = stateOf(id);
  const fields = FIELDS[key]!;
  if (method === 'GET') return Object.fromEntries(fields.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
  if (method === 'PUT' && !mistral) {
    for (const k of fields) if (k in b) (s as Record<string, unknown>)[k] = b[k];
    return { ok: true };
  }
  return undefined;
}
