// The signed-in person: said one way everywhere (the sidebar's profile row, the account menu and the collapsed avatar),
// their password, and how many devices they are signed in on. Self-check: account.check.ts.

import { api } from './api';
import type { Me, Role } from './types';

export const ROLE_LABELS: Record<Role, string> = { super_admin: 'Super admin', studio_admin: 'Business admin', studio_staff: 'Business staff' };

export interface AccountIdentity {
  name: string;
  /** The first letter of `name`, so the avatar and the name never disagree. */
  initial: string;
  email: string;
  roleLabel: string;
  /** Business users only. A super admin has none, even inside a business. */
  businessName?: string;
}

export function getAccountIdentity(me: Pick<Me, 'email' | 'username' | 'role' | 'studio'>): AccountIdentity {
  const email = me.email ?? '';
  const name = me.username?.trim() || email.split('@')[0] || email;
  return {
    name,
    initial: (Array.from(name)[0] ?? '?').toUpperCase(),
    email,
    roleLabel: ROLE_LABELS[me.role] ?? me.role,
    businessName: me.role === 'super_admin' ? undefined : me.studio?.name?.trim() || undefined,
  };
}

// ───────── Password ─────────

export interface PasswordValues { currentPassword: string; newPassword: string; confirmPassword: string }

/** The one call that changes the signed-in person's own password. */
export const changePassword = (values: PasswordValues) => api('/api/v1/auth/password', { method: 'POST', json: values });

/** What is wrong with what was typed, by field. Nothing = ready to send. */
export function passwordProblems(v: PasswordValues): Partial<PasswordValues> {
  const found: Partial<PasswordValues> = {};
  if (v.newPassword.length < 8) found.newPassword = 'Use at least 8 characters.';
  else if (v.newPassword === v.currentPassword) found.newPassword = 'Choose a password you haven’t used here';
  if (v.confirmPassword !== v.newPassword) found.confirmPassword = 'Passwords don’t match';
  return found;
}

/** Where a refused change is reported: under a field, or in the box above the button. */
export function passwordFailure(err: unknown): { fields: Partial<PasswordValues>; form: string } {
  // fetch() itself failing (offline, DNS, the server unreachable) is a TypeError; an answer from the API is not.
  if (err instanceof TypeError) return { fields: {}, form: 'Couldn’t connect. Check your connection and try again.' };
  const { code = '', details = {} } = (err ?? {}) as { code?: string; details?: Record<string, string> };
  if (details.currentPassword || /current_password|wrong_password|invalid_credentials/.test(code)) {
    return { fields: { currentPassword: 'That isn’t your current password' }, form: '' };
  }
  const fields: Partial<PasswordValues> = {};
  if (details.newPassword) fields.newPassword = details.newPassword;
  if (details.confirmPassword) fields.confirmPassword = details.confirmPassword;
  return Object.keys(fields).length ? { fields, form: '' } : { fields, form: 'Something went wrong. Try again.' };
}

// ───────── Devices ─────────

/** As often as the Active sessions page re-reads its list. */
export const SESSION_COUNT_MS = 60_000;
let counted: { who: string; at: number; count: number } | null = null;
export function forgetSessionCount() { counted = null; }

/** How many devices this person is signed in on (the length of the sessions list), or null if it can't be read. */
export async function sessionCount(who: string, now: () => number = Date.now): Promise<number | null> {
  if (counted && counted.who === who && now() - counted.at < SESSION_COUNT_MS) return counted.count;
  try {
    const list = await api<unknown>('/api/v1/auth/sessions', { cache: 'no-store' });
    if (!Array.isArray(list)) return null;
    counted = { who, at: now(), count: list.length };
    return list.length;
  } catch {
    return null;
  }
}
