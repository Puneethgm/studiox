'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { todayYmd } from '@/lib/datetime';
import { spendOf, type Spend } from './logic';

/**
 * Today's AI spend in the viewer's own time zone, from the same call the LLM monitor's gauge makes.
 * `undefined` while it loads, `null` when it can't be known (the meter and its caption are then left out).
 */
export function useTodaySpend(query: string): Spend | null | undefined {
  const [spend, setSpend] = useState<Spend | null>();
  useEffect(() => {
    let live = true;
    const day = todayYmd();
    api<unknown>(`/api/v1/admin/llm-stats?from=${day}&to=${day}${query}`).then(
      (reply) => { if (live) setSpend(spendOf(reply, day)); },
      () => { if (live) setSpend(null); },
    );
    return () => { live = false; };
  }, [query]);
  return spend;
}
