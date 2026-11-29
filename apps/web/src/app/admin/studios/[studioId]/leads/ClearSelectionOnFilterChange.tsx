'use client';

import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLeadSelection } from './LeadSelectionContext';

// The selection lives above the (server-rendered) list, so it survives paging, sorting and the 5-second refresh. A change to
// the filters (search, status, campaign, source, tag, period…) is different: the ticked leads on other pages may no longer
// match, and the bulk bar would count rows nobody can see, so it starts again. Only `page` and `sort` are ignored.
export function ClearSelectionOnFilterChange() {
  const params = new URLSearchParams(useSearchParams().toString());
  params.delete('page'); params.delete('sort');
  const key = params.toString();
  const prev = useRef(key);
  const { clear } = useLeadSelection();

  useEffect(() => {
    if (prev.current !== key) { prev.current = key; clear(); }
  }, [key, clear]);

  return null;
}
