// Demo handlers for onboarding (screen 42). The page calls POST /api/v1/public/platform/provision with a plain fetch, outside the
// admin shell, and needs real 4xx answers, which the shared fetch patch (200 JSON only) can't give. Nothing is stored.
//
//   session_id "expired" -> 410, "used" -> 409 (the two link screens)
//   business name "Taken" -> 422 with details.studioName (the message under the field)
//   business name "Fail"  -> 500 with no body (the fallback line with "contact support")
//   anything else         -> 200 { ok: true }. The real success reply is unknown, so no email is made up here.
// No checkout-session lookup is mocked: no such endpoint is known (BACKEND-NEEDS.md).

export const PROVISION_PATH = '/api/v1/public/platform/provision';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function mockProvisionResponse(body: unknown): Response {
  const { sessionId, studioName } = (body ?? {}) as { sessionId?: string; studioName?: string };
  if (sessionId === 'expired') return json(410, { error: 'This checkout session has expired.' });
  if (sessionId === 'used') return json(409, { error: 'This checkout session has already been used.' });
  const name = String(studioName ?? '').trim().toLowerCase();
  if (name === 'taken') return json(422, { error: 'Check the highlighted fields.', details: { studioName: 'A business with this name already exists. Choose another name.' } });
  if (name === 'fail') return new Response('Internal Server Error', { status: 500 });
  return json(200, { ok: true });
}

/** Demo mode, browser only: answers the provision call and leaves every other request alone. No-op outside demo mode. */
export function installProvisionMock(): void {
  const w = typeof window === 'undefined' ? undefined : (window as Window & { __provisionMockInstalled?: boolean });
  if (!w || process.env.NEXT_PUBLIC_MOCK_MODE !== '1' || w.__provisionMockInstalled) return;
  w.__provisionMockInstalled = true;
  const next = w.fetch.bind(w);
  w.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (new URL(raw, w.location.origin).pathname !== PROVISION_PATH) return next(input, init);
    let body: unknown;
    try { body = JSON.parse(String(init?.body)); } catch { /* not JSON */ }
    return mockProvisionResponse(body);
  };
}
