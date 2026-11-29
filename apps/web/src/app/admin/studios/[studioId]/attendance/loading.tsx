import { Card } from '@/components/ui/Card';

// The subtitle, the stats card and the table card (toolbar and ten 52px rows), laid out like the page.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading attendance" className="animate-pulse space-y-4 pb-4">
      <div className="px-2 pt-5"><div className="h-5 w-[560px] max-w-full rounded-md bg-site-ink/[.07]" /></div>
      <Card>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="space-y-3"><div className="h-4 w-32 rounded bg-site-ink/[.07]" /><div className="h-6 w-16 rounded bg-site-ink/[.07]" /><div className="h-4 w-56 max-w-full rounded bg-site-ink/[.05]" /></div>
          ))}
        </div>
      </Card>
      <Card noPadding>
        <div className="flex flex-wrap items-center gap-2.5 p-4">
          <div className="h-11 w-[172px] rounded-xl bg-site-ink/[.06] max-sm:w-full" />
          <div className="flex w-full flex-wrap gap-2.5 sm:ml-auto sm:w-auto">
            <div className="h-11 w-full rounded-xl bg-site-ink/[.06] sm:w-[280px]" />
            <div className="h-11 w-full rounded-full bg-site-ink/[.06] sm:w-[132px]" />
          </div>
        </div>
        <div className="border-t border-[var(--border-default)]">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="flex h-[52px] items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-0">
              <div className="h-7 w-7 rounded-lg bg-site-ink/[.07]" />
              <div className="h-4 w-40 rounded bg-site-ink/[.07]" />
              <div className="hidden h-4 w-44 rounded bg-site-ink/[.05] xl:block" />
              <div className="ml-auto h-5 w-20 rounded-full bg-site-ink/[.06]" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
