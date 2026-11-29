import { Card } from '@/components/ui/Card';

// The subtitle, the summary line, the card's toolbar and four rows, in the real layout (the table's rows are 60px; below 1024px they stack).
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the roles" className="animate-pulse space-y-6 pb-4">
      <div className="space-y-2 px-2 pt-6">
        <div className="h-5 w-[480px] max-w-full rounded-md bg-site-ink/[.06]" />
        <div className="h-6 w-44 rounded-md bg-site-ink/[.07]" />
      </div>
      <Card noPadding>
        <div className="flex flex-wrap items-center gap-2.5 p-4">
          <div className="h-11 w-[170px] rounded-full bg-site-ink/[.06]" />
        </div>
        <div className="border-t border-[var(--border-default)]">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex min-h-[60px] items-center gap-3 border-b border-[var(--border-default)] px-4 py-3 last:border-b-0">
              <div className="h-4 w-36 max-w-[40%] rounded bg-site-ink/[.07]" />
              <div className="hidden h-6 w-72 rounded-full bg-site-ink/[.05] lg:block" />
              <div className="ml-auto h-6 w-16 rounded-full bg-site-ink/[.06]" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
