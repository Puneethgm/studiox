'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Lead } from '@/lib/types';
import { EXPORT_MAX } from '@/app/admin/leads/data';
import { apiSend as send } from './apiSend';
import { bizLeadsToCsv } from './data';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';
const leadsPath = (studioId: string) => `/api/v1/studios/${studioId}/leads`;
/** Re-read the Leads page and these other pages of the business ('' = its dashboard). */
function refresh(studioId: string, ...more: string[]) {
  const base = `/admin/studios/${studioId}`;
  for (const p of ['leads', ...more]) revalidatePath(p ? `${base}/${p}` : base);
}

// ───────── Import ─────────

export interface ImportResult {
  ok: boolean;
  error?: string;
  imported?: number;
  message?: string;
  /** Per-row problems, if the API reports them. */
  rowErrors?: string[];
}

export async function importLeadsAction(studioId: string, formData: FormData): Promise<ImportResult> {
  let body: unknown = formData;
  if (isMockMode()) {
    const file = formData.get('file');
    if (!(file instanceof File) || !/\.csv$/i.test(file.name)) return { ok: false, error: 'The demo reads CSV files only. Use the template.' };
    body = { csv: await file.text(), campaignId: String(formData.get('campaignId') ?? '') };
  }
  const r = await send('POST', `${leadsPath(studioId)}/import`, body);
  if (!r.ok) return { ok: false, error: r.error };
  refresh(studioId);
  const errs: unknown = r.data.errors;
  const rowErrors = Array.isArray(errs)
    ? errs.map((e) => (typeof e === 'string' ? e : [e?.row ? `Row ${e.row}` : '', e?.message ?? e?.error ?? ''].filter(Boolean).join(': '))).filter(Boolean)
    : undefined;
  return { ok: true, imported: r.data.imported, message: r.data.message, rowErrors };
}

// ───────── Turn on AI ─────────

export interface EnableAutoContactResult {
  ok: boolean;
  error?: string;
  enqueued?: number;
  message?: string;
}

export async function enableAutoContactForStatusAction(studioId: string, statuses: string[]): Promise<EnableAutoContactResult> {
  const r = await send('POST', `${leadsPath(studioId)}/auto-contact/enable`, { statuses });
  if (!r.ok) return { ok: false, error: r.error };
  refresh(studioId, 'pipeline');
  return { ok: true, enqueued: r.data.enqueued, message: r.data.message };
}

export interface EnableAIForLeadsResult {
  ok: boolean;
  error?: string;
  enqueued?: number;
  message?: string;
  /** Per lead: leadId → why it couldn't be turned on. */
  errors?: Record<string, string>;
}

// Turns AI on for exactly the picked lead IDs, unlike enableAutoContactForStatusAction, which takes a whole status bucket.
// A lead with conversation history gets a context-aware follow-up instead of the plain greeting.
export async function enableAIForLeadsAction(studioId: string, leadIds: string[]): Promise<EnableAIForLeadsResult> {
  const r = await send('POST', `${leadsPath(studioId)}/enable-ai-for-selected`, { leadIds });
  if (!r.ok) return { ok: false, error: r.error };
  refresh(studioId, 'pipeline');
  return { ok: true, enqueued: r.data.enqueued, message: r.data.message, errors: r.data.errors };
}

// ───────── Add, delete, move ─────────

export interface CreateLeadInput {
  campaignId?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone: string;
  fitnessPlan?: string;
  notes?: string;
  sendGreeting?: boolean;
}

export type CreateLeadResult =
  | { ok: true; id: string }
  | { ok: false; error: string; details?: Record<string, string> };

export async function createLeadAction(studioId: string, input: CreateLeadInput): Promise<CreateLeadResult> {
  const r = await send('POST', leadsPath(studioId), input);
  if (!r.ok) return { ok: false, error: r.error, details: r.details };
  refresh(studioId, 'pipeline', '');
  return { ok: true, id: r.data.id };
}

export type DeleteLeadResult = { ok: true } | { ok: false; error: string };

export async function deleteLeadAction(studioId: string, leadId: string): Promise<DeleteLeadResult> {
  const r = await send('DELETE', `${leadsPath(studioId)}/${leadId}`);
  if (!r.ok) return { ok: false, error: r.error };
  refresh(studioId, 'pipeline', '');
  return { ok: true };
}

