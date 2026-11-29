import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface ReadinessItem {
  label: string;
  done: boolean;
}

/** Compact glass card: "done/total · %", a slim progress bar that fills as items complete, and a two-column checklist. */
export function LaunchReadiness({ items, className }: { items: ReadinessItem[]; className?: string }) {
  const done = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  return (
    <div className={cn('rounded-[20px] bg-white/85 p-4 shadow-[0_12px_12px_2px_rgba(0,0,0,.08),0_2px_4px_-1px_rgba(0,0,0,.06)] ring-1 ring-white/70 backdrop-blur-md dark:bg-zinc-900/85 dark:ring-white/10', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-[22px] font-normal leading-6 tracking-[-0.01em] text-[var(--text-primary)]">Launch readiness</h3>
        <span className="shrink-0 text-[14px] tabular-nums text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">{done}/{items.length}</span> · {pct}%
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700" role="progressbar" aria-label="Launch readiness" aria-valuenow={done} aria-valuemin={0} aria-valuemax={items.length}>
        <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-700 ease-[cubic-bezier(.2,.9,.1,1)] motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5">
        {items.map((it) => (
          <li key={it.label} className="flex min-w-0 items-center gap-1.5 text-[14px] leading-[18px] text-[var(--text-primary)]">
            {it.done ? (
              <span className="grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><Check className="h-2.5 w-2.5" strokeWidth={3.5} /></span>
            ) : (
              <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] border-zinc-300 dark:border-zinc-600" />
            )}
            <span className={cn('truncate', !it.done && 'text-[var(--text-secondary)]')}>{it.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
