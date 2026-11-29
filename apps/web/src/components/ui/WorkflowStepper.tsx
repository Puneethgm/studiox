import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Horizontal step tracker, modelled on the website's "Agent workflow" card: green check circles on a line.
 * Done = green check, current = ink ring, later = grey ring. Steps up to `reached` are clickable.
 */
export function WorkflowStepper({
  steps,
  current,
  reached,
  onSelect,
  className,
}: {
  steps: string[];
  current: number;
  reached: number;
  onSelect?: (index: number) => void;
  className?: string;
}) {
  const inset = `${50 / steps.length}%`;
  const progress = steps.length > 1 ? current / (steps.length - 1) : 0;
  return (
    <ol className={cn('relative grid', className)} style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      <span aria-hidden className="absolute top-[13px] h-[2px] rounded-full bg-zinc-200" style={{ left: inset, right: inset }} />
      <span
        aria-hidden
        className="absolute top-[13px] h-[2px] rounded-full bg-emerald-600 transition-[width] duration-700 ease-[cubic-bezier(.2,.9,.1,1)] motion-reduce:transition-none"
        style={{ left: inset, width: `calc((100% - 2 * ${inset}) * ${progress})` }}
      />
      {steps.map((label, i) => {
        const done = i < current;
        const now = i === current;
        const clickable = !!onSelect && i <= reached && !now;
        return (
          <li key={label} className="relative flex justify-center">
            <button
              type="button"
              disabled={!clickable}
              onClick={() => onSelect?.(i)}
              aria-current={now ? 'step' : undefined}
              className={cn('flex flex-col items-center gap-2 rounded-lg px-1 text-center outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/20', clickable ? 'cursor-pointer' : 'cursor-default')}
            >
              {done ? (
                <span className="grid h-7 w-7 place-items-center rounded-full bg-emerald-600 text-white ring-4 ring-white dark:ring-zinc-950">
                  <Check className="h-4 w-4" strokeWidth={3} />
                </span>
              ) : now ? (
                <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-site-ink2 bg-white ring-4 ring-white dark:border-white dark:bg-zinc-950 dark:ring-zinc-950">
                  <span className="h-2.5 w-2.5 rounded-full bg-site-ink2 dark:bg-white" />
                </span>
              ) : (
                <span className="h-7 w-7 rounded-full border-2 border-zinc-300 bg-white ring-4 ring-white dark:border-zinc-600 dark:bg-zinc-950 dark:ring-zinc-950" />
              )}
              <span className={cn('text-[14px] leading-tight sm:text-[14px]', now ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]', clickable && 'hover:text-[var(--text-primary)]')}>
                {label}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
