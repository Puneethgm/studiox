'use client';

import { useParams } from 'next/navigation';
import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoAccess } from '@/components/ui/NoAccess';

/** General couldn't load: the menu stays, this replaces the cards. A refused call (403) reads as "no access", like the rest of the business. */
export default function GeneralError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const studioId = useParams<{ studioId: string }>()?.studioId;
  useEffect(() => { console.error('[Settings · General]', error); }, [error]);
  if (/\b403\b/.test(error.message)) return <NoAccess section="Settings" homeHref="/admin" details={error.message} />;
  return <ErrorState error={error} onRetry={reset} title="General settings didn’t load" homeHref={studioId ? `/admin/studios/${studioId}` : '/admin'} homeLabel="Back to business home" />;
}
