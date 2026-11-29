/** Loading skeleton for a settings section: the title line, then one card per entry, each with that many field blocks. */
export function SectionSkeleton({ label, cards }: { label: string; cards: number[] }) {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  return (
    <div aria-busy="true" aria-label={label}>
      <div className="mb-4 space-y-2">
        <div className={`${bar} h-7 w-56`} />
        <div className={`${bar} h-4 w-80 max-w-full`} />
      </div>
      <div className="space-y-4">
        {cards.map((fields, i) => (
          <div key={i} className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5 shadow-card sm:p-6">
            <div className={`${bar} mb-5 h-5 w-40`} />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-6 gap-y-4">
              {Array.from({ length: fields }, (_, f) => (
                <div key={f} className="space-y-2">
                  <div className={`${bar} h-4 w-28`} />
                  <div className={`${bar} h-9 w-full`} />
                  <div className={`${bar} h-8 w-5/6`} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
