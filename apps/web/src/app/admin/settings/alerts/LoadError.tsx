'use client';

import { useRouter } from 'next/navigation';
import { ErrorState } from '@/components/ui/ErrorState';

/** One block of the page failed to load: the shared compact error with "Try again" (re-runs the server page). */
export function LoadError({ title, message }: { title: string; message: string }) {
  const router = useRouter();
  return <ErrorState compact title={title} error={new Error(message)} onRetry={() => router.refresh()} />;
}
