'use server';

// The writes of the Decision trees list and the Follow-ups editor. They run on the server so the pages that read the same data
// (this list, the Follow-ups page, and the tree editor of screen 29) always see what was saved. Each returns { ok } and never throws;
// `error` is the API's own message, or '' when it gave none (the screen then uses its own wording).
import { revalidatePath } from 'next/cache';
import type { DecisionTree, FollowupStep } from '@/lib/types';
import { call, type Res } from './serverCall';

const api = (studioId: string) => `/api/v1/studios/${studioId}`;
const refresh = (studioId: string) => {
  revalidatePath(`/admin/studios/${studioId}/decision-trees`);
  revalidatePath(`/admin/studios/${studioId}/decision-trees/follow-ups`);
};
const fail = (r: Extract<Res<unknown>, { ok: false }>) => ({ ok: false as const, error: r.error });

export async function createTree(studioId: string, name: string, targetStatuses: string[]): Promise<{ ok: true; tree: DecisionTree } | { ok: false; error: string }> {
  const clean = name.trim();
  if (!clean) return { ok: false, error: 'Enter a tree name.' };
  const r = await call<DecisionTree>('POST', `${api(studioId)}/decision-trees`, { name: clean, targetStatuses });
  if (!r.ok) return fail(r);
  if (!r.data?.id) return { ok: false, error: '' }; // an answer without an id can't be opened
  refresh(studioId);
  return { ok: true, tree: r.data };
}

/** The list's "Make active" / "Make draft": the same PATCH the tree editor sends. */
export async function setTreeActive(studioId: string, treeId: string, isActive: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await call('PATCH', `${api(studioId)}/decision-trees/${encodeURIComponent(treeId)}`, { isActive });
  if (!r.ok) return fail(r);
  refresh(studioId);
  return { ok: true };
}

export async function deleteTree(studioId: string, treeId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await call('DELETE', `${api(studioId)}/decision-trees/${encodeURIComponent(treeId)}`);
  if (!r.ok) return fail(r);
  refresh(studioId);
  return { ok: true };
}

/** Replaces the whole cadence. `steps` is what the API saved (null if it answered without them). */
export async function saveFollowups(
  studioId: string,
  steps: { delayMinutes: number; messageTemplate: string; templateId: string | null }[],
): Promise<{ ok: true; steps: FollowupStep[] | null } | { ok: false; error: string }> {
  const r = await call<{ steps?: FollowupStep[] }>('PUT', `${api(studioId)}/messaging/followup-steps`, { steps });
  if (!r.ok) return fail(r);
  refresh(studioId);
  return { ok: true, steps: Array.isArray(r.data?.steps) ? r.data.steps : null };
}
