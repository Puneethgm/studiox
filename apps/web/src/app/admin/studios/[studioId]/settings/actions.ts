'use server';

// Server Action for updating a studio's settings. Same pattern as the lead
// action — runs on the server, forwards auth cookie, revalidates the pages
// that display studio identity (overview, super-admin studios list, the
// public form for the studio's slug, and the AppShell which reads /me).

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

// `code` mirrors the Go API's error body `code` field (see httpx.WriteError)
// — in particular `"unauthorized"`, which the calling client component uses
// to tell a dead session apart from an ordinary validation/save failure and
// redirect to /login instead of just showing an inline error. See
// SettingsRows.tsx's EditableTextRow/ColorEditRow/ImageEditRow/ToggleRow.
export type UpdateStudioResult =
  | { ok: true }
  | { ok: false; error: string; code?: string; details?: Record<string, string> };

export type ChangePasswordResult =
  | { ok: true }
  | { ok: false; error: string; code?: string; details?: Record<string, string> };

export async function updateStudioSettings(
  studioId: string,
  studioSlug: string,
  data: {
    name?: string;
    brandColor?: string;
    logoUrl?: string;
    contactEmail?: string;
    contactPhone?: string;
    active?: boolean;
    managedBy1Hero?: boolean;
    availabilitySlots?: { day: string; times: string[] }[];
    availabilityTimezone?: string;
    metaAppId?: string;
    metaAppSecret?: string;
    googleClientId?: string;
    googleClientSecret?: string;
    googleDeveloperToken?: string;
    knowledgeBase?: string;
    trialAmountSgd?: number;
    currency?: string;
    trialConfirmationMessage?: string;
    membershipConfirmationMessage?: string;
    trialGlofoxMembershipId?: string;
    trialGlofoxPlanCode?: string;
    membershipGlofoxMembershipId?: string;
    membershipGlofoxPlanCode?: string;
  },
): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/me/studios/${studioId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify(data),
    cache: 'no-store',
  });

  type ErrBody = { error?: string; code?: string; details?: Record<string, string> };
  const body = (await res.json().catch(() => null)) as ErrBody | null;

  if (!res.ok) {
    return {
      ok: false,
      error: body?.error ?? `HTTP ${res.status}`,
      code: body?.code,
      details: body?.details,
    };
  }

  // Studio identity surfaces in many places — invalidate them all.
  revalidatePath(`/admin/studios/${studioId}`);
  revalidatePath(`/admin/studios/${studioId}/settings`);
  revalidatePath(`/admin/studios`); // super-admin list shows logo/colour
  revalidatePath(`/admin`);
  revalidatePath(`/l/${studioSlug}`, 'layout'); // public form for this studio

  return { ok: true };
}

export async function changeMyPassword(data: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<ChangePasswordResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/auth/password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify(data),
    cache: 'no-store',
  });

  if (res.ok) {
    revalidatePath('/admin');
    return { ok: true };
  }

  type ErrBody = { error?: string; code?: string; details?: Record<string, string> };
  const body = (await res.json().catch(() => null)) as ErrBody | null;

  return {
    ok: false,
    error: body?.error ?? `HTTP ${res.status}`,
    code: body?.code,
    details: body?.details,
  };
}

export interface SheetsSettingsResult {
  ok: boolean;
  error?: string;
  data?: {
    spreadsheetId: string;
    tabName: string;
    active: boolean;
  };
}

