'use client';

import { useState } from 'react';
import { toast } from '@/components/ui/toast';
import { notifySessionExpiring } from '@/lib/sessionGuard';
import type { UpdateStudioResult } from '../settings/actions';

const FALLBACK = 'Couldn’t save. Try again.';

/**
 * Runs one Server Action save and never throws: a refused save comes back as its message (and the API's per-field `details`), a dead
 * session (`code: 'unauthorized'`) goes to /login and back, exactly like `api()`, and a thrown error (network, server) becomes a message.
 */
export async function runSave(call: () => Promise<UpdateStudioResult>): Promise<{ ok: true } | { ok: false; error: string; fieldErrors: Record<string, string> }> {
  try {
    const r = await call();
    if (r.ok) return { ok: true };
    if (r.code === 'unauthorized') {
      notifySessionExpiring();
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      return { ok: false, error: 'Your session ended. Taking you to sign in…', fieldErrors: {} };
    }
    return { ok: false, error: r.error || FALLBACK, fieldErrors: r.details ?? {} };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    // A production build redacts what a Server Action threw: say something useful instead of its placeholder.
    return { ok: false, error: msg && !/server components render/i.test(msg) ? msg : FALLBACK, fieldErrors: {} };
  }
}

/** Save state for one editor: `run` returns true when it saved, shows the toast, and leaves the message and per-field errors for the form. */
export function useSave() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  async function run(call: () => Promise<UpdateStudioResult>, done: string): Promise<boolean> {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const r = await runSave(call);
    setSaving(false);
    if (r.ok) { toast(done); return true; }
    setError(r.error);
    setFieldErrors(r.fieldErrors);
    toast(r.error, 'error');
    return false;
  }
  return { saving, error, fieldErrors, run, clear: () => { setError(null); setFieldErrors({}); } };
}
