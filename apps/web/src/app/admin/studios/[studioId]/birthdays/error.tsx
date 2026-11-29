'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoAccess } from '@/components/ui/NoAccess';

// A read of the business or the page itself failing. The queue and the calendar have their own "couldn't load" state inside the page
// (a failed list is never an empty one); this catches what reaches the boundary. A 403 is the staff "no access" state.
export default function BirthdaysError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error('[Birthdays]', error); }, [error]);

  if (/\b403\b/.test(error.message)) return <NoAccess section="Birthdays" homeHref="/admin" details={error.message} />;
  return <ErrorState error={error} onRetry={reset} title="Couldn’t load birthdays" homeHref={studioId ? `/admin/studios/${studioId}` : undefined} homeLabel="Back to business home" />;
}
