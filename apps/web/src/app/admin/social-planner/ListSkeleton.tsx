import { cn } from '@/lib/cn';

/** Placeholder rows with two group labels (the list's shape), for loading.tsx and the moment before the browser clock is known. */
export function ListSkeleton({ className }: { className?: string }) {
  const group = (rows: number) => (
    <>
      <div className="px-4 pb-1 pt-4"><div className="h-4 w-40 rounded bg-site-ink/[.07]" /></div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-[60px] items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-0">
          <div className="h-4 w-12 rounded bg-site-ink/[.07]" />
          <div className="h-5 w-5 rounded bg-site-ink/[.07]" />
          <div className="h-4 w-44 rounded bg-site-ink/[.06]" />
          <div className="hidden h-4 w-64 rounded bg-site-ink/[.05] md:block" />
          <div className="ml-auto h-6 w-20 rounded-full bg-site-ink/[.06]" />
        </div>
      ))}
    </>
  );
  return <div className={cn('animate-pulse', className)} aria-hidden="true">{group(3)}{group(2)}</div>;
}
