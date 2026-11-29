import { Card } from '@/components/ui/Card';

// The status line, the stage card, the two cards and five table rows, at the page's own sizes.
const Bar = ({ className }: { className: string }) => <div className={`rounded-md bg-site-ink/[.06] ${className}`} />;

export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the campaign" className="animate-pulse space-y-4 pb-6 pt-1">
      <div className="flex h-6 items-center gap-3 px-1"><Bar className="h-[22px] w-16 !rounded-full" /><Bar className="h-3.5 w-56 max-w-[50%]" /><Bar className="ml-auto h-6 w-16 !rounded-full" /></div>
      <Card noPadding>
        <div className="space-y-3 p-5"><Bar className="h-5 w-56" /><Bar className="h-3 w-full !rounded-full" /><Bar className="h-4 w-2/3" /></div>
      </Card>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[1100px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {[0, 1].map((i) => (
          <Card key={i} noPadding><div className="space-y-3 p-5"><Bar className="h-5 w-40" /><Bar className="h-9 w-full" /><Bar className="h-4 w-3/4" /><Bar className="h-4 w-1/2" /></div></Card>
        ))}
      </div>
      <Card noPadding>
        <div className="p-5">
          <Bar className="h-5 w-36" />
          <div className="mt-3">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="flex h-11 items-center gap-3 border-b border-[var(--border-default)] px-3 last:border-b-0">
                <Bar className="h-6 w-6 !rounded-full" /><Bar className="h-3.5 w-36" /><Bar className="ml-auto h-[22px] w-20 !rounded-full" />
              </div>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
