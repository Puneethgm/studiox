'use server';

// Server Actions for a business's offers: create, update (edit or on/off) and delete. They run on the server, forward the
// session cookie and the CSRF token, and never throw: a failure comes back as `{ ok: false, error, code?, details? }` for
// the caller to show inline. (`details` maps API field names such as `priceSgd` to a message.)

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export interface Offer {
  id: string;
  studioId: string;
  name: string;
  description: string;
  terms: string;
  /** Minor units: 2400 is 24.00. (The field keeps its old "Sgd" name.) */
  priceSgd: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OfferInput {
  name: string;
  description: string;
  terms: string;
  priceSgd: number;
  isActive: boolean;
}

export type OfferResult =
  | { ok: true; offer?: Offer }
  | { ok: false; error: string; code?: string; details?: Record<string, string> };

async function send(method: 'POST' | 'PUT' | 'DELETE', studioId: string, offerId: string | null, json?: unknown): Promise<OfferResult> {
  const ck = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join('; ');
  try {
    const res = await fetch(`${API_BASE}/api/v1/me/studios/${encodeURIComponent(studioId)}/offers${offerId ? `/${encodeURIComponent(offerId)}` : ''}`, {
      method,
      headers: { ...(json === undefined ? {} : { 'Content-Type': 'application/json' }), ...(ck ? { Cookie: ck } : {}), ...(await csrfHeader()) },
      body: json === undefined ? undefined : JSON.stringify(json),
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as { offer?: Offer; error?: string; code?: string; details?: Record<string, string> } | null;
    if (!res.ok) return { ok: false, error: body?.error ?? `HTTP ${res.status}`, code: body?.code, details: body?.details };
    revalidatePath(`/admin/studios/${studioId}/settings/offers`);
    return { ok: true, offer: body?.offer };
  } catch (e) {
    // A refusal that carries a status or field details is the API's own message; anything else is the network.
    const known = e instanceof Error && ('status' in e || 'details' in e);
    return { ok: false, error: known ? e.message : 'Couldn’t reach the server. Try again.', details: known ? (e as { details?: Record<string, string> }).details : undefined };
  }
}

export async function createOffer(studioId: string, input: OfferInput): Promise<OfferResult> {
  return send('POST', studioId, null, input);
}
/** Always the whole offer (as the API has always been called), including for the on/off switch. */
export async function updateOffer(studioId: string, offerId: string, input: OfferInput): Promise<OfferResult> {
  return send('PUT', studioId, offerId, input);
}
export async function deleteOffer(studioId: string, offerId: string): Promise<OfferResult> {
  return send('DELETE', studioId, offerId);
}
