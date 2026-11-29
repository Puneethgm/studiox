'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { setLeaveGuard } from '@/lib/leaveGuard';

export const askToDiscard = () => confirmDialog({
  title: 'Discard this campaign?',
  message: 'You’ve started filling this in. If you leave now, it won’t be saved.',
  confirmLabel: 'Discard', cancelLabel: 'Keep editing', plain: true,
});

/**
 * While `active`: the browser's own prompt on reload or tab close (`beforeunload`), and the discard dialog for any in-app link (sidebar,
 * breadcrumb, account menu) and for ⌘K. The browser's Back button isn't covered: the App Router gives no reliable way to stop it.
 */
export function useDiscardGuard(active: boolean) {
  const router = useRouter();
  const ask = useCallback(() => askToDiscard(), []);
  useEffect(() => {
    if (!active) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation(); // before Next's <Link> handler sees it
      void ask().then((ok) => { if (ok) router.push(url.pathname + url.search + url.hash); });
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    const release = setLeaveGuard(ask);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); release(); };
  }, [active, ask, router]);
}
