'use server';

// Server actions behind the "Glofox login" card. They forward the session
// cookie + CSRF token to the API and return a plain result (never throw), so
// the card can show an inline message — including the API's `code`, which is
// how it knows a fresh authenticator code ("step_up_required") is needed.
// The Glofox password only ever travels browser → this server → API over TLS;
// it is never logged or returned.

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export interface GlofoxStatus {
  connected: boolean;
  mode?: 'session' | 'api_key' | '';
  state?: 'active' | 'needs_code' | '';
  businessName?: string;
  loginEmail?: string;
  tokenExpiresAt?: string;
  lastRefreshedAt?: string;
  lastError?: string;
}

export type GlofoxResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

async function call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<GlofoxResult<T>> {
  try {
    const store = await cookies();
    const cookieHeader = store.getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        ...(method === 'GET' ? {} : await csrfHeader()),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      return { ok: false, error: (json.error as string) || `Couldn’t complete that (HTTP ${res.status}).`, code: json.code as string | undefined };
    }
    return { ok: true, ...(json as T) };
  } catch {
    return { ok: false, error: 'Couldn’t reach the server. Check your connection and try again.' };
  }
}

const base = (studioId: string) => `/api/v1/studios/${studioId}/integrations/glofox`;

/** Step 1: checks the business + login and makes Glofox email a code. Blank fields reuse the saved login. */
export async function startGlofoxLogin(studioId: string, v: { businessName: string; email: string; password: string }) {
  return call<{ codeSent?: boolean; connected?: boolean }>('POST', `${base(studioId)}/login/start`, v);
}

/** Step 2: completes the login with the emailed code and saves the connection. */
export async function verifyGlofoxLogin(studioId: string, v: { businessName: string; email: string; password: string; code: string }) {
  const res = await call<{ connected?: boolean }>('POST', `${base(studioId)}/login/verify`, v);
  if (res.ok) revalidatePath(`/admin/studios/${studioId}/settings/integrations`);
  return res;
}

export async function disconnectGlofox(studioId: string) {
  const res = await call<object>('DELETE', base(studioId));
  if (res.ok) revalidatePath(`/admin/studios/${studioId}/settings/integrations`);
  return res;
}

/** Fresh authenticator code, which the API requires (10 min) before it accepts integration secrets. */
export async function glofoxStepUp(code: string) {
  return call<object>('POST', '/api/v1/auth/2fa/stepup', { code });
}

/** What the last Glofox members/leads import did (counts only). */
export interface GlofoxSyncState {
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastStatus: '' | 'ok' | 'partial' | 'error';
  lastError?: string;
  membersSeen: number; leadsSeen: number;
  created: number; updated: number; unchanged: number;
  skippedNoContact: number; skippedAmbiguous: number; failed: number;
  running: boolean;
}

export async function getGlofoxSync(studioId: string) {
  return call<GlofoxSyncState>('GET', `${base(studioId)}/sync`);
}

/** Starts an import in the background; poll getGlofoxSync for progress. */
export async function startGlofoxSync(studioId: string) {
  return call<{ started?: boolean }>('POST', `${base(studioId)}/sync`, {});
}

/** One existing lead shown next to a skipped Glofox person. */
export interface ReviewLead {
  id: string; name: string; email: string; phone: string; status: string; source: string;
  dated: string; contactAttempts: number; conversations: number; canHide: boolean;
}
/** A Glofox person the import skipped because they matched more than one lead, with a proposal. */
export interface ReviewCase {
  glofoxId: string; name: string; email: string; phone: string; glofoxStatus: string; joined?: string; collidedOn: string;
  kind: 'LINK' | 'LINK_DUPLICATES' | 'LINK_SIMILAR' | 'LINK_SIMILAR_DUPLICATES' | 'DECIDE'; why: string;
  suggestedLeadId?: string; candidates: ReviewLead[];
}

export async function getGlofoxReview(studioId: string) {
  return call<{ cases: ReviewCase[] }>('GET', `${base(studioId)}/review`);
}
export async function linkGlofoxReview(studioId: string, v: { glofoxId: string; leadId: string; hideLeadIds: string[] }) {
  return call<{ linked: number; hidden: number }>('POST', `${base(studioId)}/review/link`, v);
}
export async function createGlofoxReview(studioId: string, glofoxId: string) {
  return call<{ created: boolean }>('POST', `${base(studioId)}/review/create`, { glofoxId });
}
export async function ignoreGlofoxReview(studioId: string, glofoxId: string) {
  return call<{ ignored: boolean }>('POST', `${base(studioId)}/review/ignore`, { glofoxId });
}
export async function approveSuggestedGlofox(studioId: string) {
  return call<{ linked: number; hidden: number; errors?: string[] }>('POST', `${base(studioId)}/review/approve-suggested`, {});
}

/** A duplicate the Glofox review hid. */
export interface HiddenLead {
  id: string; name: string; email: string; phone: string; status: string; source: string; dated: string; hiddenAt: string;
}
export async function getHiddenLeads(studioId: string) {
  return call<{ leads: HiddenLead[] }>('GET', `${base(studioId)}/hidden`);
}
export async function restoreHiddenLead(studioId: string, leadId: string) {
  return call<{ restored: boolean }>('POST', `${base(studioId)}/hidden/restore`, { leadId });
}
