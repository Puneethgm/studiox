'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface ToggleItem<K extends string = string> {
  key: K;
  /** Accessible name and native tooltip (the items are icon-only). */
  label: string;
  /** lucide icon element. */
  icon: ReactNode;
}

type Mode<K extends string> =
  | { type: 'single'; value: K; onChange: (key: K) => void }
  | { type: 'multiple'; value: K[]; onChange: (next: K[]) => void };

/**
 * Small icon toggle pills, in the same pill as `Tabs`. `type="single"` is one choice of several (alignment);
 * `type="multiple"` is independent on/off buttons (bold, italic, underline).
 */
export function ToggleGroup<K extends string>({ items, label, className, ...mode }: { items: ToggleItem<K>[]; label: string; className?: string } & Mode<K>) {
  const single = mode.type === 'single';
  return (
    <div
      role={single ? 'radiogroup' : 'group'}
      aria-label={label}
      className={cn('inline-flex h-9 items-center gap-0.5 rounded-full bg-site-ink2/[.05] p-1 dark:bg-white/5', className)}
    >
      {items.map((it) => {
        const on = mode.type === 'single' ? mode.value === it.key : mode.value.includes(it.key);
        const toggle = () => {
          if (mode.type === 'single') mode.onChange(it.key);
          else mode.onChange(on ? mode.value.filter((k) => k !== it.key) : [...mode.value, it.key]);
        };
        return (
          <button
            key={it.key}
            type="button"
            role={single ? 'radio' : undefined}
            aria-checked={single ? on : undefined}
            aria-pressed={single ? undefined : on}
            aria-label={it.label}
            title={it.label}
            onClick={toggle}
            className={cn(
              'grid h-7 w-8 shrink-0 place-items-center rounded-full transition-[background-color,color,box-shadow] duration-150 [&>svg]:h-4 [&>svg]:w-4',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25',
              on ? 'bg-white text-site-ink2 shadow-sm dark:bg-zinc-800 dark:text-white' : 'text-site-ink2/65 hover:text-site-ink2 dark:text-zinc-400 dark:hover:text-white',
            )}
          >
            {it.icon}
          </button>
        );
      })}
    </div>
  );
}
