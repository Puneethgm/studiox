import { Card } from '@/components/ui/Card';
import { RowsSkeleton } from './Skeletons';

// The subtitle lines, the view tabs, the status tabs and the message rows, in the same card as the page.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading birthdays" className="animate-pulse space-y-4 pb-4">
      <div className="space-y-2 px-2 pt-5">
        <div className="h-5 w-[560px] max-w-full rounded-md bg-site-ink/[.07]" />
        <div className="h-5 w-[640px] max-w-full rounded-md bg-site-ink/[.05]" />
      </div>
      <Card noPadding>
        <div className="p-4"><div className="h-11 w-[340px] max-w-full rounded-full bg-site-ink/[.06]" /></div>
        <RowsSkeleton rows={8} />
      </Card>
    </div>
  );
}
