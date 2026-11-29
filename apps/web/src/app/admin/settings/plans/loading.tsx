import { PREVIEW_BOX, PREVIEW_GRID, columns } from './grid';

const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
const card = 'rounded-[14px] border border-[var(--border-default)] bg-white p-4 shadow-card dark:bg-zinc-900';

/** Four plan cards and the edit panel, in the places the real ones take. */
export default function PlansLoading() {
  return (
    <div aria-busy="true" aria-label="Loading plans">
      <div className="mb-4 space-y-2">
        <div className={`${bar} h-7 w-48`} />
        <div className={`${bar} h-4 w-96 max-w-full`} />
      </div>
      <div className={PREVIEW_BOX}>
        <div className={PREVIEW_GRID} style={columns(4)}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`${card} space-y-3`}>
              <div className={`${bar} h-5 w-24`} />
              <div className={`${bar} h-9 w-28`} />
              <div className={`${bar} h-[60px] w-full`} />
              {[0, 1, 2, 3].map((j) => <div key={j} className={`${bar} h-4 w-full`} />)}
            </div>
          ))}
        </div>
      </div>
      <div className={`${card} mt-4 grid gap-6 !p-5 md:grid-cols-2`}>
        {[0, 1].map((col) => (
          <div key={col} className="space-y-3">
            <div className={`${bar} h-5 w-32`} />
            {[0, 1, 2, 3, 4].map((j) => <div key={j} className={`${bar} h-9 w-full`} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
