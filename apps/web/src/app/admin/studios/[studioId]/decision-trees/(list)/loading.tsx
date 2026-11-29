import { Card } from '@/components/ui/Card';

// The line under the tabs and the table card (a header row and five rows), the shape of the Trees tab. It covers the list only: the
// tree editor ([treeId]) sits outside this route group.
export default function Loading() {
  const bar = 'rounded-md bg-site-ink/[.07]';
  return (
    <div role="status" aria-busy="true" aria-label="Loading decision trees" className="animate-pulse space-y-4">
      <div className="px-2"><div className={`h-4 w-[560px] max-w-full ${bar}`} /></div>
      <Card noPadding>
        <div className="hidden border-b border-[var(--border-default)] px-4 py-3.5 lg:block"><div className={`h-4 w-48 ${bar}`} /></div>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex min-h-[60px] items-center gap-4 border-b border-[var(--border-default)] px-4 py-2 last:border-0">
            <div className={`h-4 w-4 ${bar}`} />
            <div className={`h-4 w-40 ${bar}`} />
            <div className="h-6 w-16 rounded-full bg-site-ink/[.06]" />
            <div className="ml-auto hidden h-6 w-44 rounded-full bg-site-ink/[.05] sm:block" />
            <div className={`hidden h-4 w-24 xl:block ${bar}`} />
          </div>
        ))}
      </Card>
    </div>
  );
}
