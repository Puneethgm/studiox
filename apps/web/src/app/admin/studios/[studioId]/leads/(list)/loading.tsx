import { Card } from '@/components/ui/Card';

// The summary line, the tabs, the filter row and ten table rows, in the same card as the page. It covers the list only: the
// lead's own page (leads/[id]) sits outside this route group.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading leads" className="animate-pulse space-y-4 pb-4">
      <div className="px-2 pt-6"><div className="h-5 w-24 rounded-md bg-site-ink/[.07]" /></div>
      <Card noPadding>
        <div className="space-y-3 p-4">
          <div className="h-11 w-[600px] max-w-full rounded-full bg-site-ink/[.06]" />
          <div className="flex flex-wrap gap-2.5">
            {[156, 136, 120, 128, 168].map((w, i) => <div key={i} className="h-11 max-w-full rounded-xl bg-site-ink/[.06]" style={{ width: w }} />)}
            <div className="h-11 w-full rounded-xl bg-site-ink/[.06] sm:ml-auto sm:w-[280px]" />
          </div>
        </div>
        <div className="border-t border-[var(--border-default)]">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="flex h-[60px] items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-0">
              <div className="h-4 w-4 rounded bg-site-ink/[.07]" />
              <div className="h-7 w-7 rounded-lg bg-site-ink/[.07]" />
              <div className="h-4 w-40 rounded bg-site-ink/[.07]" />
              <div className="hidden h-4 w-44 rounded bg-site-ink/[.05] xl:block" />
              <div className="ml-auto h-6 w-20 rounded-full bg-site-ink/[.06]" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
