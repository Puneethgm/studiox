import { Card } from '@/components/ui/Card';

// The subtitle, the summary line, the card's toolbar and eight rows, in the real layout (the table's rows are 60px; below 1024px they stack).
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the team" className="animate-pulse space-y-6 pb-4">
      <div className="space-y-2 px-2 pt-6">
        <div className="h-5 w-[640px] max-w-full rounded-md bg-site-ink/[.06]" />
        <div className="h-6 w-48 rounded-md bg-site-ink/[.07]" />
      </div>
      <Card noPadding>
        <div className="flex flex-wrap items-center gap-2.5 p-4">
          <div className="h-11 w-full rounded-xl bg-site-ink/[.06] sm:w-[320px]" />
          <div className="h-11 w-[216px] max-w-full rounded-xl bg-site-ink/[.06]" />
        </div>
        <div className="border-t border-[var(--border-default)]">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex min-h-[60px] items-center gap-3 border-b border-[var(--border-default)] px-4 last:border-b-0">
              <div className="h-7 w-7 shrink-0 rounded-[8px] bg-site-ink/[.07]" />
              <div className="h-4 w-36 max-w-[40%] rounded bg-site-ink/[.07]" />
              <div className="hidden h-4 w-48 rounded bg-site-ink/[.05] lg:block" />
              <div className="ml-auto h-6 w-24 rounded-full bg-site-ink/[.06]" />
              <div className="hidden h-6 w-32 rounded-full bg-site-ink/[.06] lg:block" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
