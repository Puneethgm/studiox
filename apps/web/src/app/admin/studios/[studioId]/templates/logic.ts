// Pure rules for the Automatic messages screen (30): which message is selected, what counts as "default" vs "custom", the send-time
// choices and the time-zone helpers. No React, so logic.check.ts can run them under tsx.
import { zoneLabel, zoneOrUndefined } from '@/app/admin/social-planner/zone';
import { BUSINESS_NAME_TOKEN, T_AMOUNT } from '@/components/messages/tokens';

export type MessageKey = 'one-off' | 'subscription' | 'birthday' | 'glofox';
export const MESSAGE_KEYS: MessageKey[] = ['one-off', 'subscription', 'birthday', 'glofox'];

/** `?m=` → the selected message. Unknown or missing = one-off; Glofox only when the business has it. */
export function parseMessageKey(raw: string | null | undefined, glofoxShown: boolean): MessageKey {
  const k = MESSAGE_KEYS.find((x) => x === raw);
  return !k || (k === 'glofox' && !glofoxShown) ? 'one-off' : k;
}

// The default texts. They are the frontend's copy: the API only stores a custom message and treats an empty one as "use the default"
// (what the backend really sends when empty is unverified; see the report). The business name is the backend's `{{studio_name}}` token.
export const DEFAULT_ONE_OFF = `Thanks, {{lead_first_name}}! Your payment to ${BUSINESS_NAME_TOKEN} is confirmed. Receipt: {{receipt_url}}`;
export const DEFAULT_SUBSCRIPTION = `Welcome, {{lead_first_name}}! Your plan with ${BUSINESS_NAME_TOKEN} is active. Receipt: {{receipt_url}}`;
export const DEFAULT_BIRTHDAY = `Happy birthday, {{lead_first_name}}! Wishing you a great day from everyone at ${BUSINESS_NAME_TOKEN}.`;

/**
 * What saving this text stores. Empty (or only spaces) and the default text itself both mean "use the default", which is stored as an
 * empty string: the default is never saved as if it were custom.
 */
export const normalizeMessage = (text: string, defaultText: string): string => (text.trim() === '' || text === defaultText ? '' : text);

/** The list's grey line for a message with this stored value. */
export const messageState = (stored: string): 'Default text' | 'Custom text' => (stored.trim() === '' ? 'Default text' : 'Custom text');

/** The sample behind {{amount}} in the preview, in the business's own currency (the backend writes it as "61.00 SGD"). */
export const amountSample = (currency?: string): string => `${(25).toFixed(2)}${currency ? ` ${currency}` : ''}`;
export const AMOUNT_TOKEN = T_AMOUNT.token;

// ── send time ───────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');
export const timeValue = (hour: number, minute: number) => `${pad(hour)}:${pad(minute)}`;

export function parseTime(value: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const hour = Number(m[1]), minute = Number(m[2]);
  return hour <= 23 && minute <= 59 ? { hour, minute } : null;
}

/** 00:00 to 23:45 in 15-minute steps. A stored time that isn't on the grid (the API accepts any minute) is added in its place, so it is never silently changed. */
export function timeOptions(current?: { hour: number; minute: number }): string[] {
  const all = Array.from({ length: 96 }, (_, i) => timeValue(Math.floor(i / 4), (i % 4) * 15));
  if (!current) return all;
  const cur = timeValue(current.hour, current.minute);
  return all.includes(cur) ? all : [...all, cur].sort();
}

// ── time zone ───────────────────────────────────────────────────────────────

/** The zone a birthday message is sent in: its own, else the business's, else UTC. */
export const effectiveZone = (own: string | undefined | null, business: string | undefined | null): string => own || business || 'UTC';

/** "Singapore time (GMT+8)": the zone's city and its offset today. UTC stays "UTC"; a zone the browser doesn't know is shown as given. */
export function zoneText(tz: string): string {
  if (tz === 'UTC' || !zoneOrUndefined(tz)) return tz;
  const city = tz.split('/').pop()!.replace(/_/g, ' ');
  const offset = /\((GMT[^)]*)\)$/.exec(zoneLabel(tz))?.[1];
  return `${city} time${offset ? ` (${offset})` : ''}`;
}

/** True when the message has its own zone that isn't the business's: that is when "Use the business time zone" is offered. */
export const zoneDiffers = (own: string | undefined | null, business: string | undefined | null): boolean => !!own && !!business && own !== business;

// ── Glofox ─────────────────────────────────────────────────────────────────

export interface GlofoxMapping {
  trialGlofoxMembershipId: string;
  trialGlofoxPlanCode: string;
  membershipGlofoxMembershipId: string;
  membershipGlofoxPlanCode: string;
}
export const GLOFOX_FIELDS: (keyof GlofoxMapping)[] = ['trialGlofoxMembershipId', 'trialGlofoxPlanCode', 'membershipGlofoxMembershipId', 'membershipGlofoxPlanCode'];
export const hasMapping = (m: GlofoxMapping) => GLOFOX_FIELDS.some((k) => m[k].trim() !== '');

/**
 * Show the Glofox row? Only a super admin can read the business's CRM connection, so `connected` is null for everyone else: then the row
 * is shown only when the business already has mapping values (so a business that set them up can still change them).
 */
export const showGlofox = (connected: boolean | null, m: GlofoxMapping) => (connected === null ? hasMapping(m) : connected);
