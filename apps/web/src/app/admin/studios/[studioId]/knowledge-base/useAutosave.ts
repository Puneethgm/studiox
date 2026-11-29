'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { friendlyError } from './logic';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * One save model for every field on the screen: when `value` changes, wait `delay` ms, then call `save(value)`, which returns
 * an error message or null. Saves never overlap (they run one after another, each with the newest value). The status feeds the
 * small "Saving… / Saved / Couldn't save · Retry" indicator in a card header; "Saving…" shows while the request runs, not while typing.
 *
 *  - `flush()`  saves now if anything is unsaved; resolves true when nothing is left unsaved.
 *  - `retry()`  saves now even if the value equals the last save (re-run a failed save, or ask the server to rebuild).
 *  - `rebase(v)` says "the server already has v" (after reloading it), so no save is triggered by the value changing to v.
 *  - `enabled: false` holds saving back (an invalid value waits until it is fixed).
 */
export function useAutosave<T>(value: T, save: (v: T) => Promise<string | null>, { delay = 900, enabled = true }: { delay?: number; enabled?: boolean } = {}) {
  const key = JSON.stringify(value);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const latest = useRef(value);
  latest.current = value;
  const saveRef = useRef(save);
  saveRef.current = save;
  const baseline = useRef(key);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, []);

  const run = useCallback((force = false): Promise<boolean> => {
    clearTimeout(timer.current);
    const p = chain.current.then(async () => {
      const v = latest.current;
      const k = JSON.stringify(v);
      if (!force && (k === baseline.current || !enabledRef.current)) {
        if (alive.current && k === baseline.current) setStatus((s) => (s === 'error' ? 'idle' : s));
        return k === baseline.current;
      }
      if (alive.current) setStatus('saving');
      let err: string | null;
      try { err = await saveRef.current(v); } catch (e) { err = friendlyError(e); }
      if (err) {
        if (alive.current) { setError(err); setStatus('error'); }
        return false;
      }
      baseline.current = k;
      if (alive.current) { setError(''); setStatus('saved'); setDirty(JSON.stringify(latest.current) !== k); }
      return true;
    });
    chain.current = p;
    return p;
  }, []);

  useEffect(() => {
    setDirty(key !== baseline.current);
    if (!enabled || key === baseline.current) return;
    timer.current = setTimeout(() => void run(), delay);
    return () => clearTimeout(timer.current);
  }, [key, enabled, delay, run]);

  // "Saved" is a short confirmation, not a state to leave on screen.
  useEffect(() => {
    if (status !== 'saved') return;
    const t = setTimeout(() => setStatus('idle'), 2500);
    return () => clearTimeout(t);
  }, [status]);

  const rebase = useCallback((v: T) => {
    baseline.current = JSON.stringify(v);
    clearTimeout(timer.current);
    setDirty(false);
    setError('');
    setStatus('idle');
  }, []);

  return { status, error, dirty, flush: () => run(false), retry: () => run(true), rebase };
}
