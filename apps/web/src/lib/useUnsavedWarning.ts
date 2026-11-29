'use client';

import { useEffect } from 'react';

/**
 * While `dirty`, warn before the page is left: the browser's own prompt on reload / close, and a confirm on any
 * in-app link to another page. (Same behaviour as the Add business wizard.)
 */
export function useUnsavedWarning(dirty: boolean, message = 'Leave without saving? Your changes will be lost.') {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank') return;
      const url = new URL(a.href, location.href);
      // Same page (e.g. a tab link that only changes ?status=) keeps the component mounted, so nothing is lost.
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      if (!window.confirm(message)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty, message]);
}
