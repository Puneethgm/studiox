'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';

/** The menu stays; this replaces the content. */
export default function OpeningHoursError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error('[Settings · Opening hours]', error); }, [error]);
  return <ErrorState error={error} onRetry={reset} title="Opening hours didn’t load" homeHref={`/admin/studios/${studioId}`} homeLabel="Back to business home" />;
}
