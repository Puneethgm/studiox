// Pure rules of the Team page, so they can be checked without a browser (data.check.ts): the one state behind the Status pill, the
// filter and the sign-in menu item; who is allowed to do what to whom; search, filter and paging; and the Add teammate form's checks.
import type { StudioUser } from '@/lib/types';

export const PAGE_SIZE = 25;

/** What a teammate is, in one word. The Status pill, the Status filter and "Turn off / Turn on sign-in" all read this, so they agree. */
export type UserState = 'active' | 'inactive' | 'waiting';
export type StatusFilter = 'all' | UserState;

export const STATUS_LABEL: Record<UserState, string> = { active: 'Active', inactive: 'Inactive', waiting: 'Waiting to set password' };
export const STATUS_OPTIONS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All statuses' },
  { key: 'active', label: STATUS_LABEL.active },
  { key: 'inactive', label: STATUS_LABEL.inactive },
  { key: 'waiting', label: STATUS_LABEL.waiting },
];

/** Signed-in access off wins; otherwise a teammate who hasn't chosen their own password yet is "waiting". */
export const stateOf = (u: Pick<StudioUser, 'active' | 'mustResetPassword'>): UserState => (!u.active ? 'inactive' : u.mustResetPassword ? 'waiting' : 'active');

// ───────── Names ─────────

/** "First Last", or '' when the teammate has neither. */
export const fullName = (u: Pick<StudioUser, 'firstName' | 'lastName'>) => `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim();
/** The Teammate column's name: "—" when there is none. */
export const displayName = (u: Pick<StudioUser, 'firstName' | 'lastName'>) => fullName(u) || '—';
/** How a message names them ("Sign-in turned off for …"): the name, else @username, else the email. */
export const callName = (u: Pick<StudioUser, 'firstName' | 'lastName' | 'username' | 'email'>) => fullName(u) || (u.username ? `@${u.username}` : u.email);

// ───────── Counts and filters ─────────

export function summarize(users: StudioUser[]) {
  return { total: users.length, active: users.filter((u) => stateOf(u) === 'active').length };
}
export const countLabel = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'teammate' : 'teammates'}`;

export interface Filters { status: StatusFilter; q: string; }

export function parseFilters(get: (key: string) => string | null | undefined): Filters {
  const status = get('status');
  return { status: status === 'active' || status === 'inactive' || status === 'waiting' ? status : 'all', q: (get('q') ?? '').trim() };
}
/** ?page= as a whole number from 1; anything else is page 1. */
export function parsePage(raw: string | null | undefined): number {
  return /^\d+$/.test(raw ?? '') && Number(raw) >= 1 ? Number(raw) : 1;
}

/** Search by name, email or username ("@leo" works); every word must match somewhere. */
export function matches(u: StudioUser, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).map((w) => w.replace(/^@/, '')).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [fullName(u), u.email, u.username ?? ''].join('\n').toLowerCase();
  return words.every((w) => hay.includes(w));
}
export function applyFilters(users: StudioUser[], f: Filters): StudioUser[] {
  return users.filter((u) => (f.status === 'all' || stateOf(u) === f.status) && matches(u, f.q));
}

export const lastPage = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));
export const pageOf = <T,>(rows: T[], page: number): T[] => rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

// ───────── Who can do what ─────────

export const SELF_REASON = 'You can’t do this to your own account';
export const LAST_ADMIN_REASON = 'A business needs at least one active admin';

/** Business admins can't be removed, and neither can a platform admin the API might list. Everyone else can. */
export const canRemove = (u: Pick<StudioUser, 'role'>) => u.role !== 'studio_admin' && u.role !== 'super_admin';
/** A platform admin's sign-in isn't managed from a business's Team page. */
export const canToggleSignIn = (u: Pick<StudioUser, 'role'>) => u.role !== 'super_admin';

/** Business admins who can sign in right now. */
export const activeAdmins = (users: StudioUser[]) => users.filter((u) => u.role === 'studio_admin' && u.active).length;

/** Why "Turn off sign-in" can't be used on this row, or null. Yourself first, then the last active business admin. */
export function turnOffBlock(u: StudioUser, users: StudioUser[], meId: string | null): string | null {
  if (meId && u.id === meId) return SELF_REASON;
  if (u.role === 'studio_admin' && u.active && activeAdmins(users) <= 1) return LAST_ADMIN_REASON;
  return null;
}
/** Why "Remove from team" can't be used on this row, or null (only ever yourself: the row shows it disabled). */
export const removeBlock = (u: StudioUser, meId: string | null): string | null => (meId && u.id === meId ? SELF_REASON : null);

// ───────── Add teammate form ─────────

export interface TeammateForm { firstName: string; lastName: string; username: string; email: string; roleId: string; }
export const EMPTY_FORM: TeammateForm = { firstName: '', lastName: '', username: '', email: '', roleId: '' };
export const isDirty = (f: TeammateForm) => Object.values(f).some((v) => v.trim() !== '');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Field → message, sentence case. Empty object = ready to send. */
export function validate(f: TeammateForm): Partial<Record<keyof TeammateForm, string>> {
  const e: Partial<Record<keyof TeammateForm, string>> = {};
  if (!f.firstName.trim()) e.firstName = 'Enter a first name';
  if (!f.lastName.trim()) e.lastName = 'Enter a last name';
  if (!f.username.trim()) e.username = 'Choose a username';
  if (!EMAIL.test(f.email.trim())) e.email = 'Enter a valid email';
  if (!f.roleId) e.roleId = 'Choose a role';
  return e;
}

const FIELDS: (keyof TeammateForm)[] = ['firstName', 'lastName', 'username', 'email', 'roleId'];
/** The API's `details` ({ field: message }): the ones for a form field go beside it, the rest become one line under the form. */
export function splitDetails(details: Record<string, string> | undefined): { fields: Partial<Record<keyof TeammateForm, string>>; general?: string } {
  const fields: Partial<Record<keyof TeammateForm, string>> = {};
  let general: string | undefined;
  for (const [k, v] of Object.entries(details ?? {})) {
    if ((FIELDS as string[]).includes(k)) fields[k as keyof TeammateForm] = v;
    else general ??= v;
  }
  return { fields, general };
}

export const ADD_FAILED = 'Couldn’t add the teammate. Try again.';
