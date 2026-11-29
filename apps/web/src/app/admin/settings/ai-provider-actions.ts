'use server';

// Server Actions for the platform AI settings (super admin only, /admin/settings/ai-providers and /alerts):
// Groq/Gemini/Claude/OpenAI keys and the shared model list every business's chat-reply waterfall uses.
// Mistral (Knowledge Base OCR) stays per business — see admin/studios/[studioId]/settings/ai-actions.ts.
//
// Every action goes through `call()`, so a network failure comes back as `{ ok:false, error }` (never a thrown
// error that leaves a spinner running) and writes always carry the session cookie and CSRF header.

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';
import { isMockMode, mockFetch } from '@/lib/mock/mockFetch';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';
const NETWORK_ERROR = "Couldn't reach the server. Try again.";

export type AIProvider = 'groq' | 'gemini' | 'claude' | 'openai';

export interface AIModel {
  id?: string;
  modelName: string;
  enabled: boolean;
  isDefault?: boolean;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestError?: string;
}

export interface AIProviderConfig {
  provider: AIProvider;
  hasApiKey: boolean;
  keySuffix?: string;
  keyStatus?: 'active' | 'disabled' | 'failing' | '';
  models: AIModel[];
}

export type AIActionResult =
  | { ok: true }
  | { ok: false; error: string; details?: Record<string, string> };

type Called = { ok: true; body: any } | { ok: false; error: string; details?: Record<string, string> };

async function call(method: string, path: string, json?: unknown): Promise<Called> {
  // Demo mode answers from the fixtures directly (same short-circuit as serverFetch in lib/auth.ts): inside a server
  // component Next wraps fetch itself, which would bypass the demo patch in instrumentation.ts.
  if (isMockMode()) {
    try {
      return { ok: true, body: mockFetch(method, path) ?? {} };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : NETWORK_ERROR };
    }
  }
  try {
    const write = method !== 'GET';
    const ck = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        Cookie: ck,
        ...(write ? await csrfHeader() : {}),
      },
      body: json !== undefined ? JSON.stringify(json) : undefined,
      cache: 'no-store',
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: body?.error ?? `HTTP ${res.status}`, details: body?.details };
    return { ok: true, body };
  } catch {
    return { ok: false, error: NETWORK_ERROR };
  }
}

const refreshed = () => revalidatePath('/admin/settings', 'layout');

/** A write whose only result is ok / error. */
async function write(method: string, path: string, json?: unknown): Promise<AIActionResult> {
  const r = await call(method, path, json);
  if (!r.ok) return r;
  refreshed();
  return { ok: true };
}

export type GetAIModelsResult = { ok: true; providers: AIProviderConfig[] } | { ok: false; error: string };

export async function getPlatformAIModels(): Promise<GetAIModelsResult> {
  const r = await call('GET', '/api/v1/admin/ai-providers');
  return r.ok ? { ok: true, providers: r.body?.providers ?? [] } : { ok: false, error: r.error };
}

// Verifies a key works (a live call against an enabled model, or the platform default) and, only after that
// succeeds, saves it if a new one was typed. A key is never stored unverified. An empty `apiKey` re-tests the saved key.
export async function testPlatformAIProviderKey(provider: AIProvider, apiKey: string): Promise<AIActionResult> {
  return write('POST', `/api/v1/admin/ai-providers/${provider}/test-key`, { apiKey });
}

// Replaces the stored key with a freshly re-encrypted envelope and records a "rotated" audit action.
// Body: { apiKey }. For a key that is already saved; the first save goes through testPlatformAIProviderKey.
export async function rotatePlatformAIProviderKey(provider: AIProvider, apiKey: string): Promise<AIActionResult> {
  return write('POST', `/api/v1/admin/ai-providers/${provider}/key/rotate`, { apiKey });
}

// Disables (or re-enables) a saved key without deleting it. A disabled key counts as "not configured" for every AI feature.
export async function setPlatformAIProviderKeyEnabled(provider: AIProvider, enabled: boolean): Promise<AIActionResult> {
  return write('PATCH', `/api/v1/admin/ai-providers/${provider}/key/status`, { status: enabled ? 'active' : 'disabled' });
}

export type AddAIModelResult =
  | { ok: true; model: AIModel }
  | { ok: false; error: string; details?: Record<string, string> };

// Live-tests modelName with the platform key and, on success, saves it enabled for every business. Also used to
// promote a default (virtual) model into a real row the first time it's switched on.
export async function addAndTestPlatformAIModel(provider: AIProvider, modelName: string): Promise<AddAIModelResult> {
  const r = await call('POST', `/api/v1/admin/ai-providers/${provider}/models`, { modelName });
  if (!r.ok) return r;
  refreshed();
  return { ok: true, model: { id: r.body.id, modelName: r.body.modelName, enabled: r.body.enabled } };
}

export async function setPlatformAIModelEnabled(modelId: string, enabled: boolean): Promise<AIActionResult> {
  return write('PATCH', `/api/v1/admin/ai-providers/models/${modelId}`, { enabled });
}

// modelIds[0] is tried first, the rest are fallbacks in order.
export async function reorderPlatformAIModels(provider: AIProvider, modelIds: string[]): Promise<AIActionResult> {
  return write('PATCH', `/api/v1/admin/ai-providers/${provider}/order`, { modelIds });
}

export async function deletePlatformAIModel(modelId: string): Promise<AIActionResult> {
  return write('DELETE', `/api/v1/admin/ai-providers/models/${modelId}`);
}

export interface AIAlertThresholds {
  failureRatePct: number;
  failureRateWindowMinutes: number;
  dailySpendBudgetUsd: number;
}

export type GetAIAlertThresholdsResult = { ok: true; thresholds: AIAlertThresholds } | { ok: false; error: string };

export async function getAIAlertThresholds(): Promise<GetAIAlertThresholdsResult> {
  const r = await call('GET', '/api/v1/admin/ai-providers/alert-thresholds');
  return r.ok ? { ok: true, thresholds: r.body } : { ok: false, error: r.error };
}

export async function setAIAlertThresholds(thresholds: AIAlertThresholds): Promise<AIActionResult> {
  const r = await write('PUT', '/api/v1/admin/ai-providers/alert-thresholds', thresholds);
  // The API reports a bad value under details.thresholds; show that first.
  return r.ok ? r : { ok: false, error: r.details?.thresholds ?? r.error, details: r.details };
}

export interface PlatformAlert {
  id: string;
  kind: string;
  detail: Record<string, unknown>;
  studioId?: string;
  createdAt: string;
  resolvedAt?: string;
}

export type GetPlatformAlertsResult = { ok: true; alerts: PlatformAlert[] } | { ok: false; error: string };

export async function getPlatformAlerts(): Promise<GetPlatformAlertsResult> {
  const r = await call('GET', '/api/v1/admin/ai-providers/alerts');
  return r.ok ? { ok: true, alerts: r.body?.alerts ?? [] } : { ok: false, error: r.error };
}
