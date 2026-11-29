import Link from 'next/link';
import { Lock } from 'lucide-react';
import { buttonClass } from './Button';

/**
 * "You don't have access to {Section}": the one state every business page shows when a staff member opens something
 * their role doesn't include (spec 37). Plain language, no raw 403; technical detail stays under "Details".
 * `homeHref` must be a page the user can open, not a dashboard that may be locked too.
 */
export function NoAccess({ section, homeHref, details }: { section: string; homeHref?: string; details?: string }) {
  return (
    <div role="alert" className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-[14px] bg-site-sand text-site-ink2">
        <Lock className="h-5 w-5" />
      </span>
      <h2 className="mt-5 font-display text-[22px] font-normal leading-tight tracking-[-0.01em] text-zinc-900 dark:text-white">
        You don’t have access to {section}
      </h2>
      <p className="mt-2 text-[14px] leading-5 text-zinc-500 dark:text-zinc-400">Ask your business admin to give you access.</p>
      {homeHref && (
        <Link href={homeHref} className={buttonClass('secondary', 'md', 'mt-6')}>Back to business home</Link>
      )}
      {details && (
        <details className="mt-6 max-w-md text-left text-xs text-zinc-500">
          <summary className="cursor-pointer select-none text-center text-zinc-400 hover:text-zinc-600">Details</summary>
          <p className="mt-2 break-words rounded-xl bg-zinc-100 px-3 py-2 font-mono text-[12px] text-zinc-600 dark:bg-white/5 dark:text-zinc-400">{details}</p>
        </details>
      )}
    </div>
  );
}
