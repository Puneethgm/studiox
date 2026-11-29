import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface TabItem<K extends string = string> {
  key: K;
  label: ReactNode;
  /** lucide icon element (14-16px, plain). */
  icon?: ReactNode;
  /** Small count after the label. */
  count?: number | string;
  disabled?: boolean;
  title?: string;
  /** Renders a link (for URL-driven tabs in server components); `onChange` is then optional. */
  href?: string;
}

/**
 * The one tab / segmented control: a pill group where the selected tab is a white pill.
 * `glass` is for a sky / hero surface (like the Add business preview toggle); `plain` for paper pages;
 * `underline` for a full-width strip inside a panel (icon above label when `stacked`); `ink` is a white group whose
 * selected tab is a solid ink pill (the Inbox's sections); `text` is a narrow strip of small underlined text tabs (list filters).
 */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  variant = 'plain',
  size = 'md',
  stacked,
  wrap,
  label,
  className,
}: {
  items: TabItem<K>[];
  value: K;
  onChange?: (key: K) => void;
  variant?: 'plain' | 'glass' | 'underline' | 'ink' | 'text';
  size?: 'sm' | 'md' | 'lg';
  /** Let tabs flow onto more rows instead of scrolling sideways (use when every tab must stay visible). */
  wrap?: boolean;
  /** Icon above the label (underline variant only). */
  stacked?: boolean;
  /** Accessible name of the tab list. */
  label: string;
  className?: string;
}) {
  const ink = variant === 'ink';
  const text = variant === 'text';
  const underline = variant === 'underline' || text;
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        'inline-flex max-w-full items-center',
        wrap ? 'flex-wrap' : 'overflow-x-auto no-scrollbar',
        underline
          ? cn('flex w-full border-b border-[var(--border-default)]', text && 'justify-between')
          : cn('gap-0.5 p-1', wrap ? 'rounded-[22px]' : cn('rounded-full', size === 'sm' ? 'h-9' : size === 'lg' ? 'h-11' : 'h-10'), variant === 'glass' ? 'site-glass' : ink ? 'bg-white ring-1 ring-black/[0.05] dark:bg-white/5' : 'bg-site-ink2/[.05] dark:bg-white/5'),
        className,
      )}
    >
      {items.map((t) => {
        const on = t.key === value;
        const cls = cn(
          'inline-flex shrink-0 items-center whitespace-nowrap font-medium transition-[background-color,color,box-shadow,border-color] duration-150',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25 [&>svg]:h-4 [&>svg]:w-4',
          t.disabled && 'pointer-events-none opacity-40',
          underline
            ? cn('-mb-px justify-center border-b-2', text ? 'flex-col px-1 pb-1.5 pt-1 text-[12px] leading-4' : cn('flex-1 text-[14px]', stacked ? 'flex-col gap-0.5 px-2 py-2' : 'gap-1.5 px-3 py-2.5'),
                on ? 'border-site-ink2 text-site-ink2 dark:border-white dark:text-white' : 'border-transparent text-site-ink2/60 hover:text-site-ink2 dark:text-zinc-400')
            : cn('gap-1.5 rounded-full active:scale-[.97]', size === 'lg' ? 'text-[15px]' : 'text-[14px]', size === 'sm' ? 'h-7 px-3' : size === 'lg' ? 'h-9 px-4' : 'h-8 px-3.5',
                on ? (ink ? 'bg-site-ink text-white dark:bg-white dark:text-zinc-900' : 'bg-white text-site-ink2 shadow-sm dark:bg-zinc-800 dark:text-white') : 'text-site-ink2/65 hover:text-site-ink2 dark:text-zinc-400 dark:hover:text-white'),
        );
        const body = (
          <>
            {t.icon}
            {t.label}
            {t.count !== undefined && <span className="tabular-nums text-site-ink2/50 dark:text-zinc-500">{t.count}</span>}
          </>
        );
        return t.href ? (
          <Link key={t.key} href={t.href} role="tab" aria-selected={on} title={t.title} aria-disabled={t.disabled || undefined} className={cls}>{body}</Link>
        ) : (
          <button key={t.key} role="tab" type="button" aria-selected={on} disabled={t.disabled} title={t.title} onClick={() => onChange?.(t.key)} className={cls}>{body}</button>
        );
      })}
    </div>
  );
}