export async function getSheetsSettings(studioId: string): Promise<SheetsSettingsResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/leads/sheets-settings`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveSheetsSettings(
  studioId: string,
  data: {
    spreadsheetId: string;
    tabName: string;
    active: boolean;
  }
): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/leads/sheets-settings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify(data),
    cache: 'no-store',
  });

  type ErrBody = { error?: string; code?: string; details?: Record<string, string> };
  const body = (await res.json().catch(() => null)) as ErrBody | null;

  if (!res.ok) {
    return {
      ok: false,
      error: body?.error ?? `HTTP ${res.status}`,
      code: body?.code,
      details: body?.details,
    };
  }

  revalidatePath(`/admin/studios/${studioId}/settings`);
  return { ok: true };
}

export interface InitialContactDelayResult {
  ok: boolean;
  error?: string;
  data?: { initialContactDelayMinutes: number };
}

export async function getInitialContactDelay(studioId: string): Promise<InitialContactDelayResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/initial-contact-delay`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveInitialContactDelay(studioId: string, minutes: number): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/initial-contact-delay`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify({ initialContactDelayMinutes: minutes }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }
  return { ok: true };
}

export interface DailyMessageLimitResult {
  ok: boolean;
  error?: string;
  data?: { whatsappDailyMessageLimit: number };
}

export async function getWhatsAppDailyMessageLimit(studioId: string): Promise<DailyMessageLimitResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/daily-message-limit`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveWhatsAppDailyMessageLimit(studioId: string, limit: number): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/daily-message-limit`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify({ whatsappDailyMessageLimit: limit }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }
  return { ok: true };
}

export interface GlofoxFirstSessionResult {
  ok: boolean;
  error?: string;
  data?: { enabled: boolean };
}

export async function getGlofoxFirstSession(studioId: string): Promise<GlofoxFirstSessionResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/glofox-first-session`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveGlofoxFirstSession(studioId: string, enabled: boolean): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/glofox-first-session`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify({ enabled }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }
  return { ok: true };
}

export interface ColdLeadThresholdsResult {
  ok: boolean;
  error?: string;
  data?: { coldNeverRepliedDays: number; coldStalledDays: number };
}

export async function getColdLeadThresholds(studioId: string): Promise<ColdLeadThresholdsResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/cold-lead-thresholds`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveColdLeadThresholds(
  studioId: string,
  neverRepliedDays: number,
  stalledDays: number,
): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/cold-lead-thresholds`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify({ coldNeverRepliedDays: neverRepliedDays, coldStalledDays: stalledDays }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }
  return { ok: true };
}

export interface SendSpacingResult {
  ok: boolean;
  error?: string;
  data?: { whatsappSendSpacingSeconds: number };
}

export async function getWhatsAppSendSpacing(studioId: string): Promise<SendSpacingResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/send-spacing`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveWhatsAppSendSpacing(studioId: string, seconds: number): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/send-spacing`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify({ whatsappSendSpacingSeconds: seconds }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }
  return { ok: true };
}

export interface StaffActiveWindowResult {
  ok: boolean;
  error?: string;
  data?: { staffActiveWindowMinutes: number };
}

export async function getStaffActiveWindow(studioId: string): Promise<StaffActiveWindowResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/staff-active-window`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveStaffActiveWindow(studioId: string, minutes: number): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/staff-active-window`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify({ staffActiveWindowMinutes: minutes }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }
  return { ok: true };
}

export interface AIReplyDelayResult {
  ok: boolean;
  error?: string;
  data?: { aiReplyDelaySeconds: number };
}

export async function getAIReplyDelay(studioId: string): Promise<AIReplyDelayResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/ai-reply-delay`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveAIReplyDelay(studioId: string, seconds: number): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/ai-reply-delay`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify({ aiReplyDelaySeconds: seconds }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }
  return { ok: true };
}

export interface ExternalLeadsSheetSettingsData {
  spreadsheetId: string;
  tabName: string;
  nameColumn: string;
  firstNameColumn: string;
  lastNameColumn: string;
  emailColumn: string;
  phoneColumn: string;
  sourceColumn: string;
  notesColumn: string;
  dateColumn: string;
  hotLeadColumn: string;
  trialPurchasedColumn: string;
  continueAiAfterGreeting: boolean;
  autoContactEnabled: boolean;
  /** Informational: the studio's own page that feeds this sheet. Not used for attribution. */
  landingPageUrl: string;
  /** Label shown for this sheet's leads in the KPI dashboard's "by landing page" breakdown. Empty = no bucket. */
  landingPageName: string;
  active: boolean;
}

export interface ExternalLeadsSheetSettingsResult {
  ok: boolean;
  error?: string;
  data?: ExternalLeadsSheetSettingsData;
}

export async function getExternalLeadsSheetSettings(studioId: string): Promise<ExternalLeadsSheetSettingsResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/leads/external-sheet-settings`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveExternalLeadsSheetSettings(
  studioId: string,
  data: ExternalLeadsSheetSettingsData
): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/leads/external-sheet-settings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify(data),
    cache: 'no-store',
  });

  type ErrBody = { error?: string; code?: string; details?: Record<string, string> };
  const body = (await res.json().catch(() => null)) as ErrBody | null;

  if (!res.ok) {
    return {
      ok: false,
      error: body?.error ?? `HTTP ${res.status}`,
      code: body?.code,
      details: body?.details,
    };
  }

  revalidatePath(`/admin/studios/${studioId}/settings`);
  return { ok: true };
}

// ----- several external leads sheets per studio -----

export type ExternalLeadsSheet = ExternalLeadsSheetSettingsData & { id: string };

