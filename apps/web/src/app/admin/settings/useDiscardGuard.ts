'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { setLeaveGuard } from '@/lib/leaveGuard';

// Asked on the next tick: a dialog opened while a key is still being handled would receive that same Escape (or the Enter that
// chose something in ⌘K) and answer itself before it was ever seen.
const askToDiscard = () => new Promise<void>((next) => { setTimeout(next); }).then(() => confirmDialog({
  title: 'Discard your changes?', message: 'You haven’t saved them. If you leave now, they’ll be lost.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', plain: true,
}));

/**
 * While `dirty`: the browser's own prompt on reload or tab close (`beforeunload`), and "Discard your changes?" for every in-app link
 * (the settings rail, the sidebar, "LLM monitor") and for ⌘K. A link that stays on this page (the alert filters) isn't asked about.
 * The browser's Back button isn't covered: the App Router gives no reliable way to stop it (same as screens 19 and 22).
 */
export function useDiscardGuard(dirty: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation(); // before Next's <Link> handler sees it
      void askToDiscard().then((ok) => { if (ok) router.push(url.pathname + url.search + url.hash); });
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    const release = setLeaveGuard(askToDiscard);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); release(); };
  }, [dirty, router]);
}
