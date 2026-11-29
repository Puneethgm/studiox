'use client';

import { useRouter, useParams } from 'next/navigation';
import { startTransition, useEffect } from 'react';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoAccess } from '@/components/ui/NoAccess';

// A failed read on the Trees or Follow-ups tab (the tabs above stay). A refused read is the staff "no access" state; anything else
// says what didn't load and offers "Try again", with the raw message under "Details" for support.
export default function DecisionTreesError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error('[Decision trees]', error); }, [error]);

  if (/\b403\b/.test(error.message)) return <NoAccess section="Decision trees" homeHref="/admin" details={error.message} />;
  return (
    <ErrorState
      error={error}
      // A server read has to be asked for again, then the boundary cleared.
      onRetry={() => startTransition(() => { router.refresh(); reset(); })}
      title="Couldn’t load this page"
      homeHref={studioId ? `/admin/studios/${studioId}` : undefined}
      homeLabel="Back to business home"
    />
  );
}
