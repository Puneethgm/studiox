'use client';

// How the editor talks to the API. Against the real API it is api() in the browser, as before: that keeps the CSRF header, the
// session-expiry redirect and the draft rescue. In demo mode the same call goes through a Server Action (demo-actions.ts).
import { ApiError, api } from '@/lib/api';
import { isMockMode } from '@/lib/mock/mockFetch';
import { demoTreeCall } from './demo-actions';

// Checked directly against apps/api/internal/decisiontree/http.go: updateTree's PATCH body accepts `name`, and updateNode's
// PATCH body accepts `sortOrder` — both real and live, so these stay on outside mock mode too. updateNode has no `parentId`
// field at all (only set at node creation), so reparenting isn't supported by the real API yet and stays mock-only.
export const CAN_RENAME: boolean = true;           // PATCH …/decision-trees/{treeId} { name }
export const CAN_REORDER: boolean = true;          // PATCH …/nodes/{nodeId} { sortOrder }
export const CAN_REPARENT: boolean = isMockMode(); // PATCH …/nodes/{nodeId} { parentId } — not in the real API

export async function treeApi<T>(path: string, { method = 'GET', json, form }: { method?: string; json?: unknown; form?: FormData } = {}): Promise<T> {
  if (isMockMode()) {
    const r = await demoTreeCall(method, path, form ?? json);
    if (!r.ok) throw new ApiError(r.error, r.status, undefined, r.details);
    return r.data as T;
  }
  return api<T>(path, form ? { method, body: form } : { method, json });
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Fetch a spreadsheet and save it under `filename`. Throws when the API refuses, so the screen can say so (a plain link couldn't). */
export async function downloadSheet(path: string, filename: string): Promise<void> {
  let blob: Blob;
  if (isMockMode()) {
    const { xlsx } = await treeApi<{ xlsx: string }>(path);
    blob = new Blob([Uint8Array.from(atob(xlsx), (c) => c.charCodeAt(0))], { type: XLSX });
  } else {
    const res = await fetch(path, { credentials: 'include' });
    // A dead session: api() does what it always does (keeps any draft, then goes to sign-in).
    if (res.status === 401) await api('/api/v1/auth/me');
    if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
    blob = await res.blob();
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.replace(/[\\/:*?"<>|]+/g, '-');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
