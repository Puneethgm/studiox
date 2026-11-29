// One call to the leads / messaging API from a Server Action (not itself an action: nothing here is callable from the browser).
// The auth cookie and CSRF token like every Server Action, JSON or a multipart form, and the API's `{ error, details }` as a plain
// result (an action's caller wants a value to show inline, not an exception). Demo mode answers from lib/mock instead.
import { cookies } from 'next/headers';
import { csrfHeader } from '@/lib/auth';
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the reply differs per endpoint; each caller reads its own fields
export type Reply = { ok: true; data: any } | { ok: false; error: string; details?: Record<string, string> };

export async function apiSend(method: string, path: string, body?: unknown): Promise<Reply> {
  try {
    if (isMockMode()) {
      try { return { ok: true, data: mockFetch(method, path) ?? {} }; }
      catch (e) { const err = e as Error & { details?: Record<string, string> }; return { ok: false, error: err.message, details: err.details }; }
    }
    const store = await cookies();
    const cookie = store.getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const form = body instanceof FormData;
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body === undefined || form ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(await csrfHeader()),
      },
      body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}`, details: data.details };
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: (err as Error).message || 'An unknown error occurred.' };
  }
}
