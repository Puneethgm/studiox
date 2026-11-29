import { Card } from '@/components/ui/Card';

// Grey blocks the size of the page: the summary line, four tiles, "Leads by business", the toolbar and ten rows.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading campaigns" className="animate-pulse space-y-4 pb-4">
      <div className="px-2 pt-6"><div className="h-6 w-72 max-w-full rounded-md bg-site-ink/[.07]" /></div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Card key={i} noPadding className="h-[116px] px-5 py-4">
            <div className="h-4 w-24 rounded bg-site-ink/[.07]" />
            <div className="mt-2.5 h-7 w-16 rounded-md bg-site-ink/[.08]" />
            <div className="mt-3 h-3.5 w-32 rounded bg-site-ink/[.05]" />
          </Card>
        ))}
      </div>
      <Card noPadding className="p-5">
        <div className="h-6 w-44 rounded-md bg-site-ink/[.07]" />
        <div className="mt-2 h-3.5 w-40 rounded bg-site-ink/[.05]" />
        <div className="mt-4 h-9 rounded-[10px] bg-site-ink/[.06]" />
        <div className="mt-2 h-8 w-2/3 rounded-md bg-site-ink/[.04]" />
      </Card>
      <Card noPadding>
        <div className="flex flex-wrap items-center gap-2.5 p-4">
          <div className="h-11 w-64 rounded-full bg-site-ink/[.06]" />
          <div className="ml-auto flex flex-wrap gap-2.5">
            <div className="h-11 w-44 rounded-xl bg-site-ink/[.06]" />
            <div className="h-11 w-40 rounded-xl bg-site-ink/[.06]" />
            <div className="h-11 w-60 rounded-xl bg-site-ink/[.06]" />
          </div>
        </div>
        <div className="border-t border-[var(--border-default)]">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="flex h-[60px] items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-0">
              <div className="h-3.5 w-48 rounded bg-site-ink/[.07]" />
              <div className="hidden h-3.5 w-32 rounded bg-site-ink/[.05] sm:block" />
              <div className="ml-auto h-5 w-16 rounded-full bg-site-ink/[.06]" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
