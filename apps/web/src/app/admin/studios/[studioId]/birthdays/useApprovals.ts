'use client';

// The decisions on birthday messages, for the queue, the calendar's sheet and the edit sheet alike. The page's list is the truth
// after every re-read; what you just did sits on top of it (`over`) so a row leaves Pending the moment it is decided, and survives
// the re-read that follows. Every request clears its busy state, whatever happens (a thrown error used to leave a card stuck).
//   Approve / Save: the request goes out now. Reject: a 5 second "Undo" first (the API has no "un-reject"), then the request.
//   Approve all: no bulk endpoint is known, so one request per message, one after another, with a progress toast.

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/components/ui/toast';
import { updateBirthdayApproval } from './actions';
import { displayName, type BirthdayApproval } from './logic';

export const UNDO_MS = 5000;
const OFFLINE = 'Couldn’t reach the server. Try again.';

type Patched = { ok: true; row: BirthdayApproval } | { ok: false; error: string };
export interface Draft { messageBody: string; imageUrl: string }

export function useApprovals({ studioId, serverRows, sendTime }: { studioId: string; serverRows: BirthdayApproval[]; sendTime: string | null }) {
  const router = useRouter();
  const [over, setOver] = useState<Record<string, BirthdayApproval>>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [undoOpen, setUndoOpen] = useState(false);
  const [bulk, setBulk] = useState(false);
  const kept = useRef(new Set<string>()); // ids whose result must survive a re-read: a request is out, or the Undo window is open
  const reject = useRef<{ id: string; timer: ReturnType<typeof setTimeout>; commit: () => Promise<void> } | null>(null);

  const rows = useMemo(() => serverRows.map((r) => over[r.id] ?? r), [serverRows, over]);
  const latest = useRef(rows);
  latest.current = rows;

  // A re-read of the page brings the real rows: drop what was layered on top, except what is still in flight.
  useEffect(() => {
    setOver((o) => Object.fromEntries(Object.entries(o).filter(([id]) => kept.current.has(id))));
  }, [serverRows]);

  const approvedText = sendTime ? `Approved, sends at ${sendTime}` : 'Approved';
  const setError = useCallback((id: string, error: string | null) => setErrors((e) => { const n = { ...e }; if (error) n[id] = error; else delete n[id]; return n; }), []);

  /** One PATCH. Never throws; the busy state always clears. */
  const patch = useCallback(async (id: string, data: { messageBody?: string; imageUrl?: string; status?: 'approved' | 'rejected' }, quiet = false): Promise<Patched> => {
    kept.current.add(id);
    setBusy((b) => new Set(b).add(id));
    setError(id, null);
    try {
      const res = await updateBirthdayApproval(studioId, id, data, quiet);
      if (!res.ok) return { ok: false, error: res.error };
      const cur = latest.current.find((r) => r.id === id);
      // The API answers with the updated approval; if it ever does not, apply what was sent.
      const next: BirthdayApproval = res.approval ?? { ...(cur as BirthdayApproval), ...(data.messageBody !== undefined && { messageBody: data.messageBody }), ...(data.imageUrl !== undefined && { imageUrl: data.imageUrl || undefined }), ...(data.status && { status: data.status, decidedAt: new Date().toISOString() }) };
      setOver((o) => ({ ...o, [id]: next }));
      return { ok: true, row: next };
    } catch {
      return { ok: false, error: OFFLINE };
    } finally {
      kept.current.delete(id);
      setBusy((b) => { const n = new Set(b); n.delete(id); return n; });
    }
  }, [studioId, setError]);

  /** A reject whose Undo window is still open goes out now (the next decision, leaving the page). */
  const flushReject = useCallback(() => {
    const r = reject.current;
    if (!r) return;
    clearTimeout(r.timer);
    void r.commit();
  }, []);
  useEffect(() => () => flushReject(), [flushReject]);

  const fail = (row: BirthdayApproval, verb: string, error: string) => {
    setError(row.id, error);
    toast(`Couldn’t ${verb} ${displayName(row.leadName)}. ${error}`, 'error');
  };

  /** Resolves true when it was approved. */
  async function approve(row: BirthdayApproval): Promise<boolean> {
    flushReject();
    const r = await patch(row.id, { status: 'approved' });
    if (r.ok) toast(approvedText); else fail(row, 'approve', r.error);
    return r.ok;
  }

  function rejectRow(row: BirthdayApproval) {
    flushReject();
    kept.current.add(row.id);
    setError(row.id, null);
    setOver((o) => ({ ...o, [row.id]: { ...row, status: 'rejected' } })); // leaves Pending now; the request waits for the Undo window
    const commit = async () => {
      reject.current = null;
      setUndoOpen(false);
      const r = await patch(row.id, { status: 'rejected' });
      if (!r.ok) {
        setOver((o) => { const n = { ...o }; delete n[row.id]; return n; }); // back to what the server says: still pending
        fail(row, 'reject', r.error);
      }
    };
    reject.current = { id: row.id, timer: setTimeout(() => void commit(), UNDO_MS), commit };
    setUndoOpen(true);
  }

  function undoReject() {
    const r = reject.current;
    if (!r) return;
    clearTimeout(r.timer);
    reject.current = null;
    kept.current.delete(r.id);
    setOver((o) => { const n = { ...o }; delete n[r.id]; return n; });
    setUndoOpen(false);
  }

  /** Save (or Save and approve) from the edit sheet. Resolves with an error message to show in the sheet, or null when done. */
  async function save(row: BirthdayApproval, draft: Draft, andApprove: boolean): Promise<string | null> {
    flushReject();
    const r = await patch(row.id, { messageBody: draft.messageBody.trim(), imageUrl: draft.imageUrl, ...(andApprove && { status: 'approved' as const }) });
    if (!r.ok) return r.error;
    toast(andApprove ? approvedText : 'Saved');
    return null;
  }

  /** ponytail: one request after another (a Server Action queue anyway); a bulk endpoint would replace this loop. */
  async function approveAll(targets: BirthdayApproval[]) {
    if (bulk || targets.length === 0) return;
    flushReject();
    setBulk(true);
    const n = targets.length;
    const t = toast(`Approving 1 of ${n}…`, 'ok', true);
    let ok = 0, failed = 0;
    try {
      for (const [i, row] of targets.entries()) {
        t.update(`Approving ${i + 1} of ${n}…`);
        const r = await patch(row.id, { status: 'approved' }, true);
        if (r.ok) ok++; else { failed++; setError(row.id, r.error); }
      }
    } finally {
      t.dismiss();
      setBulk(false);
      router.refresh();
    }
    if (failed) toast(`Approved ${ok} of ${n}. ${failed} couldn’t be approved.`, 'error');
    else toast(sendTime ? `Approved ${ok}, sends at ${sendTime}` : `Approved ${ok}`);
  }

  return { rows, busy: (id: string) => bulk || busy.has(id), bulk, errors, undoOpen, approve, reject: rejectRow, undoReject, save, approveAll };
}
