/** Skeleton for Settings → Billing: the title, the current-plan card and a row of plan cards. */
export default function BillingLoading() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  const card = 'rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5 shadow-card sm:p-6';
  return (
    <div aria-busy="true" aria-label="Loading billing">
      <div className="mb-4 space-y-2">
        <div className={`${bar} h-7 w-28`} />
        <div className={`${bar} h-4 w-80 max-w-full`} />
      </div>
      <div className="space-y-4">
        <div className={card}>
          <div className={`${bar} mb-4 h-5 w-32`} />
          <div className={`${bar} mb-4 h-7 w-40`} />
          <div className={`${bar} h-8 w-64 max-w-full !rounded-full`} />
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(216px,1fr))] gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`${card} min-h-[300px]`}>
              <div className={`${bar} mb-4 h-5 w-24`} />
              <div className={`${bar} mb-3 h-7 w-28`} />
              <div className={`${bar} mb-4 h-4 w-full`} />
              <div className="space-y-2.5">{[0, 1, 2, 3].map((j) => <div key={j} className={`${bar} h-3.5 w-5/6`} />)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
