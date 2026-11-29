import { Card } from '@/components/ui/Card';

// The subtitle, the message list (a Select under 1024px) and one editor card with its field, chips and preview, in the real layout.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading automatic messages" className="animate-pulse space-y-5 pb-6">
      <div className="px-2 pt-5"><div className="h-5 w-[600px] max-w-full rounded-md bg-site-ink/[.07]" /></div>
      <div className="lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-6">
        <Card noPadding className="hidden lg:block">
          <div className="space-y-0.5 p-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-xl px-3 py-2.5"><div className="h-4 w-48 max-w-full rounded bg-site-ink/[.07]" /><div className="mt-2 h-3 w-20 rounded bg-site-ink/[.05]" /></div>
            ))}
          </div>
        </Card>
        <div className="min-w-0 space-y-4">
          <div className="h-10 rounded-[12px] bg-site-ink/[.06] lg:hidden" />
          <Card>
            <div className="h-6 w-64 max-w-full rounded bg-site-ink/[.07]" />
            <div className="mt-2 h-4 w-96 max-w-full rounded bg-site-ink/[.05]" />
            <div className="mt-6 flex items-center justify-between"><div className="h-4 w-16 rounded bg-site-ink/[.07]" /><div className="h-8 w-16 rounded-full bg-site-ink/[.06]" /></div>
            <div className="mt-2 h-36 rounded-[12px] bg-site-ink/[.05]" />
            <div className="mt-3 flex gap-1.5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-7 w-24 rounded-full bg-site-ink/[.05]" />)}</div>
            <div className="mt-5 h-4 w-16 rounded bg-site-ink/[.07]" />
            <div className="mt-2 h-24 max-w-[360px] rounded-[14px] bg-site-ink/[.05]" />
            <div className="mt-6 flex justify-end"><div className="h-9 w-20 rounded-full bg-site-ink/[.06]" /></div>
          </Card>
        </div>
      </div>
    </div>
  );
}
