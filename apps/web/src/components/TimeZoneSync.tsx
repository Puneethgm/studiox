'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { TZ_COOKIE, todayYmd } from '@/lib/datetime';

/** Saves the visitor's zone, and re-renders once if the server worked out a different date from theirs (a first visit near midnight). */
export function TimeZoneSync({ serverDay }: { serverDay: string }) {
  const router = useRouter();
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone) document.cookie = `${TZ_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
    if (todayYmd() !== serverDay) router.refresh();
  }, [serverDay, router]);
  return null;
}
