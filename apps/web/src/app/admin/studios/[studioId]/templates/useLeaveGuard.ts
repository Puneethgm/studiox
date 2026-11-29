'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

/** The one "Discard changes?" question: when switching messages, following a link away, or resetting a message you are editing. */
export const confirmDiscard = (message = 'Your changes to this message haven’t been saved. If you leave, they will be lost.') =>
  confirmDialog({ title: 'Discard changes?', message, confirmLabel: 'Discard', cancelLabel: 'Keep editing' });

/**
 * While `dirty`: the browser's own prompt on reload, tab close or typing another address (`beforeunload`), and "Discard changes?" on
 * any link in the page that goes to another page (the sidebar, the Inbox and Birthdays links, the account menu's links). A link that only
 * changes `?m=` stays on this page and is not asked about: the list asks for itself. Not covered: the browser's back button and ⌘K, which
 * navigate without a click on a link (there is no reliable way to stop those in the App Router).
 * The shared `useUnsavedWarning` asks with the browser's `window.confirm`; this screen's rule is the in-app dialog, hence this hook.
 */
export function useLeaveGuard(dirty: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return; // another site: beforeunload asks; same page: nothing is lost
      e.preventDefault();
      e.stopPropagation(); // before Next's <Link> handler sees it
      void confirmDiscard().then((ok) => { if (ok) router.push(url.pathname + url.search + url.hash); });
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty, router]);
}