export type UpdatePipelineStatusResult = { ok: true } | { ok: false; error: string };

// Minimal status-only PATCH for the pipeline board's drag-and-drop: every field on the backend is optional, so this only
// ever sends `status`, leaving notes/contactMade/etc. untouched.
export async function updatePipelineStatus(studioId: string, leadId: string, status: string): Promise<UpdatePipelineStatusResult> {
  const r = await send('PATCH', `${leadsPath(studioId)}/${leadId}`, { status });
  if (!r.ok) return { ok: false, error: r.error };
  refresh(studioId, 'pipeline', '', `leads/${leadId}`);
  return { ok: true };
}

// Drag-and-drop target for the Pipeline's Cold Leads column: same effect as updatePipelineStatus, but starting from a
// conversation instead of an existing lead, since an imported contact may not have a lead yet; the backend creates one then.
export async function movePipelineColdLead(studioId: string, conversationId: string, status: string): Promise<UpdatePipelineStatusResult> {
  const r = await send('POST', `/api/v1/studios/${studioId}/messaging/leads/cold/move`, { conversationId, status });
  if (!r.ok) return { ok: false, error: r.error };
  refresh(studioId, 'pipeline', '');
  return { ok: true };
}

// ───────── Export (demo mode) ─────────

export type ExportLeadsResult = { ok: true; csv: string; count: number } | { ok: false; error: string };

/**
 * Demo mode only: the file the browser would get from `…/leads/export` (a link the mock can't answer), built from the same
 * filtered list the table shows. `query` is the page's filters without `page`. The real API serves its own file.
 */
export async function exportLeadsCsvAction(studioId: string, query: string): Promise<ExportLeadsResult> {
  try {
    const rows: Lead[] = [];
    for (;;) {
      const q = new URLSearchParams(query);
      q.set('limit', '100'); q.set('offset', String(rows.length));
      const r = await serverFetch<{ leads?: Lead[]; total?: number }>(`${leadsPath(studioId)}?${q}`);
      if (!r.leads?.length) break;
      if ((r.total ?? 0) > EXPORT_MAX) return { ok: false, error: 'Narrow the filters to export more than 5,000 leads.' };
      rows.push(...r.leads);
      if (rows.length >= (r.total ?? 0)) break;
    }
    return { ok: true, csv: bizLeadsToCsv(rows), count: rows.length };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || 'Couldn’t export the leads.' };
  }
}

// ───────── Email selected (apps/web-only: reuses the Broadcasts backend) ─────────

export interface EmailSelectedLeadsResult {
  ok: boolean;
  error?: string;
  totalCount?: number;
}

// Emails exactly the admin-picked lead IDs: builds a one-off broadcast list from them, then schedules an email campaign
// against it — reuses the same Broadcasts backend (and its paced, queued OutboundWorker send path) that powers the
// Inbox's "Broadcasts" panel, just entered from the Leads page instead of an uploaded sheet.
export async function emailSelectedLeadsAction(
  studioId: string,
  leadIds: string[],
  subject: string,
  body: string
): Promise<EmailSelectedLeadsResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const headers = {
    'Content-Type': 'application/json',
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    ...(await csrfHeader()),
  };

  try {
    const listName = `Leads selection — ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
    const listRes = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/broadcasts/lists/from-leads`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: listName, leadIds }),
      cache: 'no-store',
    });
    const listData = await listRes.json();
    if (!listRes.ok) {
      return { ok: false, error: listData.error || `HTTP ${listRes.status}` };
    }

    const campaignRes = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/broadcasts/campaigns`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ broadcastListId: listData.id, channel: 'email', subject, body }),
      cache: 'no-store',
    });
    const campaignData = await campaignRes.json();
    if (!campaignRes.ok) {
      return { ok: false, error: campaignData.error || `HTTP ${campaignRes.status}` };
    }

    refresh(studioId);
    return { ok: true, totalCount: campaignData.totalCount };
  } catch (err: any) {
    return { ok: false, error: err.message || 'An unknown error occurred.' };
  }
}
