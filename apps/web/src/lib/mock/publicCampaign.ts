// Demo mode for the public campaign page (screen 44): the lead POST, which the browser sends with a plain fetch.
// (The page's two GETs are answered on the server by mockFetch.ts.) The public page imports this file, so it must
// stay free of fixtures.

export interface LeadReply { status: number; body: unknown }

/** An email containing "taken" -> 422 on the email; the phone 000000 -> 500; anything else is created. */
export function publicLeadReply(body: unknown): LeadReply {
  const lead = (body ?? {}) as { email?: string; phone?: string };
  if (/taken/i.test(lead.email ?? '')) {
    return { status: 422, body: { error: 'Check the highlighted fields.', details: { email: 'This email has already been used for this offer.' } } };
  }
  if ((lead.phone ?? '').replace(/\D/g, '') === '000000') return { status: 500, body: { error: 'internal error' } };
  return { status: 201, body: { ok: true } };
}

const LEADS = /^\/api\/v1\/public\/studios\/[^/]+\/campaigns\/[^/]+\/leads$/;

declare global {
  interface Window { __mockLeadInstalled?: boolean }
}

/** Answers the lead POST (with real status codes) in demo mode; every other request passes through. */
export function installPublicLeadMock(): void {
  if (typeof window === 'undefined' || process.env.NEXT_PUBLIC_MOCK_MODE !== '1' || window.__mockLeadInstalled) return;
  window.__mockLeadInstalled = true;
  const next = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
    if (init?.method !== 'POST' || !LEADS.test(url.pathname)) return next(input, init);
    await new Promise((r) => setTimeout(r, 600)); // long enough to see "Sending…"
    let sent: unknown;
    try { sent = JSON.parse(String(init.body)); } catch { sent = {}; }
    const reply = publicLeadReply(sent);
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
  };
}
