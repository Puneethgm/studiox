'use server';

import { revalidatePath } from 'next/cache';
import { isMockMode } from '@/lib/mock/mockFetch';
import { saveMockIntegrations } from '@/lib/mock/settingsMessaging';
import { saveGlofoxFirstSession, updateStudioSettings } from '../../actions';
import { failText, OFFLINE, runAll, type Save } from '../messaging/saveResult';

export type IntegrationFields = Partial<Record<'metaAppId' | 'metaAppSecret' | 'googleClientId' | 'googleClientSecret' | 'googleDeveloperToken', string>>;

/** Saves only the fields that changed (PATCH /me/studios/:id). A server's `details` come back keyed by field name, which is also the form's key. */
export async function saveIntegrations(studioId: string, studioSlug: string, fields: IntegrationFields): Promise<Save> {
  try {
    if (isMockMode()) {
      saveMockIntegrations(studioId, fields);
    } else {
      const res = await updateStudioSettings(studioId, studioSlug, fields);
      if (!res.ok) return { ok: false, error: failText(res), fieldErrors: res.details };
    }
  } catch {
    return { ok: false, error: OFFLINE };
  }
  revalidatePath(`/admin/studios/${studioId}/settings/integrations`);
  return { ok: true };
}

export async function saveGlofoxFirstVisit(studioId: string, enabled: boolean): Promise<Save> {
  const res = await runAll({ glofox: () => saveGlofoxFirstSession(studioId, enabled) });
  if (res.ok) revalidatePath(`/admin/studios/${studioId}/settings/integrations`);
  return res;
}
