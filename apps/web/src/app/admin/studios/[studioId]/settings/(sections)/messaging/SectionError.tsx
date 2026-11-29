'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';

/** Error boundary body for a business settings section: the menu stays, this replaces the content. */
export function SectionError({ title, error, reset }: { title: string; error: Error & { digest?: string }; reset: () => void }) {
  const { studioId } = useParams<{ studioId: string }>();
  useEffect(() => { console.error(`[Settings] ${title}`, error); }, [title, error]);
  return <ErrorState title={title} error={error} onRetry={reset} homeHref={`/admin/studios/${studioId}`} homeLabel="Back to business home" />;
}
