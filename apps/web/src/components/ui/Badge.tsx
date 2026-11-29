import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'mint' | 'butter' | 'blush' | 'sand';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-zinc-100 text-zinc-700 dark:bg-white/5 dark:text-zinc-400 border border-zinc-200/70 dark:border-zinc-800',
  brand:   'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300 border border-brand-200 dark:border-brand-500/20',
  success: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20',
  warning: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400 border border-amber-200 dark:border-amber-500/20',
  danger:  'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400 border border-red-200 dark:border-red-500/20',
  info:    'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400 border border-sky-200 dark:border-sky-500/20',
  // Soft pastel fills from the site palette, ink text, no border: post and plan status pills.
  mint:    'bg-site-mint text-site-ink2 dark:bg-emerald-500/15 dark:text-emerald-200',
  butter:  'bg-site-butter text-site-ink2 dark:bg-amber-500/15 dark:text-amber-200',
  blush:   'bg-site-blush text-site-ink2 dark:bg-rose-500/15 dark:text-rose-200',
  sand:    'bg-[#EFEDEA] text-site-ink2 dark:bg-white/10 dark:text-zinc-300',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** `sm` 11px (default, tables and chips) or `md` 12px (headers, plan labels). */
  size?: 'sm' | 'md';
}

export function Badge({ tone = 'neutral', size = 'sm', className, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full font-medium',
        size === 'sm' ? 'px-2 py-0.5 text-[12px] leading-4' : 'px-2.5 py-1 text-[12px] leading-4',
        tones[tone],
        className,
      )}
      {...rest}
    />
  );
}
