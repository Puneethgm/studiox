import { Card } from '@/components/ui/Card';

// The subtitle, the status strip, the three tabs, the greeting and instructions cards and the documents table, in the real layout.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the knowledge base" className="animate-pulse space-y-5 pb-4">
      <div className="px-2 pt-5"><div className="h-5 w-[420px] max-w-full rounded-md bg-site-ink/[.07]" /></div>
      <Card noPadding><div className="flex flex-wrap items-center gap-6 px-5 py-4"><div className="h-4 w-28 rounded bg-site-ink/[.07]" /><div className="h-4 w-24 rounded bg-site-ink/[.07]" /><div className="h-4 w-40 rounded bg-site-ink/[.07]" /><div className="h-4 w-20 rounded bg-site-ink/[.07]" /></div></Card>
      <div className="h-11 w-[520px] max-w-full rounded-full bg-site-ink/[.06]" />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card><div className="h-6 w-24 rounded bg-site-ink/[.07]" /><div className="mt-4 h-40 rounded-xl bg-site-ink/[.05]" /></Card>
        <Card className="lg:col-span-2"><div className="h-6 w-32 rounded bg-site-ink/[.07]" /><div className="mt-4 h-56 rounded-xl bg-site-ink/[.05]" /></Card>
      </div>
      <Card noPadding>
        <div className="flex items-center justify-between border-b border-[var(--border-default)] px-6 py-4"><div className="h-6 w-32 rounded bg-site-ink/[.07]" /><div className="h-8 w-28 rounded-full bg-site-ink/[.06]" /></div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex h-14 items-center gap-4 border-b border-[var(--border-default)] px-6 last:border-0">
            <div className="h-4 w-4 rounded bg-site-ink/[.07]" /><div className="h-4 w-56 max-w-[40%] rounded bg-site-ink/[.07]" /><div className="ml-auto h-8 w-40 max-w-[30%] rounded-xl bg-site-ink/[.05]" /><div className="hidden h-4 w-20 rounded bg-site-ink/[.05] lg:block" />
          </div>
        ))}
      </Card>
    </div>
  );
}
