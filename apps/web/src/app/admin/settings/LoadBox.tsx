'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';

/** One block failed to load: a rose box with one line and "Retry", which re-runs the server page and spins until it's back. */
export function LoadBox({ message }: { message: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-site-blush/60 px-4 py-3 dark:bg-rose-500/10">
      <p className="text-[14px] font-medium text-rose-800 dark:text-rose-200">{message}</p>
      <Button size="sm" variant="secondary" loading={pending} onClick={() => start(() => router.refresh())} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>Retry</Button>
    </div>
  );
}
