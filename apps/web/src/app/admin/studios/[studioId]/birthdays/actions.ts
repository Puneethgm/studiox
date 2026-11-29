'use server';

// Server Actions for the birthday queue. They forward the auth cookie and the CSRF token, never throw (a Server Action's caller
// wants a value to show on the row, and a network failure must not leave a row stuck busy), and re-read the page after a write.
// Demo mode answers from lib/mock/businessBirthdays.ts on the server, where the queue is also read (serverFetch), so a refresh
// shows what was saved.

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { csrfHeader, serverFetch } from '@/lib/auth';
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';
import { MOCK_ME_COOKIE, mockMeFrom } from '@/lib/mock/mockMe';
import type { Campaign } from '@/lib/types';
import type { BirthdayApproval } from './logic';

const NETWORK_ERROR = 'Could not reach the server. Check your connection and try again.';
const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export type UpdateBirthdayApprovalResult =
  | { ok: true; approval: BirthdayApproval | null }
  | { ok: false; error: string; code?: string };

/**
 * Edit, approve or reject one message: `PATCH …/birthday-approvals/{id}` with any of `messageBody`, `imageUrl`, `status`. The API
 * answers with the updated approval. `quiet` skips the page re-read, for "Approve all" (the caller re-reads once at the end).
 */
export async function updateBirthdayApproval(
  studioId: string,
  approvalId: string,
  data: { messageBody?: string; imageUrl?: string; status?: 'approved' | 'rejected' },
  quiet = false,
): Promise<UpdateBirthdayApprovalResult> {
  const path = `/api/v1/studios/${studioId}/birthday-approvals/${approvalId}`;
  try {
    let status = 200;
    let body: (Partial<BirthdayApproval> & { error?: string; code?: string }) | null;
    if (isMockMode()) {
      try { body = mockFetch('PATCH', path) as typeof body; }
      catch (e) { const err = e as Error & { status?: number; code?: string }; status = err.status ?? 500; body = { error: err.message, code: err.code }; }
    } else {
      const store = await cookies();
      const cookie = store.getAll().map((c) => `${c.name}=${c.value}`).join('; ');
      const res = await fetch(`${API_BASE}${path}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...(await csrfHeader()) },
        body: JSON.stringify(data),
        cache: 'no-store',
      });
      status = res.status;
      body = (await res.json().catch(() => null)) as typeof body;
    }
    if (status >= 400) return { ok: false, error: body?.error ?? `HTTP ${status}`, code: body?.code };
    if (!quiet) revalidatePath(`/admin/studios/${studioId}/birthdays`);
    return { ok: true, approval: body?.id ? (body as BirthdayApproval) : null };
  } catch {
    return { ok: false, error: NETWORK_ERROR };
  }
}

export type ImportCampaignsResult =
  | { ok: true; campaigns: Campaign[]; forbidden: boolean }
  | { ok: false; error: string };

/**
 * The campaigns the Import dialog offers, read only when it opens. A 403 (staff without the Campaigns permission) is not "no
 * campaigns": it comes back as `forbidden`, and the dialog says so and imports without a campaign.
 */
export async function loadImportCampaigns(studioId: string): Promise<ImportCampaignsResult> {
  if (isMockMode()) {
    // Demo: like the API, refuse staff whose role has no Campaigns permission (?mock_role=studio_staff&mock_perms=leads).
    const me = mockMeFrom((await cookies()).get(MOCK_ME_COOKIE)?.value);
    if (me.role === 'studio_staff' && me.permissions && !me.permissions.includes('campaigns')) return { ok: true, campaigns: [], forbidden: true };
  }
  try {
    const r = await serverFetch<{ campaigns?: Campaign[] }>(`/api/v1/studios/${studioId}/campaigns`);
    return { ok: true, campaigns: r.campaigns ?? [], forbidden: false };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof Error && /\b403\b/.test(e.message)) return { ok: true, campaigns: [], forbidden: true };
    return { ok: false, error: 'Couldn’t load your campaigns.' };
  }
}
