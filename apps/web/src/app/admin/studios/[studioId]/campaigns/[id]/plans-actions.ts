'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export type CampaignSaveResult =
  | { ok: true }
  | { ok: false; error: string; code?: string; details?: Record<string, string> };

/** Which campaign, and the slugs its public page has now (that page is revalidated too). */
export interface CampaignRef { studioId: string; campaignId: string; studioSlug: string; campaignSlug: string }

interface Patch { active?: boolean; fitnessPlans?: string[]; name?: string; slug?: string; description?: string }

// Not exported, so the browser can't call it. Every failure comes back as a result: the caller shows it.
async function patchCampaign(at: CampaignRef, patch: Patch): Promise<CampaignSaveResult> {
  const path = `/api/v1/studios/${encodeURIComponent(at.studioId)}/campaigns/${encodeURIComponent(at.campaignId)}`;
  type ErrBody = { error?: string; code?: string; details?: Record<string, string> };
  try {
    const cookieHeader = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...(cookieHeader ? { Cookie: cookieHeader } : {}), ...(await csrfHeader()) },
      body: JSON.stringify(patch),
      cache: 'no-store',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as ErrBody | null;
      return { ok: false, error: body?.error ?? `HTTP ${res.status}`, code: body?.code, details: body?.details };
    }
  } catch (e) {
    const err = e as Error & ErrBody;
    return { ok: false, error: err.message || 'Request failed', code: err.code, details: err.details };
  }

  revalidatePath(`/admin/studios/${at.studioId}`);
  revalidatePath(`/admin/studios/${at.studioId}/campaigns`);
  revalidatePath(`/admin/studios/${at.studioId}/campaigns/${at.campaignId}`);
  revalidatePath(`/l/${at.studioSlug}/${at.campaignSlug}`);
  if (patch.slug) revalidatePath(`/l/${at.studioSlug}/${patch.slug}`);

  return { ok: true };
}

export async function updateCampaignFitnessPlans({ fitnessPlans, ...at }: CampaignRef & { fitnessPlans: string[] }): Promise<CampaignSaveResult> {
  return patchCampaign(at, { fitnessPlans });
}

export async function setCampaignLive(at: CampaignRef, active: boolean): Promise<CampaignSaveResult> {
  return patchCampaign(at, { active: !!active });
}

/**
 * "Edit details": only the fields that changed. The real Go handler (apps/api/internal/leads/http.go patchCampaign)
 * only reads `fitnessPlans` and `active` from the PATCH body today — name/slug/description are silently ignored, not
 * rejected — so this is only reachable from EditDetailsSheet while PATCH_EDITS_DETAILS stays false in [id]/page.tsx.
 * Flip that switch once the API actually applies these fields (see web-developer-handoff/BACKEND-NEEDS.md, 2.3).
 */
export async function updateCampaignDetails(at: CampaignRef, { name, slug, description }: Pick<Patch, 'name' | 'slug' | 'description'>): Promise<CampaignSaveResult> {
  return patchCampaign(at, { name, slug, description });
}
