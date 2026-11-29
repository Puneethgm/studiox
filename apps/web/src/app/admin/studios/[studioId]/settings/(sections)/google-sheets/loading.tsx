/** Skeleton shaped like the section: title, the "Copy new leads" card, then the "Import leads" card with two sheet rows and the add form. */
export default function GoogleSheetsLoading() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  const head = (w: string) => (
    <div className="space-y-2 border-b border-[var(--border-default)] px-5 py-4 sm:px-6"><div className={`${bar} h-5 ${w}`} /><div className={`${bar} h-4 w-72 max-w-full`} /></div>
  );
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="mb-4 space-y-2">
        <div className={`${bar} h-7 w-40`} />
        <div className={`${bar} h-4 w-96 max-w-full`} />
      </div>
      <div className="space-y-4">
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
          {head('w-56')}
          <div className="space-y-4 p-5 sm:p-6">
            <div className={`${bar} h-9 w-full`} />
            <div className={`${bar} h-9 w-full`} />
            <div className="flex items-center justify-between"><div className={`${bar} h-9 w-56`} /><div className={`${bar} h-6 w-10 rounded-full`} /></div>
          </div>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
          {head('w-52')}
          <div className="divide-y divide-[var(--border-default)]">
            {[0, 1].map((i) => (
              <div key={i} className="flex min-h-[52px] items-center gap-3 px-5 py-3 sm:px-6">
                <div className={`${bar} h-5 w-56`} />
                <div className={`${bar} ml-auto h-[22px] w-20 rounded-full`} />
              </div>
            ))}
          </div>
          <div className="space-y-3 border-t border-[var(--border-default)] px-5 py-5 sm:px-6">
            <div className={`${bar} h-5 w-28`} />
            <div className={`${bar} h-9 w-full`} />
          </div>
        </div>
      </div>
    </div>
  );
}
