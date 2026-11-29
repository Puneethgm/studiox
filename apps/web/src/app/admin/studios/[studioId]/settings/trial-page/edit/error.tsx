'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';

export default function TrialPageBuilderError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error('[Settings · Trial page builder]', error); }, [error]);
  return <ErrorState error={error} onRetry={reset} title="Trial page didn’t load" homeHref={`/admin/studios/${studioId}/settings/trial-page`} homeLabel="Back to Settings" />;
}
