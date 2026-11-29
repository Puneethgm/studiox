/** Skeleton shaped like the section: title, then the weekly hours card (time zone field, seven day rows). */
export default function OpeningHoursLoading() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="mb-4 space-y-2">
        <div className={`${bar} h-7 w-44`} />
        <div className={`${bar} h-4 w-96 max-w-full`} />
      </div>
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
        <div className="border-b border-[var(--border-default)] px-5 py-4 sm:px-6">
          <div className={`${bar} h-5 w-36`} />
        </div>
        <div className="space-y-4 p-5 sm:p-6">
          <div className={`${bar} h-10 w-full sm:max-w-sm`} />
          <div className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 py-3">
                <div className={`${bar} h-5 w-24`} />
                <div className={`${bar} h-6 w-40`} />
                <div className={`${bar} ml-auto h-8 w-14 rounded-full`} />
              </div>
            ))}
          </div>
          <div className={`${bar} h-4 w-64`} />
        </div>
      </div>
    </div>
  );
}
