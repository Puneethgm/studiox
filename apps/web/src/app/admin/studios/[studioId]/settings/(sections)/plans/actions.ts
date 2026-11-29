'use server';

// Server Actions for a business's plans: create, update (edit or on/off) and delete. They run on the server, forward the
// session cookie and the CSRF token, and never throw: a failure comes back as `{ ok: false, error, code?, details? }` for
// the caller to show inline. (`details` maps API field names such as `priceSgd` to a message.)

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';
import type { Plan } from '@/lib/types';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export interface PlanInput {
  planName: string;
  /** Minor units: 2900 is 29.00. (The field keeps its old "Sgd" name; the currency is the business's.) */
  priceSgd: number;
  billingCycle: string;
  billingInterval: string;
  billingIntervalCount: number;
  features: string[];
  isActive: boolean;
}

export type PlanResult =
  | { ok: true; plan?: Plan }
  | { ok: false; error: string; code?: string; details?: Record<string, string> };

async function send(method: 'POST' | 'PUT' | 'DELETE', studioId: string, planId: string | null, json?: unknown): Promise<PlanResult> {
  const ck = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join('; ');
  try {
    const res = await fetch(`${API_BASE}/api/v1/me/studios/${encodeURIComponent(studioId)}/plans${planId ? `/${encodeURIComponent(planId)}` : ''}`, {
      method,
      headers: { ...(json === undefined ? {} : { 'Content-Type': 'application/json' }), ...(ck ? { Cookie: ck } : {}), ...(await csrfHeader()) },
      body: json === undefined ? undefined : JSON.stringify(json),
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as { plan?: Plan; error?: string; code?: string; details?: Record<string, string> } | null;
    if (!res.ok) return { ok: false, error: body?.error ?? `HTTP ${res.status}`, code: body?.code, details: body?.details };
    revalidatePath(`/admin/studios/${studioId}/settings/plans`);
    return { ok: true, plan: body?.plan };
  } catch (e) {
    // A refusal that carries a status or field details is the API's own message; anything else is the network.
    const known = e instanceof Error && ('status' in e || 'details' in e);
    return { ok: false, error: known ? e.message : 'Couldn’t reach the server. Try again.', details: known ? (e as { details?: Record<string, string> }).details : undefined };
  }
}

export async function createPlan(studioId: string, input: PlanInput): Promise<PlanResult> {
  return send('POST', studioId, null, input);
}
export async function updatePlan(studioId: string, planId: string, patch: Partial<PlanInput>): Promise<PlanResult> {
  return send('PUT', studioId, planId, patch);
}
export async function deletePlan(studioId: string, planId: string): Promise<PlanResult> {
  return send('DELETE', studioId, planId);
}
