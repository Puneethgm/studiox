'use client';

import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

/**
 * Friendly full-page error state (design system: bare red state icon, serif title, ink pill actions).
 * Users see plain language; the raw technical message stays available under "Details" for support.
 */
export function ErrorState({
  error,
  onRetry,
  homeHref,
  homeLabel = 'Go to dashboard',
  compact = false,
  title = 'This page didn’t load',
}: {
  error: Error & { digest?: string };
  onRetry: () => void;
  homeHref?: string;
  homeLabel?: string;
  /** For one block of a page (not the whole page): shorter, smaller, "Try again" only. */
  compact?: boolean;
  title?: string;
}) {
  if (compact) {
    return (
      <div role="alert" className="flex min-h-[160px] flex-col items-center justify-center px-4 py-6 text-center">
        <AlertTriangle className="h-7 w-7 text-red-600 dark:text-red-400" aria-hidden="true" />
        <h3 className="mt-3 font-display text-[22px] font-normal leading-tight tracking-[-0.01em] text-zinc-900 dark:text-white">{title}</h3>
        <p className="mt-1 max-w-xs text-[14px] leading-5 text-zinc-500 dark:text-zinc-400">Try again, and if it keeps happening, contact support.</p>
        <Button size="sm" variant="secondary" className="mt-3" onClick={onRetry} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>Try again</Button>
        {error.message && (
          <details className="mt-3 max-w-xs text-left text-xs text-zinc-500">
            <summary className="cursor-pointer select-none text-center text-zinc-400 hover:text-zinc-600">Details</summary>
            <p className="mt-2 break-words rounded-xl bg-zinc-100 px-3 py-2 font-mono text-[12px] text-zinc-600 dark:bg-white/5 dark:text-zinc-400">{error.message}</p>
          </details>
        )}
      </div>
    );
  }
  return (
    <div role="alert" className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <AlertTriangle className="h-9 w-9 text-red-600 dark:text-red-400" aria-hidden="true" />
      <h2 className="mt-5 font-display text-[28px] font-normal leading-tight tracking-[-0.02em] text-zinc-900 dark:text-white">
        {title}
      </h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
        Something went wrong while loading it. Try again, and if it keeps happening, contact support with the details below.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={onRetry} leftIcon={<RefreshCw className="h-4 w-4" />}>Try again</Button>
        {homeHref && (
          <Link href={homeHref}>
            <Button variant="secondary">{homeLabel}</Button>
          </Link>
        )}
      </div>
      {(error.message || error.digest) && (
        <details className="mt-6 max-w-md text-left text-xs text-zinc-500">
          <summary className="cursor-pointer select-none text-center text-zinc-400 hover:text-zinc-600">Details</summary>
          <p className="mt-2 break-words rounded-xl bg-zinc-100 px-3 py-2 font-mono text-[12px] text-zinc-600 dark:bg-white/5 dark:text-zinc-400">
            {error.message}
            {error.digest && <><br />Error ID: {error.digest}</>}
          </p>
        </details>
      )}
    </div>
  );
}
