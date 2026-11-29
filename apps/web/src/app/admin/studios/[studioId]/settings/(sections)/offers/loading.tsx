/** Skeleton for Settings → Offers: the section title and button, then the table card with a header and five rows. */
export default function OffersLoading() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  return (
    <div aria-busy="true" aria-label="Loading offers">
      <div className="mb-4 flex items-end justify-between gap-6">
        <div className="space-y-2">
          <div className={`${bar} h-7 w-24`} />
          <div className={`${bar} h-4 w-80 max-w-full`} />
        </div>
        <div className={`${bar} h-8 w-28 !rounded-full`} />
      </div>
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
        <div className="hidden border-b border-[var(--border-default)] px-4 py-3 lg:block"><div className={`${bar} h-4 w-2/3`} /></div>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex min-h-[56px] items-center gap-4 border-b border-[var(--border-default)] px-4 py-3 last:border-b-0">
            <div className="min-w-0 flex-1 space-y-1.5"><div className={`${bar} h-4 w-44 max-w-full`} /><div className={`${bar} h-3 w-28`} /></div>
            <div className={`${bar} hidden h-4 w-20 lg:block`} />
            <div className={`${bar} hidden h-4 w-48 lg:block`} />
            <div className={`${bar} h-6 w-10 !rounded-full`} />
          </div>
        ))}
      </div>
    </div>
  );
}
