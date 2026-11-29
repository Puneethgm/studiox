'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { csrfHeader } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import { mockMistralTest } from '@/lib/mock/settingsMessaging';
import { OFFLINE } from '../messaging/saveResult';

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:8080';

export type MistralResult = { ok: true } | { ok: false; error: string };

/**
 * Checks a Mistral key with a live call and, only if that passes, saves it (a key is never stored unverified).
 * An empty `apiKey` tests the key that's already saved.
 */
export async function testAndSaveMistralKey(studioId: string, apiKey: string): Promise<MistralResult> {
  if (isMockMode()) return mockMistralTest(studioId, apiKey);
  try {
    const cookieHeader = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const res = await fetch(`${API_BASE}/api/v1/me/studios/${studioId}/mistral-key/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookieHeader ? { Cookie: cookieHeader } : {}), ...(await csrfHeader()) },
      body: JSON.stringify({ apiKey }),
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    if (!res.ok) {
      if (body?.code === 'unauthorized') return { ok: false, error: 'Your session has expired. Sign in again to save.' };
      return { ok: false, error: body?.error ?? `The key couldn’t be tested (HTTP ${res.status}). Try again.` };
    }
  } catch {
    return { ok: false, error: OFFLINE };
  }
  revalidatePath(`/admin/studios/${studioId}/settings/document-reading`);
  return { ok: true };
}
