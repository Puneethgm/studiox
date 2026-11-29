'use server';

import { serverMutate } from '@/lib/auth';
import { statusOf } from './data';

/** Saves "count a customer as regular from N visits". Returns a plain result: the caller shows the error beside the field. */
export async function saveThreshold(studioId: string, qualifyingThreshold: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!Number.isInteger(qualifyingThreshold) || qualifyingThreshold < 1 || qualifyingThreshold > 999_999) return { ok: false, error: 'Enter a whole number of 1 or more.' };
  const path = `/api/v1/studios/${encodeURIComponent(studioId)}/glofox/attendance/threshold`;
  try {
    await serverMutate(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ qualifyingThreshold }) });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: statusOf(e) === 403 ? 'You don’t have permission to change this.' : e instanceof Error && e.message && !/^API /.test(e.message) ? e.message : 'Couldn’t save. Try again.' };
  }
}
