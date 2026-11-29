'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';

/** The menu stays; this replaces the content. */
export default function TrialPageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error('[Settings · Trial page]', error); }, [error]);
  return <ErrorState error={error} onRetry={reset} title="Trial page didn’t load" homeHref={`/admin/studios/${studioId}`} homeLabel="Back to business home" />;
}
