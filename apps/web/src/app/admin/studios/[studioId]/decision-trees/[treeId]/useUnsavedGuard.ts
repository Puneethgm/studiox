'use client';

// While the step form holds edits: the browser's own prompt on reload or close, and "Discard your changes?" for the sidebar, the
// breadcrumb and every other in-app link, for ⌘K, and for the browser's Back button.
// Back can't be cancelled, so while there are edits one extra history entry (same address) sits on top: Back lands underneath it, on
// this same page with the form as it was, and the question is asked there. When the edits are gone the extra entry is taken off.
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { setLeaveGuard } from '@/lib/leaveGuard';

// Asked on the next tick: a dialog opened while a key is still being handled would receive that same Escape (or the Enter that chose
// something in ⌘K) and answer itself before it was ever seen.
export const askToDiscard = () => new Promise<void>((next) => { setTimeout(next); }).then(() => confirmDialog({
  title: 'Discard your changes?', message: 'Your edits to this step won’t be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', plain: true,
}));

const MARK = '__stepGuard';
const addEntry = () => { if (!window.history.state?.[MARK]) window.history.pushState({ ...window.history.state, [MARK]: true }, ''); };

export function useUnsavedGuard(dirty: boolean) {
  const router = useRouter();
  const removal = useRef<number | undefined>(undefined);
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    window.clearTimeout(removal.current);
    leaving.current = false;
    addEntry();
    const here = window.location.pathname;
    let asking = false;
    const ask = async () => { asking = true; try { return await askToDiscard(); } finally { asking = false; } };

    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === here) return;
      e.preventDefault();
      e.stopPropagation(); // before Next's <Link> handler sees it
      void ask().then((ok) => {
        if (!ok) return;
        leaving.current = true;
        // Replace the extra entry, so Back from the next page comes straight here.
        router.replace(url.pathname + url.search + url.hash);
      });
    };
    const onPop = (e: PopStateEvent) => {
      if (e.state?.[MARK] || window.location.pathname !== here || asking) return;
      void ask().then((ok) => {
        if (ok) { leaving.current = true; window.history.back(); } else addEntry();
      });
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('popstate', onPop);
    document.addEventListener('click', onClick, true);
    const release = setLeaveGuard(ask);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('click', onClick, true);
      release();
      // Saved or dropped: take the extra entry off again. (Waits a tick: the effect may simply be running again.)
      removal.current = window.setTimeout(() => { if (!leaving.current && window.history.state?.[MARK]) window.history.back(); }, 0);
    };
  }, [dirty, router]);

  /** Call before leaving on purpose (after a delete), so the guard doesn't step back underneath the new page. */
  return useCallback(() => { leaving.current = true; window.clearTimeout(removal.current); }, []);
}
