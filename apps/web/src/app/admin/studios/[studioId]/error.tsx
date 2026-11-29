'use client';

import { useEffect } from 'react';
import { useParams, usePathname } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';
import { NoAccess } from '@/components/ui/NoAccess';
import { sectionLabel } from '@/lib/businessNav';

export default function StudioError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const params = useParams();
  const pathname = usePathname();
  const studioId = params?.studioId as string | undefined;

  useEffect(() => {
    console.error('[Studio Error]', error);
  }, [error]);

  // A refused call (serverFetch throws "API <path>: 403"): say so in plain words. "/admin" sends the user to the first page
  // they can open, so the way out never leads back to another locked page. (A production build redacts server error
  // messages, so there the shell's own permission check in AppShell is what shows NoAccess.)
  if (/\b403\b/.test(error.message)) {
    return <NoAccess section={sectionLabel(pathname)} homeHref="/admin" details={[error.message, error.digest && `Error ID: ${error.digest}`].filter(Boolean).join('\n')} />;
  }

  // If the dashboard itself failed, "Back to business home" would reload the same broken page: offer only "Try again".
  const onDashboard = !!studioId && pathname.replace(/\/$/, '') === `/admin/studios/${studioId}`;
  return (
    <ErrorState
      error={error}
      onRetry={reset}
      homeHref={onDashboard ? undefined : studioId ? `/admin/studios/${studioId}` : '/admin'}
      homeLabel={studioId ? 'Back to business home' : 'Go to dashboard'}
    />
  );
}
