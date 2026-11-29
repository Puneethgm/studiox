import { ListSkeleton } from '@/app/admin/social-planner/ListSkeleton';
import { Card } from '@/components/ui/Card';

// The subtitle and summary, then the card: the Accounts strip, the toolbar and rows under two day labels.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the social planner" className="space-y-6 pb-4">
      <div className="animate-pulse space-y-2 px-2 pt-6">
        <div className="h-5 w-72 max-w-full rounded-md bg-site-ink/[.06]" />
        <div className="h-6 w-80 max-w-full rounded-md bg-site-ink/[.07]" />
      </div>
      <Card noPadding>
        <div className="animate-pulse border-b border-[var(--border-default)] px-4 py-3.5"><div className="h-5 w-[520px] max-w-full rounded-md bg-site-ink/[.06]" /></div>
        <div className="animate-pulse space-y-2.5 p-4">
          <div className="h-11 w-[420px] max-w-full rounded-full bg-site-ink/[.06]" />
          <div className="flex flex-wrap gap-2.5"><div className="h-11 w-44 rounded-xl bg-site-ink/[.06]" /><div className="h-11 w-40 rounded-full bg-site-ink/[.06]" /></div>
        </div>
        <div className="border-t border-[var(--border-default)]"><ListSkeleton /></div>
      </Card>
    </div>
  );
}
