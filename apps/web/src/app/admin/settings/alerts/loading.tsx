const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
const card = 'rounded-[14px] border border-[var(--border-default)] bg-white shadow-card dark:bg-zinc-900';

/** Three threshold tiles, the note row and a few alert rows, in the places the real ones take. */
export default function AlertsLoading() {
  return (
    <div aria-busy="true" aria-label="Loading alerts">
      <div className="mb-4 space-y-2">
        <div className={`${bar} h-7 w-44`} />
        <div className={`${bar} h-4 w-72 max-w-full`} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`${card} space-y-3 p-4`}>
            <div className={`${bar} h-4 w-20`} />
            <div className={`${bar} h-9 w-full`} />
            <div className={`${bar} h-1.5 w-full`} />
            <div className={`${bar} h-4 w-28`} />
          </div>
        ))}
      </div>
      <div className={`${bar} mt-4 h-16 w-full !rounded-[12px]`} />
      <div className={`${card} mt-4 p-5`}>
        <div className={`${bar} h-6 w-32`} />
        <div className={`${bar} mt-3 h-10 w-64 max-w-full !rounded-full`} />
        <div className="mt-3 divide-y divide-[var(--border-default)]">
          {[0, 1, 2].map((i) => <div key={i} className="flex h-[52px] items-center"><div className={`${bar} h-4 w-full`} /></div>)}
        </div>
      </div>
    </div>
  );
}
