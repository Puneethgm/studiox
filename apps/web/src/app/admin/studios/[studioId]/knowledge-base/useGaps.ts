'use client';

// The open "questions to answer", shared by the tab's count and its list: loaded by the page, refreshed every 15 seconds on every tab
// (merged, so an answer being typed is never reset), and changed by answering or dismissing.
//  - Answering saves any unsaved edits first, adds the answer, then reloads the knowledge base (the server appends the answer to the
//    instructions), so the next autosave can't overwrite it.
//  - Dismissing is immediate on screen with an Undo; the request is sent when the Undo window ends (the API has no "reopen").

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/components/ui/toast';
import { dismissKnowledgeGap, listKnowledgeGaps, resolveKnowledgeGap, type KnowledgeGap } from './actions';
import { friendlyError } from './logic';

export const UNDO_MS = 6000;
const POLL_MS = 15000;
type Pending = { gap: KnowledgeGap; index: number; timer: ReturnType<typeof setTimeout> };

const insertAt = (list: KnowledgeGap[], index: number, gap: KnowledgeGap) => { const c = [...list]; c.splice(Math.min(index, c.length), 0, gap); return c; };

export function useGaps(studioId: string, initial: KnowledgeGap[] | null, hooks: { before: () => Promise<boolean>; after: () => Promise<void> }) {
  const [gaps, setGaps] = useState<KnowledgeGap[] | null>(initial);
  const [error, setError] = useState<string | null>(initial ? null : 'Couldn’t load your questions.');
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [undo, setUndo] = useState(false);
  const hasData = useRef(initial !== null);
  const gone = useRef(new Set<string>()); // answered or dismissed here: never listed again, even by a refresh that started before
  const pending = useRef<Pending | null>(null);
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const r = await listKnowledgeGaps(studioId, 'open');
      if (!r.ok) throw new Error(r.error);
      if (!alive.current) return;
      hasData.current = true;
      setGaps((r.gaps ?? []).filter((g) => !gone.current.has(g.id) && g.id !== pending.current?.gap.id));
      setError(null);
      setRefreshFailed(false);
    } catch (e) {
      if (!alive.current) return;
      if (hasData.current) setRefreshFailed(true); else setError(friendlyError(e, 'Couldn’t load your questions.'));
    }
  }, [studioId]);

  useEffect(() => {
    alive.current = true;
    const id = setInterval(() => {
      // Wait while the tab is hidden or a dialog / sheet / menu is open.
      if (document.hidden || document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]')) return;
      void reload();
    }, POLL_MS);
    return () => {
      alive.current = false;
      clearInterval(id);
      const p = pending.current; // leaving the page inside the Undo window: send the dismissal now
      if (p) { clearTimeout(p.timer); pending.current = null; void dismissKnowledgeGap(studioId, p.gap.id); }
    };
  }, [reload, studioId]);

  async function commit(p: Pending) {
    const r = await dismissKnowledgeGap(studioId, p.gap.id).catch((e: unknown) => ({ ok: false, error: friendlyError(e) }));
    if (r.ok) { gone.current.add(p.gap.id); return; }
    if (alive.current) setGaps((cur) => (cur && !cur.some((g) => g.id === p.gap.id) ? insertAt(cur, p.index, p.gap) : cur));
    toast('Couldn’t dismiss that question. It’s back in the list.', 'error');
  }

  function dismiss(gap: KnowledgeGap) {
    if (pending.current) { clearTimeout(pending.current.timer); void commit(pending.current); pending.current = null; } // a second dismissal sends the first now
    const index = Math.max(0, gaps?.findIndex((g) => g.id === gap.id) ?? 0);
    const p = { gap, index } as Pending;
    p.timer = setTimeout(() => { pending.current = null; setUndo(false); void commit(p); }, UNDO_MS);
    pending.current = p;
    setGaps((cur) => (cur ? cur.filter((g) => g.id !== gap.id) : cur));
    setUndo(true);
  }

  function undoDismiss() {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    setUndo(false);
    setGaps((cur) => (cur && !cur.some((g) => g.id === p.gap.id) ? insertAt(cur, p.index, p.gap) : cur));
  }

  /** Resolves to an error message to show under the answer box, or null when it worked. Never throws. */
  async function answer(gap: KnowledgeGap, text: string): Promise<string | null> {
    try {
      if (!(await hooksRef.current.before())) return 'Your latest edits aren’t saved yet. Fix that first, then add the answer.';
      const r = await resolveKnowledgeGap(studioId, gap.id, text);
      if (!r.ok) return friendlyError(r.error);
      gone.current.add(gap.id);
      setGaps((cur) => (cur ? cur.filter((g) => g.id !== gap.id) : cur));
      await hooksRef.current.after();
      return null;
    } catch (e) {
      return friendlyError(e);
    }
  }

  return { gaps, error, refreshFailed, reload, dismiss, undo, undoDismiss, answer };
}
