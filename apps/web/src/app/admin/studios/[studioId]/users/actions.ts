'use server';

// Server Actions for the business Team page. Same three calls as before (their names and arguments are unchanged); inside, every call
// goes through `call()`, so a failed request (or one the API refuses) comes back as { ok: false, error } instead of throwing, and the
// page can always stop its spinner and say what happened. Demo mode answers from the same in-memory team the page reads
// (lib/mock/businessTeam.ts), here on the server, so a save and the next render agree.
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';
import type { StudioUser } from '@/lib/types';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export type Failure = { ok: false; error: string; details?: Record<string, string> };
export type CreateStudioUserResult = { ok: true; user: StudioUser } | Failure;
export type SetUserActiveResult = { ok: true; user: StudioUser } | Failure;
export type DeactivateStudioUserResult = { ok: true } | Failure;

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

/** The API's own words when it gave a clear refusal ("A business needs at least one active admin."); a server fault or a dropped connection gets `fallback`. */
function failure(r: Extract<Raw<unknown>, { ok: false }>, fallback: string): Failure {
  const clear = r.status !== undefined && r.status < 500 && !!r.error && !/^(HTTP|API) /.test(r.error);
  return { ok: false, error: clear ? r.error! : fallback, details: r.details };
}

const users = (studioId: string) => `/api/v1/studios/${studioId}/users`;

export async function createStudioUser(
  studioId: string,
  data: { username: string; firstName: string; lastName: string; email: string; roleId: string },
): Promise<CreateStudioUserResult> {
  const r = await call<StudioUser>('POST', users(studioId), data);
  if (!r.ok) return failure(r, 'Couldn’t add the teammate. Try again.');
  revalidatePath(`/admin/studios/${studioId}/users`);
  return { ok: true, user: r.data };
}

// Turns a teammate's sign-in on or off. Reversible: an inactive teammate just can't sign in until it's turned back on.
export async function setUserActive(studioId: string, userId: string, active: boolean): Promise<SetUserActiveResult> {
  const r = await call<StudioUser>('PATCH', `${users(studioId)}/${userId}/active`, { active });
  if (!r.ok) return failure(r, active ? 'Couldn’t turn sign-in on. Try again.' : 'Couldn’t turn sign-in off. Try again.');
  revalidatePath(`/admin/studios/${studioId}/users`);
  return { ok: true, user: r.data };
}

// "Remove from team": the permanent one (the API calls it deactivating, a soft delete). Their past activity stays.
export async function deactivateStudioUser(studioId: string, userId: string): Promise<DeactivateStudioUserResult> {
  const r = await call<unknown>('DELETE', `${users(studioId)}/${userId}`);
  if (!r.ok) return failure(r, 'Couldn’t remove the teammate. Try again.');
  revalidatePath(`/admin/studios/${studioId}/users`);
  return { ok: true };
}
