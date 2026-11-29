'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoAccess } from '@/components/ui/NoAccess';

// A failed read of the team (or a refused one) on this page. A 403 is the staff "no access" state; anything else says what didn't load
// and offers "Try again", with the raw message under "Details" for support.
export default function TeamError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error('[Team]', error); }, [error]);

  if (/\b403\b/.test(error.message)) return <NoAccess section="Team" homeHref="/admin" details={error.message} />;
  return <ErrorState error={error} onRetry={reset} title="Couldn’t load the team" homeHref={studioId ? `/admin/studios/${studioId}` : undefined} homeLabel="Back to business home" />;
}
