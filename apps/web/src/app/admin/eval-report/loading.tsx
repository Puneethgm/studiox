import { Panel, Skeleton } from '../llm-monitoring/ui';

// Shown while the report loads: the report card, the marking sheet's header and three rows.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the eval report" className="space-y-5 pb-2">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Skeleton className="h-[236px]" />
        <Skeleton className="hidden h-[236px] xl:block" />
      </div>
      <Panel className="animate-pulse p-5 sm:p-6">
        <div className="flex items-center gap-4"><div className="h-7 w-36 rounded-lg bg-site-ink/[.06]" /><div className="h-9 w-64 rounded-full bg-site-ink/[.05]" /></div>
        <div className="mt-5 space-y-3">{Array.from({ length: 3 }, (_, i) => <div key={i} className="h-12 rounded-xl bg-site-ink/[.05]" />)}</div>
      </Panel>
    </div>
  );
}
