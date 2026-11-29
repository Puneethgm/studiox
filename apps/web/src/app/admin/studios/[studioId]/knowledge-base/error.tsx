'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoAccess } from '@/components/ui/NoAccess';

// A failed read of the business (or a refused one) on this page. A 403 is the staff "no access" state; anything else says what didn't
// load and offers "Try again", with the raw message under "Details" for support.
export default function KnowledgeBaseError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error('[Knowledge base]', error); }, [error]);

  if (/\b403\b/.test(error.message)) return <NoAccess section="Knowledge base" homeHref="/admin" details={error.message} />;
  return <ErrorState error={error} onRetry={reset} title="Couldn’t load the knowledge base" homeHref={studioId ? `/admin/studios/${studioId}` : undefined} homeLabel="Back to business home" />;
}
