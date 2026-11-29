'use client';

// Keeps "Thanks" for people who really sent the form. Without a recent send the address leads to the form instead, and ad
// tracking only ever counts a real send, once. The card stays hidden until that is known, so it never flashes up first.

import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { loadTagManager, trackingFor } from '@/lib/publicTracking';
import { sentKey } from '../leadRules';
import { countedKey, readProof } from './proof';

/** localStorage, or null when the browser blocks it (reading or writing). */
function usableStorage(): Storage | null {
  try {
    window.localStorage.setItem('thanks_probe', '1');
    window.localStorage.removeItem('thanks_probe');
    return window.localStorage;
  } catch {
    return null;
  }
}

export function ThanksGate({ studioSlug, campaignSlug, children }: { studioSlug: string; campaignSlug: string; children: ReactNode }) {
  const router = useRouter();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const storage = usableStorage();
    // Blocked storage means the form couldn't leave its proof either: show the page, but count nothing.
    if (!storage) return setShow(true);
    const sent = storage.getItem(sentKey(studioSlug, campaignSlug));
    const mark = countedKey(studioSlug, campaignSlug);
    const proof = readProof(sent, storage.getItem(mark), Date.now());
    if (!proof.show) return router.replace(`/l/${encodeURIComponent(studioSlug)}/${encodeURIComponent(campaignSlug)}`);
    setShow(true);
    const tracking = trackingFor(studioSlug);
    if (proof.count && tracking) {
      loadTagManager(tracking.gtmId);
      try { storage.setItem(mark, sent!); } catch { /* storage filled up: a refresh may count it again */ }
    }
  }, [studioSlug, campaignSlug, router]);

  return <div className={cn(show ? 'animate-[site-fade_.2s_ease-out_both] motion-reduce:animate-none' : 'invisible')}>{children}</div>;
}
