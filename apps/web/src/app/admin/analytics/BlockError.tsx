'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { AlertCircle, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';

/** Shown in place of one block when its data failed to load; the rest of the page still renders. */
export function BlockError({ what, className = '', compact }: { what: string; className?: string; compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const retry = () => start(() => router.refresh());
  // `compact`: for a small tile inside a card, so it has no card of its own.
  if (compact) {
    return (
      <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 ${className}`}>
        <p className="text-[15px] leading-5 text-site-ink2">Couldn&apos;t load {what}.</p>
        <Button variant="secondary" size="sm" onClick={retry} loading={pending} leftIcon={<RotateCw className="h-3.5 w-3.5" />}>Try again</Button>
      </div>
    );
  }
  return (
    <div role="alert" className={`site-shadow-block flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-[22px] bg-white p-6 text-center ${className}`}>
      <AlertCircle className="h-9 w-9 text-red-600" aria-hidden="true" />
      <p className="text-[15px] text-site-ink2">Couldn&apos;t load {what}.</p>
      <Button variant="secondary" onClick={retry} loading={pending} leftIcon={<RotateCw className="h-4 w-4" />}>
        Try again
      </Button>
    </div>
  );
}
