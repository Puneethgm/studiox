/** Skeleton for General: the section title and the six cards, at roughly their real heights. */
export default function GeneralLoading() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  return (
    <div aria-busy="true" aria-label="Loading General settings">
      <div className="mb-4 space-y-2">
        <div className={`${bar} h-7 w-32`} />
        <div className={`${bar} h-4 w-96 max-w-full`} />
      </div>
      <div className="space-y-4">
        {[250, 150, 200, 300, 170, 140].map((h, i) => (
          <div key={i} className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5 shadow-card sm:p-6" style={{ minHeight: h }}>
            <div className={`${bar} mb-5 h-5 w-40`} />
            <div className="space-y-3">
              <div className={`${bar} h-9 w-full`} />
              <div className={`${bar} h-9 w-2/3`} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