async function cookieHeaderValue(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

export async function listExternalLeadsSheets(
  studioId: string
): Promise<{ ok: boolean; error?: string; sheets?: ExternalLeadsSheet[] }> {
  const ck = await cookieHeaderValue();
  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/leads/external-sheets`, {
      headers: { ...(ck ? { Cookie: ck } : {}) },
      cache: 'no-store',
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { sheets?: ExternalLeadsSheet[] };
    return { ok: true, sheets: data.sheets ?? [] };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

async function sendExternalLeadsSheet(
  studioId: string,
  method: 'POST' | 'PUT',
  sheetId: string | null,
  data: ExternalLeadsSheetSettingsData
): Promise<{ ok: boolean; error?: string; code?: string; details?: Record<string, string>; sheet?: ExternalLeadsSheet }> {
  const ck = await cookieHeaderValue();
  const url = `${API_BASE}/api/v1/studios/${studioId}/leads/external-sheets${sheetId ? `/${sheetId}` : ''}`;
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(ck ? { Cookie: ck } : {}), ...(await csrfHeader()) },
    body: JSON.stringify(data),
    cache: 'no-store',
  });
  type ErrBody = { error?: string; code?: string; details?: Record<string, string> };
  const body = (await res.json().catch(() => null)) as (ErrBody & Partial<ExternalLeadsSheet>) | null;
  if (!res.ok) {
    return { ok: false, error: body?.error ?? `HTTP ${res.status}`, code: body?.code, details: body?.details };
  }
  revalidatePath(`/admin/studios/${studioId}/settings`);
  return { ok: true, sheet: body as ExternalLeadsSheet };
}

export async function createExternalLeadsSheet(studioId: string, data: ExternalLeadsSheetSettingsData) {
  return sendExternalLeadsSheet(studioId, 'POST', null, data);
}

export async function updateExternalLeadsSheet(studioId: string, sheetId: string, data: ExternalLeadsSheetSettingsData) {
  return sendExternalLeadsSheet(studioId, 'PUT', sheetId, data);
}

export async function deleteExternalLeadsSheet(studioId: string, sheetId: string): Promise<{ ok: boolean; error?: string; code?: string }> {
  const ck = await cookieHeaderValue();
  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/leads/external-sheets/${sheetId}`, {
    method: 'DELETE',
    headers: { ...(ck ? { Cookie: ck } : {}), ...(await csrfHeader()) },
    cache: 'no-store',
  });
  if (!res.ok && res.status !== 204) {
    const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    return { ok: false, error: body?.error ?? `HTTP ${res.status}`, code: body?.code };
  }
  revalidatePath(`/admin/studios/${studioId}/settings`);
  return { ok: true };
}

export interface BirthdayTemplateData {
  messageTemplate: string;
  imageUrl: string;
  // Local time-of-day (24h) messaging's BirthdaySendWorker waits for before
  // dispatching an approved birthday message — evaluated in `timezone`
  // (read-only here; it's the studio's existing availability timezone, not
  // a separate setting). sendHour/sendMinute default to 9:00 server-side.
  sendHour: number;
  sendMinute: number;
  timezone: string;
}

export interface BirthdayTemplateResult {
  ok: boolean;
  error?: string;
  data?: BirthdayTemplateData;
}

// Dedicated endpoint (not part of updateStudioSettings's PATCH /me/studios/:id)
// — mirrors the backend's narrow GetBirthdayTemplate/SetBirthdayTemplate
// repo pair, same reasoning as trial_page_layout: keep this out of the giant
// Update(...) signature.
export async function getBirthdayTemplate(studioId: string): Promise<BirthdayTemplateResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/me/studios/${studioId}/birthday-template`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveBirthdayTemplate(
  studioId: string,
  data: BirthdayTemplateData,
): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/me/studios/${studioId}/birthday-template`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify(data),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }

  revalidatePath(`/admin/studios/${studioId}/templates`);
  return { ok: true };
}

export interface AIActiveHoursResult {
  ok: boolean;
  error?: string;
  data?: {
    aiActiveHoursEnabled: boolean;
    aiActiveHoursStart: string;
    aiActiveHoursEnd: string;
    aiActiveHoursTimezone: string;
  };
}

export async function getAIActiveHours(studioId: string): Promise<AIActiveHoursResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  try {
    const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/ai-active-hours`, {
      method: 'GET',
      headers: {
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function saveAIActiveHours(
  studioId: string,
  enabled: boolean,
  start: string,
  end: string,
  timezone: string,
): Promise<UpdateStudioResult> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${API_BASE}/api/v1/studios/${studioId}/messaging/settings/ai-active-hours`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(await csrfHeader()),
    },
    body: JSON.stringify({
      aiActiveHoursEnabled: enabled,
      aiActiveHoursStart: start,
      aiActiveHoursEnd: end,
      aiActiveHoursTimezone: timezone,
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    return { ok: false, error: body?.error || `HTTP ${res.status}`, code: body?.code };
  }
  return { ok: true };
}
