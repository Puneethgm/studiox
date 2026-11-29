import { TrialPageSkeleton } from './TrialPageClient';

/** Skeleton shaped like the section: title, the Trial page card and the Page media card. */
export default function TrialPageLoading() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  return (
    <div>
      <div className="mb-4 space-y-2" aria-hidden="true">
        <div className={`${bar} h-7 w-36`} />
        <div className={`${bar} h-4 w-96 max-w-full`} />
      </div>
      <TrialPageSkeleton />
    </div>
  );
}
