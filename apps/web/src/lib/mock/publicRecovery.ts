// Demo handlers for the public password and recovery pages (screens 39, 40, 41). Return undefined = not handled (the fixtures in mockFetch.ts answer).
// These pages sit outside the admin shell and have no session; nothing here is stored, every answer depends only on the request.
//
//   POST /api/v1/auth/forgot-password  any email -> { ok: true }.   Demo: an address containing "unknown" is a 404 (the page must still show
//                                      the neutral "sent" state), one containing "fail" is a 500 (the error line).
//   POST /api/v1/auth/reset-password   token "expired" -> 400 (the "Link expired" state); password "password123" -> 422 with `details`
//                                      (the message under its field); anything else -> { ok: true }.
//   POST /api/v1/recover               plain fetch + a binary answer, so it is served by installRecoverMock() below, not by mockFetch.
//                                      token "expired" -> 410 { error }; an email containing "wrong" -> 403 { error }; else a small ZIP.
// The API has no "validate this token" endpoint and no "describe this recovery token" endpoint that we know of, so none is mocked.

const refuse = (status: number, message: string, details?: Record<string, string>) => Object.assign(new Error(message), { status, details });

export function mockPublicRecovery(method: string, path: string, _q: URLSearchParams, body: unknown): unknown {
  if (method.toUpperCase() !== 'POST') return undefined;
  const b = (body ?? {}) as Record<string, unknown>;

  if (path === '/api/v1/auth/forgot-password') {
    const email = String(b.email ?? '').trim();
    if (/fail/i.test(email)) throw refuse(500, 'We couldn’t send the email.');
    if (/unknown/i.test(email)) throw refuse(404, 'No account found with that email.');
    return { ok: true };
  }

  if (path === '/api/v1/auth/reset-password') {
    if (b.token === 'expired') throw refuse(400, 'This reset link is invalid or has expired.');
    if (b.newPassword === 'password123') throw refuse(422, 'Check the highlighted fields.', { newPassword: 'This password is too common. Choose a different one.' });
    return { ok: true };
  }

  return undefined;
}

export const RECOVER_PATH = '/api/v1/recover';

// A real ZIP (one stored file, README.txt), so the downloaded file opens.
const DEMO_ZIP = 'UEsDBBQAAAAAAAAAeV3KpVpJPwAAAD8AAAAKAAAAUkVBRE1FLnR4dERlbW8gYXJjaGl2ZS4gSW4gcHJvZHVjdGlvbiB0aGlzIFpJUCBob2xkcyB5b3VyIGJ1c2luZXNzIGRhdGEuClBLAQIUAxQAAAAAAAAAeV3KpVpJPwAAAD8AAAAKAAAAAAAAAAAAAACAAQAAAABSRUFETUUudHh0UEsFBgAAAAABAAEAOAAAAGcAAAAAAA==';

const json = (status: number, error: string) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json' } });

/** What the real endpoint answers: a ZIP on success, `{ error }` with a 4xx otherwise. */
export function mockRecoverResponse(body: unknown): Response {
  const { token, email } = (body ?? {}) as { token?: string; email?: string };
  if (token === 'expired') return json(410, 'This recovery link has expired.');
  if (/wrong/i.test(String(email ?? ''))) return json(403, 'That email doesn’t match this account.');
  const bytes = Uint8Array.from(atob(DEMO_ZIP), (c) => c.charCodeAt(0));
  return new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="account-archive.zip"' } });
}

/**
 * Demo mode, browser only: the shared fetch patch (installMockFetch.ts) answers every /api call with 200 JSON, which can't carry a
 * 4xx or a file. This wraps it for the recover endpoint alone, so /recover keeps its plain `fetch` call. No-op outside demo mode.
 */
export function installRecoverMock(): void {
  const w = typeof window === 'undefined' ? undefined : (window as Window & { __recoverMockInstalled?: boolean });
  if (!w || process.env.NEXT_PUBLIC_MOCK_MODE !== '1' || w.__recoverMockInstalled) return;
  w.__recoverMockInstalled = true;
  const next = w.fetch.bind(w);
  w.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (new URL(raw, w.location.origin).pathname !== RECOVER_PATH) return next(input, init);
    let body: unknown;
    try { body = JSON.parse(String(init?.body)); } catch { /* not JSON */ }
    return mockRecoverResponse(body);
  };
}
