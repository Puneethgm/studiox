'use client';

import { useParams } from 'next/navigation';
import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoAccess } from '@/components/ui/NoAccess';

/** Billing failed to load: the menu stays, this replaces the content. A refused call (403) is "no access", not an error. */
export default function BillingError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error('[Settings → Billing]', error); }, [error]);
  if (/\b403\b/.test(error.message)) return <NoAccess section="Settings" homeHref="/admin" details={error.message} />;
  return <ErrorState error={error} onRetry={reset} title="Billing didn’t load" homeHref={`/admin/studios/${studioId}`} homeLabel="Back to business home" />;
}
