import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

/** The one on/off switch: 40×24 pill, ink when on. Pair it with a visible label or pass `label`. */
export function Switch({
  checked,
  onChange,
  label,
  id,
  disabled,
  loading,
  title,
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name when there's no visible label next to it. */
  label?: string;
  id?: string;
  disabled?: boolean;
  /** Shows a spinner in the knob and blocks input while a save is in flight. */
  loading?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled || loading}
      title={title}
      aria-busy={loading || undefined}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-site-ink2/10 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-site-ink2' : 'bg-zinc-200 dark:bg-zinc-700',
        className,
      )}
      suppressHydrationWarning
    >
      <span className={cn('absolute left-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none', checked && 'translate-x-4')}>
        {loading && <Loader2 className="h-3 w-3 animate-spin text-site-ink2/60" />}
      </span>
    </button>
  );
}
