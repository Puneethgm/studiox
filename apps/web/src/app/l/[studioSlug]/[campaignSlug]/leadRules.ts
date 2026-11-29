// The public lead form's rules (screen 44), kept pure so they can be checked: leadRules.check.ts.
// The server's own rules aren't in this repo so these are
// assumptions to confirm (BACKEND-NEEDS.md, "Public campaign pages").

export type FieldName = 'firstName' | 'lastName' | 'email' | 'phone' | 'choice' | 'notes';
export type FieldErrors = Partial<Record<FieldName, string>>;

/** Top to bottom, as on screen: the first one with an error takes the focus. */
export const FIELD_ORDER: FieldName[] = ['firstName', 'lastName', 'email', 'phone', 'choice', 'notes'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What is left once spaces, dashes, brackets and a leading + are removed. */
export const phoneDigits = (v: string) => v.replace(/[\s\-()[\]]/g, '').replace(/^\+/, '');

/** The message for one field, or undefined when it is fine. The select and the notes have nothing to check here. */
export function fieldError(name: FieldName, value: string): string | undefined {
  if (name === 'firstName') return value.trim() ? undefined : 'Enter your first name';
  if (name === 'lastName') return value.trim() ? undefined : 'Enter your last name';
  if (name === 'email') return EMAIL_RE.test(value.trim()) ? undefined : 'Enter a valid email, like name@example.com';
  if (name === 'phone') return /^\d{6,15}$/.test(phoneDigits(value.trim())) ? undefined : 'Enter a valid phone number';
  return undefined;
}

export function validateLead(values: Record<FieldName, string>): FieldErrors {
  const out: FieldErrors = {};
  for (const name of FIELD_ORDER) {
    const message = fieldError(name, values[name]);
    if (message) out[name] = message;
  }
  return out;
}

// The API's field names (`fitnessPlan`, `goals`) -> the form's.
const FROM_API: Record<string, FieldName> = { firstName: 'firstName', lastName: 'lastName', email: 'email', phone: 'phone', fitnessPlan: 'choice', goals: 'notes' };

/** A 422's `details` as field errors, in the server's own words. Keys the form doesn't have are ignored. */
export function serverFieldErrors(details: unknown): FieldErrors {
  const out: FieldErrors = {};
  if (details && typeof details === 'object') {
    for (const [key, message] of Object.entries(details as Record<string, unknown>)) {
      const name = Object.hasOwn(FROM_API, key) ? FROM_API[key] : undefined;
      if (name && typeof message === 'string' && message) out[name] = message;
    }
  }
  return out;
}

/** How long after a successful send the same visitor sees "you've just sent your details" instead of the button. */
export const RESEND_GUARD_MS = 30_000;
export const sentKey = (studioSlug: string, campaignSlug: string) => `sent_${studioSlug}_${campaignSlug}`;

/** Milliseconds left on the guard for a stored send time; 0 when it is old, missing or nonsense. */
export function guardLeft(stored: string | null, now: number): number {
  const at = Number(stored);
  if (!stored || !Number.isFinite(at) || at > now) return 0;
  return Math.max(0, RESEND_GUARD_MS - (now - at));
}
