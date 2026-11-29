// Pure rules of the Roles page, so they can be checked without a browser (data.check.ts): who holds a role, the counts, the access chips,
// the wording of the two confirms, and the role form's checks.
import type { PermissionSection } from '@/lib/permissionCatalog';
import { keyLabel } from '@/lib/permissionCatalog';
import type { StudioRole, StudioUser } from '@/lib/types';
import { callName } from '../users/data';

export const MAX_CHIPS = 4;
export type View = 'list' | 'compare';
export const parseView = (raw: string | null | undefined): View => (raw === 'compare' ? 'compare' : 'list');

// ───────── Counts ─────────

/** Role id → the names of the active teammates who hold it. Only teammates who can sign in count (an inactive one is already locked out). */
export function holdersByRole(users: Pick<StudioUser, 'roleId' | 'active' | 'firstName' | 'lastName' | 'username' | 'email'>[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const u of users) if (u.roleId && u.active) (out[u.roleId] ??= []).push(callName(u));
  return out;
}

/** What the summary line says: how many roles, and how many teammates hold one of them (the Teammates column added up). */
export function summarize(roles: Pick<StudioRole, 'id'>[], holders: Record<string, string[]>) {
  return { roles: roles.length, teammates: roles.reduce((n, r) => n + (holders[r.id]?.length ?? 0), 0) };
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// ───────── Access chips ─────────

export const labelOf = (sections: PermissionSection[], key: string) => sections.find((s) => s.key === key)?.label ?? keyLabel(key);

/** The list's sections plus any key the given roles hold that the list doesn't have, so saving never drops one silently. */
export function withKeys(sections: PermissionSection[], keys: string[]): PermissionSection[] {
  const have = new Set(sections.map((s) => s.key));
  return [...sections, ...[...new Set(keys)].filter((k) => !have.has(k)).map((key) => ({ key, label: keyLabel(key), description: '' }))];
}

/** A role's keys in the sidebar's order (a key the list doesn't know goes last), so every role reads the same way. */
export function orderedKeys(sections: PermissionSection[], keys: string[]): string[] {
  const rank = (k: string) => { const i = sections.findIndex((s) => s.key === k); return i < 0 ? sections.length : i; };
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/** Up to `max` labels to show as chips, and the labels left out (they become "+n", with the full list in a tooltip). */
export function chipsFor(sections: PermissionSection[], keys: string[], max = MAX_CHIPS): { shown: string[]; hidden: string[] } {
  const labels = orderedKeys(sections, keys).map((k) => labelOf(sections, k));
  return { shown: labels.slice(0, max), hidden: labels.slice(max) };
}

// ───────── The two confirms ─────────

/** The Turn off confirm's sentence. It says what happens, with the number of people it touches. */
export function turnOffMessage(t: number): string {
  if (t === 0) return 'No one has this role right now. Anyone given it later won’t be able to sign in until it’s turned on again.';
  return `${plural(t, 'teammate')} with this role won’t be able to sign in until it’s turned on again.`;
}

/** Up to three names, then "and n more": "Sam Patel, Isla Murphy, Leo and 2 more". */
export function nameList(names: string[], max = 3): string {
  if (names.length <= max) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join('');
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}

/** The Delete confirm's message. The API's answer for a role that is still in use isn't documented, so this warns rather than blocks. */
export function deleteMessage(t: number): string {
  return t === 0 ? 'This can’t be undone.' : `This can’t be undone. ${plural(t, 'teammate')} currently ${t === 1 ? 'has' : 'have'} this role and may lose access until they’re given another one.`;
}

// ───────── The role form ─────────

export interface RoleForm { name: string; description: string; permissionKeys: string[] }
export const EMPTY_ROLE: RoleForm = { name: '', description: '', permissionKeys: [] };
export const formOf = (r: StudioRole): RoleForm => ({ name: r.name, description: r.description ?? '', permissionKeys: [...r.permissionKeys] });

const sameKeys = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
export const isDirty = (initial: RoleForm, now: RoleForm) =>
  initial.name.trim() !== now.name.trim() || initial.description.trim() !== now.description.trim() || !sameKeys(initial.permissionKeys, now.permissionKeys);

export function validate(f: RoleForm): Partial<Record<'name', string>> {
  return f.name.trim() ? {} : { name: 'Enter a role name' };
}

export const toggleKey = (keys: string[], key: string) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);

/** The API's `details` ({ field: message }): `name` goes beside the field, the rest becomes one line under the form. */
export function splitDetails(details: Record<string, string> | undefined): { name?: string; general?: string } {
  const out: { name?: string; general?: string } = {};
  for (const [k, v] of Object.entries(details ?? {})) { if (k === 'name') out.name = v; else out.general ??= v; }
  return out;
}

export const SAVE_FAILED = 'Couldn’t save the role. Try again.';
