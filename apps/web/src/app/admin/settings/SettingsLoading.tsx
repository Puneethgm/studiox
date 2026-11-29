/** Skeleton shown while a settings section loads: a title line and two cards. */
export default function SettingsLoading() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="mb-4 space-y-2">
        <div className={`${bar} h-7 w-48`} />
        <div className={`${bar} h-4 w-80 max-w-full`} />
      </div>
      <div className="space-y-4">
        {[220, 280].map((h) => (
          <div key={h} className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5 shadow-card" style={{ minHeight: h }}>
            <div className={`${bar} mb-4 h-5 w-40`} />
            <div className="space-y-3">
              <div className={`${bar} h-9 w-full`} />
              <div className={`${bar} h-9 w-full`} />
              <div className={`${bar} h-9 w-3/4`} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
