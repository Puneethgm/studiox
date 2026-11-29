'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/ErrorState';

/** Error boundary body for every settings section: the menu stays, this card replaces the content. */
export default function SettingsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('[Settings]', error); }, [error]);
  return <ErrorState error={error} onRetry={reset} homeHref="/admin/studios" homeLabel="Back to businesses" />;
}
