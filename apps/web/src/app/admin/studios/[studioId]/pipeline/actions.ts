'use server';

// The Pipeline's own writes and the one read that must see them: re-engaging cold conversations and the saved starting text.
// Card moves, adding and deleting a lead, and moving a cold conversation are the leads actions (../leads/actions).
import { revalidatePath } from 'next/cache';
import { apiSend } from '../leads/apiSend';

const cold = (studioId: string) => `/api/v1/studios/${studioId}/messaging/leads/cold`;

export interface ReengageDefaults { message: string; templateId: string | null; defaultGreeting: string }

export async function reengageDefaultsAction(studioId: string): Promise<{ ok: true; prefs: ReengageDefaults } | { ok: false; error: string }> {
  const r = await apiSend('GET', `${cold(studioId)}/reengage-prefs`);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, prefs: { message: r.data.message ?? '', templateId: r.data.templateId ?? null, defaultGreeting: r.data.defaultGreeting ?? '' } };
}

export async function reengageAction(studioId: string, input: { conversationIds: string[]; message: string; templateId: string | null }): Promise<{ ok: true; sent: number } | { ok: false; error: string }> {
  const r = await apiSend('POST', `${cold(studioId)}/re-engage`, input);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(`/admin/studios/${studioId}/pipeline`);
  return { ok: true, sent: typeof r.data.sent === 'number' ? r.data.sent : input.conversationIds.length };
}
