import { Panel, Skeleton } from '../llm-monitoring/ui';

// The switchboard (3 cards, 6 chips), the detail card and the two side cards, in the same grid as the page.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading CRM integrations" className="space-y-5 pb-4">
      <Panel className="animate-pulse p-5 sm:p-6">
        <div className="h-9 w-72 max-w-full rounded-lg bg-site-ink/[.07]" />
        <div className="mt-7 grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,540px)_1fr_300px]">
          <div className="space-y-4">{Array.from({ length: 3 }, (_, i) => <div key={i} className="h-[72px] rounded-[16px] bg-site-ink/[.05]" />)}</div>
          <div className="hidden lg:block" />
          <div className="hidden space-y-2.5 lg:block">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-10 rounded-full bg-site-ink/[.05]" />)}</div>
        </div>
      </Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Skeleton className="h-[560px]" />
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-1">
          <Skeleton className="h-[230px]" />
          <Skeleton className="h-[140px]" />
        </div>
      </div>
    </div>
  );
}
