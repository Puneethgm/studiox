import { Card } from '@/components/ui/Card';

// Grey blocks the size of the page: the summary line, the three overview cards, the filters and ten table rows.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading leads" className="animate-pulse space-y-4 pb-4">
      <div className="px-2 pt-6"><div className="h-6 w-72 max-w-full rounded-md bg-site-ink/[.07]" /></div>
      <div className="grid gap-4 lg:grid-cols-2 min-[1480px]:grid-cols-[minmax(0,2.5fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card noPadding className="h-[222px] p-5 lg:col-span-2 min-[1480px]:col-span-1">
          <div className="h-6 w-44 rounded-md bg-site-ink/[.07]" />
          <div className="mt-2 h-3.5 w-32 rounded bg-site-ink/[.05]" />
          <div className="mt-4 h-[60px] rounded-[10px] bg-site-ink/[.06]" />
          <div className="mt-6 h-3.5 w-52 rounded bg-site-ink/[.05]" />
        </Card>
        {[3, 5].map((rows) => (
          <Card key={rows} noPadding className="h-[222px] p-5">
            <div className="h-6 w-40 rounded-md bg-site-ink/[.07]" />
            <div className={rows === 3 ? 'mt-4 space-y-5' : 'mt-4 space-y-3'}>
              {Array.from({ length: rows }, (_, i) => <div key={i} className="h-4 rounded bg-site-ink/[.06]" />)}
            </div>
          </Card>
        ))}
      </div>
      <Card noPadding>
        <div className="flex flex-wrap gap-2.5 p-4">
          {[156, 156, 136, 128, 164].map((w, i) => <div key={i} className="h-11 rounded-xl bg-site-ink/[.06]" style={{ width: w }} />)}
          <div className="ml-auto h-11 w-64 rounded-xl bg-site-ink/[.06]" />
        </div>
        <div className="border-t border-[var(--border-default)]">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="flex h-[60px] items-center gap-4 border-b border-[var(--border-default)] px-4 last:border-0">
              <div className="h-7 w-7 rounded-lg bg-site-ink/[.07]" />
              <div className="h-3.5 w-40 rounded bg-site-ink/[.07]" />
              <div className="hidden h-3.5 w-44 rounded bg-site-ink/[.05] xl:block" />
              <div className="ml-auto h-[22px] w-20 rounded-full bg-site-ink/[.06]" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
