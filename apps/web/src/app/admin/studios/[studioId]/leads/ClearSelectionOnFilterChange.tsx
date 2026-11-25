'use client';

import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLeadSelection } from './LeadSelectionContext';

// Row selection lives in a context above the (server-rendered) leads list,
// so it survives a filter/search/page change even though the rows it was
// tracking are no longer the ones on screen — the bulk-action bar then
// shows a count that doesn't match any checked box visible in the table.
// Clearing it whenever the URL's filters change keeps it scoped to "what's
// currently shown", not "what's ever been shown".
export function ClearSelectionOnFilterChange() {
  const searchParams = useSearchParams();
  const { clear } = useLeadSelection();
  const paramsKey = searchParams.toString();
  const prevKey = useRef(paramsKey);

  useEffect(() => {
    if (prevKey.current !== paramsKey) {
      prevKey.current = paramsKey;
      clear();
    }
  }, [paramsKey, clear]);

  return null;
}
