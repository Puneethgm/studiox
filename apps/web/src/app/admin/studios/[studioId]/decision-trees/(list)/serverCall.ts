// Server-side call helper for this screen's Server Actions (not itself an action: a 'use server' file can only export actions).
// One place that builds the cookie + CSRF headers and reads the API's error body, and never throws: a failure comes back as
// { ok: false, error } where `error` is the API's own message, or '' when there is none (the caller then words it itself).
// Demo mode answers from the same in-memory state the pages read (lib/mock/businessDecisionTrees.ts), here on the server.
import { cookies } from 'next/headers';
import { csrfHeader } from '@/lib/auth';
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export type Res<T> = { ok: true; data: T } | { ok: false; error: string };

export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<Res<T>> {
  if (isMockMode()) {
    // apps/web's mockFetch (2-arg) doesn't take a body yet — demo mode only, no production effect.
    void body;
    try { return { ok: true, data: (mockFetch(method, path) ?? {}) as T }; }
    catch (e) { return { ok: false, error: e instanceof Error ? e.message : '' }; }
  }
  try {
    const ck = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(ck ? { Cookie: ck } : {}),
        ...(method !== 'GET' ? await csrfHeader() : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string; details?: Record<string, string> } | null;
      return { ok: false, error: (j?.details ? Object.values(j.details)[0] : undefined) ?? j?.error ?? '' };
    }
    if (res.status === 204) return { ok: true, data: undefined as T };
    const text = await res.text();
    return { ok: true, data: (text ? JSON.parse(text) : undefined) as T };
  } catch {
    return { ok: false, error: '' };
  }
}
