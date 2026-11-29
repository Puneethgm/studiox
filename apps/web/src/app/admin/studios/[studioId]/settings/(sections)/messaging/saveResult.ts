import type { UpdateStudioResult } from '../../actions';

/** What a FormCard `onSave` returns. Shared by the Integrations, Messages and Document reading actions. */
export type Save = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export const OFFLINE = 'Couldn’t reach the server. Check your connection and try again.';

/** The API's own message, or plain words for a dead session and a bare "HTTP 500". */
export function failText(r: { error: string; code?: string }): string {
  if (r.code === 'unauthorized') return 'Your session has expired. Sign in again to save.';
  return /^HTTP \d{3}$/.test(r.error) ? `Couldn’t save (${r.error}). Try again.` : r.error;
}

/**
 * Runs the saves behind one card side by side. One call: its error shows under the card. Several: each failure shows under
 * its own field (the job's name is the field's key), plus one line under the card.
 */
export async function runAll(jobs: Record<string, () => Promise<UpdateStudioResult>>): Promise<Save> {
  const names = Object.keys(jobs);
  const results = await Promise.all(names.map((n) => jobs[n]!().catch((): UpdateStudioResult => ({ ok: false, error: OFFLINE }))));
  const fieldErrors: Record<string, string> = {};
  results.forEach((r, i) => { if (!r.ok) fieldErrors[names[i]!] = failText(r); });
  const failed = Object.keys(fieldErrors);
  if (!failed.length) return { ok: true };
  if (names.length === 1) return { ok: false, error: fieldErrors[failed[0]!]! };
  return { ok: false, fieldErrors, error: 'Some changes didn’t save. Check the fields below and try again.' };
}
