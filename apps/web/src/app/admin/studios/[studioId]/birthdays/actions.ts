'use server';

// Server Actions for the lead-birthday approval queue. Mirrors
// leads/[id]/actions.ts: forwards the auth cookie, never throws, revalidates
// this page after a mutation.

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export type BirthdayApprovalStatus = 'pending' | 'approved' | 'rejected' | 'sent' | 'expired';

export interface BirthdayApproval {
  id: string;
  studioId: string;
  leadId: string;
  leadName?: string;
  leadPhone?: string;
  scheduledDate: string;
  messageBody: string;
  imageUrl?: string;
  status: BirthdayApprovalStatus;
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
}

export type BirthdayApprovalsResult =
  | { ok: true; approvals: BirthdayApproval[] }
  | { ok: false; error: string };

async function cookieHeaderValue(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

export async function getBirthdayApprovals(
  studioId: string,
  status?: BirthdayApprovalStatus,
): Promise<BirthdayApprovalsResult> {
  const ck = await cookieHeaderValue();
  const qs = status ? `?status=${status}` : '';
  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/birthday-approvals${qs}`, {
      method: 'GET',
      headers: { ...(ck ? { Cookie: ck } : {}) },
      cache: 'no-store',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, error: body?.error ?? `HTTP ${res.status}` };
    }
    const approvals = (await res.json()) as BirthdayApproval[];
    return { ok: true, approvals };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export interface LeadBirthday {
  leadId: string;
  name: string;
  phone?: string;
  month: number; // 1-12
  day: number; // 1-31
  status: string;
}

export type LeadBirthdaysCalendarResult =
  | { ok: true; birthdays: LeadBirthday[] }
  | { ok: false; error: string };

export async function getLeadBirthdaysCalendar(studioId: string): Promise<LeadBirthdaysCalendarResult> {
  const ck = await cookieHeaderValue();
  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/leads/birthdays-calendar`, {
      method: 'GET',
      headers: { ...(ck ? { Cookie: ck } : {}) },
      cache: 'no-store',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, error: body?.error ?? `HTTP ${res.status}` };
    }
    const birthdays = (await res.json()) as LeadBirthday[];
    return { ok: true, birthdays };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export type UpdateBirthdayApprovalResult =
  | { ok: true; approval: BirthdayApproval }
  | { ok: false; error: string; code?: string };

export async function updateBirthdayApproval(
  studioId: string,
  approvalId: string,
  data: { messageBody?: string; imageUrl?: string; status?: 'approved' | 'rejected' },
): Promise<UpdateBirthdayApprovalResult> {
  const ck = await cookieHeaderValue();
  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/birthday-approvals/${approvalId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(ck ? { Cookie: ck } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify(data),
    cache: 'no-store',
  });

  type ErrBody = { error?: string; code?: string };
  const body = (await res.json().catch(() => null)) as (ErrBody & Partial<BirthdayApproval>) | null;

  if (!res.ok) {
    return { ok: false, error: body?.error ?? `HTTP ${res.status}`, code: body?.code };
  }

  revalidatePath(`/admin/studios/${studioId}/birthdays`);
  return { ok: true, approval: body as BirthdayApproval };
}
