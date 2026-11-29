// Server-side call helper for this screen's Server Actions (not itself an action: a 'use server' file can only export actions).
// One place that builds the cookie + CSRF headers, reads the API's error body, and never throws: a network failure comes back
// as { ok: false, error } like any other, so the screen can always stop its spinner and say what happened.
import { cookies } from 'next/headers';
import { csrfHeader } from '@/lib/auth';
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';
import { friendlyError } from './logic';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export type Res<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * `body`: a JSON-able value, or a FormData (an upload). Demo mode answers from the same in-memory state the page reads
 * (lib/mock/businessKnowledge.ts), here on the server, so a save and the next render always agree.
 */
export async function kb<T = unknown>(method: string, path: string, body?: unknown): Promise<Res<T>> {
  try {
    if (isMockMode()) return { ok: true, data: (mockFetch(method, path) ?? {}) as T };

    const ck = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const form = typeof FormData !== 'undefined' && body instanceof FormData;
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(ck ? { Cookie: ck } : {}),
        ...(method !== 'GET' ? await csrfHeader() : {}),
        ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string; details?: Record<string, string> } | null;
      const detail = j?.details ? Object.values(j.details)[0] : undefined;
      return { ok: false, error: friendlyError(detail ?? j?.error ?? `HTTP ${res.status}`) };
    }
    if (res.status === 204) return { ok: true, data: undefined as T };
    const text = await res.text();
    return { ok: true, data: (text ? JSON.parse(text) : undefined) as T };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}
