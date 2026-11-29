'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { inboxQuery, parseInboxParams } from './logic';
import type { InboxParams } from './model';

/**
 * The inbox's view, read from the address as it changes (so a link to `?view=escalated` works while you're already here).
 * Writing uses the History API: Next keeps useSearchParams in step without re-running the server page. A change of tab is a
 * new history entry, so Back and Forward move between tabs; filters, search and the open chat only rewrite the current one.
 */
export function useInboxParams() {
  const search = useSearchParams();
  const pathname = usePathname();
  const params = useMemo(() => parseInboxParams((k) => search.get(k)), [search]);
  const setParams = useCallback((patch: Partial<InboxParams>) => {
    const now = new URLSearchParams(window.location.search);
    const was = parseInboxParams((k) => now.get(k));
    const query = new URLSearchParams(inboxQuery({ ...was, ...patch }));
    const demo = now.get('demo'); // demo mode's state switch survives filter changes
    if (demo) query.set('demo', demo);
    const to = query.size ? `${pathname}?${query}` : pathname;
    if (patch.tab && patch.tab !== was.tab) window.history.pushState(null, '', to);
    else window.history.replaceState(null, '', to);
  }, [pathname]);
  return [params, setParams] as const;
}
