// Loading shapes that match the real blocks, used by loading.tsx and by each block while its data loads.
import { cn } from '@/lib/cn';
import { Card } from '@/components/ui/Card';

const Bar = ({ className }: { className: string }) => <span className={cn('block animate-pulse rounded-full bg-site-ink/[0.07] motion-reduce:animate-none', className)} />;

export function HeroSkeleton() {
  return (
    <Card noPadding className="rounded-[20px]">
      <div className="p-5" aria-hidden="true">
        <Bar className="h-4 w-44" />
        <Bar className="mt-3 h-8 w-[min(560px,100%)]" />
        <div className="mt-4 grid gap-3.5 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex h-[94px] items-center gap-4 rounded-[14px] border border-[var(--border-default)] px-4">
              <Bar className="h-[52px] w-[52px] shrink-0 !rounded-[12px]" />
              <span className="flex-1 space-y-2"><Bar className="h-6 w-10" /><Bar className="h-3.5 w-32" /><Bar className="h-3 w-40 max-w-full" /></span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

export function JourneySkeleton() {
  return (
    <section className="site-shadow-block rounded-[24px] bg-white px-[21px] pb-4 pt-5" aria-hidden="true">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><Bar className="h-7 w-56" /><Bar className="mt-3 h-8 w-[420px] max-w-[70vw]" /></div>
        <div className="flex flex-wrap gap-2">{[0, 1, 2].map((i) => <Bar key={i} className="h-7 w-36" />)}</div>
      </div>
      <div className="mt-5 flex h-[136px] items-start pt-[22px]"><Bar className="h-1 w-full" /></div>
      <Bar className="ml-auto h-3.5 w-28" />
    </section>
  );
}

export function ChartSkeleton() {
  return (
    <Card noPadding className="h-full">
      <div className="p-5" aria-hidden="true">
        <Bar className="h-6 w-32" />
        <Bar className="mt-5 h-[222px] w-full !rounded-[12px]" />
      </div>
    </Card>
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <Card noPadding className="h-full">
      <div className="p-5" aria-hidden="true">
        <Bar className="h-6 w-36" />
        <div className="mt-3">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex h-[47px] items-center gap-3 border-t border-[var(--border-default)]">
              <Bar className="h-8 w-8 shrink-0 !rounded-[8px]" /><Bar className="h-3.5 flex-1" /><Bar className="h-5 w-24" /><Bar className="h-3.5 w-14" />
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

/** Daily leads two thirds, Recent leads one third (never under 436px, so its rows keep full names); stacked below 1280px. */
export const BOTTOM_ROW = 'grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(436px,1fr)]';

export function DashboardSkeleton() {
  return (
    <div className="space-y-5 pb-2" role="status" aria-label="Loading the dashboard">
      <HeroSkeleton />
      <JourneySkeleton />
      <div className={BOTTOM_ROW}><ChartSkeleton /><ListSkeleton /></div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><ListSkeleton rows={4} /><ListSkeleton rows={4} /></div>
    </div>
  );
}
