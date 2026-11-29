// The editor's shape while the tree loads: the status line, the canvas and the panel.
const Bar = ({ className }: { className: string }) => <div className={`animate-pulse rounded-full bg-site-ink/[.07] ${className}`} />;

export default function TreeEditorLoading() {
  return (
    <div aria-busy="true" aria-label="Loading the decision tree" className="flex h-[calc(100dvh-110px)] min-h-[560px] flex-col gap-3 lg:-mb-2">
      <div className="flex min-h-8 shrink-0 items-center gap-3 px-1">
        <Bar className="h-[22px] w-16" /><Bar className="h-3.5 w-48" /><Bar className="hidden h-3.5 w-32 sm:block" /><Bar className="ml-auto h-6 w-10" />
      </div>
      <div className="flex min-h-[480px] flex-1 gap-3">
        <div className="flex min-w-0 flex-1 flex-col items-center gap-16 overflow-hidden rounded-[14px] border border-[var(--border-default)] bg-white pt-24">
          <Bar className="h-9 w-64" />
          <div className="flex gap-6">
            {[0, 1, 2].map((i) => <div key={i} className="h-[88px] w-[180px] animate-pulse rounded-[10px] border border-[var(--border-default)] bg-site-ink/[.03] lg:w-[220px]" />)}
          </div>
        </div>
        <div className="hidden w-[320px] shrink-0 space-y-4 rounded-[14px] border border-[var(--border-default)] bg-white p-5 lg:block xl:w-[360px]">
          <Bar className="h-6 w-32" />
          {[0, 1, 2, 3].map((i) => <div key={i} className="space-y-2"><Bar className="h-3 w-20" /><div className="h-9 animate-pulse rounded-[12px] bg-site-ink/[.05]" /></div>)}
        </div>
      </div>
    </div>
  );
}
