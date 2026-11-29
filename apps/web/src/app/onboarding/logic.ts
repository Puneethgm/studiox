// The setup form's rules and how its API answers are read. Pure, so logic.check.ts can run them.

export type ProvisionField = 'studioName' | 'contactPhone' | 'adminPassword';

/** The digits of what was typed, or null unless it's 6 to 15 digits once spaces and dashes are gone. */
export function phoneDigits(input: string): string | null {
  const digits = input.replace(/[\s-]/g, '');
  return /^\d{6,15}$/.test(digits) ? digits : null;
}

// Where a leading 0 is part of the number rather than the national dialling prefix.
const KEEPS_ZERO = new Set(['IT', 'VA', 'SM', 'CI', 'CG']);

/**
 * E.164: the country code, then the number without its national "0" prefix ("0412 345 678" in Australia is +61412345678).
 * ponytail: covers the common prefix only; libphonenumber-js would know every country's rules.
 */
export function toE164(country: { iso: string; dial: string }, digits: string): string {
  return `${country.dial}${KEEPS_ZERO.has(country.iso) ? digits : digits.replace(/^0/, '')}`;
}

export const loginHref = (email?: string) => (email ? `/login?email=${encodeURIComponent(email)}` : '/login');

/** The sign-in address, if the success reply carries one (none is documented, so both likely names are read). */
export function emailFrom(body: unknown): string | undefined {
  const b = (body ?? {}) as Record<string, unknown>;
  return [b.adminEmail, b.email].find((v): v is string => typeof v === 'string' && v.includes('@'));
}

export interface ProvisionError {
  /** The link itself is the problem: show that screen instead of an error under the form. */
  state: 'expired' | 'used' | null;
  /** The server's own message, if it sent one. */
  message: string | null;
  fields: Partial<Record<ProvisionField, string>>;
}

// The API's wording isn't in this repo, so these are matched on a status, a `code`, or a plain phrase in the message. The words
// have to sit together ("this session has expired"): "workspace" or "checkout" somewhere in a sentence about a taken name or a
// bad phone number must not swap the form for a dead-end screen. A bare 409 or "already exists" is not enough either.
const USED_CODES = ['already_used', 'session_used', 'already_provisioned'];
const EXPIRED_CODES = ['expired', 'session_expired', 'checkout_session_expired', 'invalid_session', 'session_not_found'];
/** "session", "session ID", "session cs_123", "link", then any of "is / has been / now". */
const SUBJECT = String.raw`( id)?( cs_\w+)?( (is|has|have|was|been|now))*`;
const USED_TEXT = new RegExp([
  String.raw`\b(session|link|payment|subscription|checkout)${SUBJECT} already (been )?(used|provisioned|set ?up|completed|redeemed)\b`,
  String.raw`\bworkspace( (is|has|was|been))* already (been )?(provisioned|set ?up|created|completed)\b`,
  String.raw`\balready (been )?provisioned\b`,
].join('|'), 'i');
const EXPIRED_TEXT = new RegExp([
  String.raw`\b(session|link)${SUBJECT}( no longer valid( or( has)?)?)? (expired|invalid|unknown|not found|does not exist)\b`,
  String.raw`\b(expired|invalid|unknown) ((stripe )?checkout( session)?|session|setup link)\b`,
  String.raw`no such checkout\.session`,
].join('|'), 'i');

function fieldFor(key: string): ProvisionField | 'session' | null {
  const k = key.toLowerCase().replace(/[^a-z]/g, '');
  if (k === 'sessionid') return 'session';
  if (k === 'studioname' || k === 'businessname') return 'studioName';
  if (k === 'contactphone' || k === 'phone') return 'contactPhone';
  if (k === 'adminpassword' || k === 'password') return 'adminPassword';
  return null;
}

export function readProvisionError(status: number, body: unknown): ProvisionError {
  const b = (body ?? {}) as { error?: unknown; message?: unknown; code?: unknown; details?: unknown };
  let message = [b.error, b.message].find((v): v is string => typeof v === 'string' && !!v.trim()) ?? null;
  const code = typeof b.code === 'string' ? b.code.toLowerCase() : '';

  const fields: ProvisionError['fields'] = {};
  const other: string[] = [];
  let aboutSession = '';
  for (const [key, value] of Object.entries(b.details && typeof b.details === 'object' ? b.details : {})) {
    if (typeof value !== 'string' || !value) continue;
    const field = fieldFor(key);
    if (field === 'session') aboutSession = value;
    else if (field) fields[field] = value;
    else other.push(value);
  }
  // A problem with a field is something to fix here, whatever else the reply says.
  if (!Object.keys(fields).length) {
    const text = `${aboutSession} ${message ?? ''}`;
    if (USED_CODES.includes(code) || USED_TEXT.test(text)) return { state: 'used', message, fields };
    if (status === 410 || EXPIRED_CODES.includes(code) || EXPIRED_TEXT.test(text)) return { state: 'expired', message, fields };
  }
  const extra = [aboutSession, ...other].filter(Boolean).join(' ');
  if (extra) message = message ? `${message} ${extra}` : extra;
  return { state: null, message, fields };
}
