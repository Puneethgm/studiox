import { Card } from '@/components/ui/Card';

// The subtitle, the summary line, the toolbar and ten table rows, in the same card as the page.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading campaigns" className="animate-pulse space-y-6 pb-4">
      <div className="space-y-2 px-2 pt-6">
        <div className="h-4 w-80 max-w-full rounded-md bg-site-ink/[.05]" />
        <div className="h-5 w-96 max-w-full rounded-md bg-site-ink/[.07]" />
      </div>
      <Card noPadding>
        <div className="flex flex-wrap items-center gap-2.5 p-4">
          <div className="h-11 w-64 rounded-full bg-site-ink/[.06]" />
          <div className="ml-auto flex flex-wrap gap-2.5">
            <div className="h-11 w-44 rounded-xl bg-site-ink/[.06]" />
            <div className="h-11 w-60 rounded-xl bg-site-ink/[.06]" />
          </div>
        </div>
        <div className="border-t border-[var(--border-default)]">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="flex h-[60px] items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-0">
              <div className="space-y-1.5">
                <div className="h-4 w-48 rounded bg-site-ink/[.07]" />
                <div className="h-3 w-28 rounded bg-site-ink/[.05]" />
              </div>
              <div className="ml-auto hidden h-3.5 w-24 rounded bg-site-ink/[.05] sm:block" />
              <div className="h-6 w-16 rounded-full bg-site-ink/[.06]" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
