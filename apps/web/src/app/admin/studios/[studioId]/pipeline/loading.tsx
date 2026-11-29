// The board's shape while it loads: the summary line, four column headers and a few card blocks.
const Bar = ({ className }: { className: string }) => <div className={`animate-pulse rounded-full bg-site-ink/[.07] ${className}`} />;

export default function PipelineLoading() {
  return (
    <div aria-busy="true" aria-label="Loading the pipeline" className="flex h-[calc(100dvh-112px)] min-h-[440px] min-w-0 flex-col gap-3 lg:h-[calc(100dvh-118px)]">
      <div className="flex shrink-0 items-center justify-between gap-4 px-1">
        <Bar className="h-4 w-64" />
        <Bar className="hidden h-3 w-72 sm:block" />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="grid h-full grid-cols-[repeat(4,minmax(240px,1fr))_40px_40px] grid-rows-[minmax(0,1fr)] gap-3">
          {[3, 3, 2, 2].map((cards, i) => (
            <div key={i} className="min-h-0 overflow-hidden rounded-[14px] bg-[#F3F1EE] px-2">
              <div className="flex h-11 items-center gap-2 px-1"><Bar className="h-5 w-20" /><Bar className="h-3 w-6" /></div>
              <div className="space-y-2">
                {Array.from({ length: cards }, (_, k) => (
                  <div key={k} className="rounded-[12px] border border-[var(--border-default)] bg-white p-3">
                    <div className="flex items-center gap-2.5"><div className="h-7 w-7 animate-pulse rounded-[9px] bg-site-sand" /><Bar className="h-3.5 w-28" /></div>
                    <Bar className="mt-3 h-3 w-36" />
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div className="rounded-[14px] bg-[#F3F1EE]" />
          <div className="rounded-[14px] bg-[#F3F1EE]" />
        </div>
      </div>
    </div>
  );
}
