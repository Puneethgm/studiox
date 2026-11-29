'use server';

// Server Actions for the business Roles page. Same four calls as before (their names and arguments are unchanged); inside, every call
// goes through `call()`, so a failed request (or one the API refuses) comes back as { ok: false, error } instead of throwing, and the
// page can always stop its spinner and say what happened. Each write revalidates the pages that show roles: the roles list, and the
// team list (it shows each teammate's role name). Demo mode answers from the same in-memory roles the page reads
// (lib/mock/businessRoles.ts), here on the server, so a save and the next render agree.
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';
import type { StudioRole } from '@/lib/types';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export type Failure = { ok: false; error: string; details?: Record<string, string> };
export type RoleResult = { ok: true; role: StudioRole } | Failure;
export type DeleteRoleResult = { ok: true } | Failure;

type Raw<T> = { ok: true; data: T } | { ok: false; status?: number; error?: string; details?: Record<string, string> };

async function call<T>(method: string, path: string, body?: unknown): Promise<Raw<T>> {
  try {
    if (isMockMode()) return { ok: true, data: (mockFetch(method, path) ?? {}) as T };
    const ck = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: { ...(ck ? { Cookie: ck } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(await csrfHeader()) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string; details?: Record<string, string> } | null;
      return { ok: false, status: res.status, error: j?.error, details: j?.details };
    }
    const text = await res.text();
    return { ok: true, data: (text ? JSON.parse(text) : undefined) as T };
  } catch (e) {
    // The demo's refusals carry a status and details; a network failure has neither.
    const x = e as { status?: number; details?: Record<string, string> };
    return { ok: false, status: x.status, error: e instanceof Error ? e.message : undefined, details: x.details };
  }
}

/** The API's own words when it gave a clear refusal; a server fault or a dropped connection gets `fallback`. */
function failure(r: Extract<Raw<unknown>, { ok: false }>, fallback: string): Failure {
  const clear = r.status !== undefined && r.status < 500 && !!r.error && !/^(HTTP|API) /.test(r.error);
  return { ok: false, error: clear ? r.error! : fallback, details: r.details };
}

const roles = (studioId: string) => `/api/v1/studios/${studioId}/roles`;
const refresh = (studioId: string) => {
  revalidatePath(`/admin/studios/${studioId}/roles`);
  revalidatePath(`/admin/studios/${studioId}/users`);
};

type RoleData = { name: string; description: string; permissionKeys: string[] };

export async function createRole(studioId: string, data: RoleData): Promise<RoleResult> {
  const r = await call<StudioRole>('POST', roles(studioId), data);
  if (!r.ok) return failure(r, 'Couldn’t save the role. Try again.');
  refresh(studioId);
  return { ok: true, role: r.data };
}

export async function updateRole(studioId: string, roleId: string, data: RoleData): Promise<RoleResult> {
  const r = await call<StudioRole>('PATCH', `${roles(studioId)}/${roleId}`, data);
  if (!r.ok) return failure(r, 'Couldn’t save the role. Try again.');
  refresh(studioId);
  return { ok: true, role: r.data };
}

// Reversible: a role that is off blocks sign-in for every teammate who holds it, until it is turned on again. Nothing is deleted.
export async function setRoleActive(studioId: string, roleId: string, active: boolean): Promise<RoleResult> {
  const r = await call<StudioRole>('PATCH', `${roles(studioId)}/${roleId}/active`, { active });
  if (!r.ok) return failure(r, active ? 'Couldn’t turn the role on. Try again.' : 'Couldn’t turn the role off. Try again.');
  refresh(studioId);
  return { ok: true, role: r.data };
}

// The permanent one. Teammates who held the role: what the API does with them isn't documented (spec 33), so the page warns first.
export async function deleteRole(studioId: string, roleId: string): Promise<DeleteRoleResult> {
  const r = await call<unknown>('DELETE', `${roles(studioId)}/${roleId}`);
  if (!r.ok) return failure(r, 'Couldn’t delete the role. Try again.');
  refresh(studioId);
  return { ok: true };
}
