import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

// Intentionally NOT extending HTMLAttributes — DOM `title` is `string`, ours is ReactNode.
export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  elevated?: boolean;
  glass?: boolean;
  noPadding?: boolean;
  /** Newsreader 18px title (settings-style cards) instead of the 15px sans title. */
  serifTitle?: boolean;
  className?: string;
  children?: ReactNode;
  id?: HTMLAttributes<HTMLDivElement>['id'];
}

export function Card({
  title, subtitle, action, footer, elevated = false, glass = false, noPadding = false, serifTitle = false,
  className, children, id,
}: CardProps) {
  return (
    <div
      id={id}
      className={cn(
        'rounded-2xl transition-all duration-200',
        glass
          ? 'bg-white/70 backdrop-blur-md dark:bg-neutral-900/70'
          // Token-based so every plain <Card> (no explicit className
          // override) already follows Light/Dark mode, and the [.glass_&]
          // variants make it translucent+blurred under Glass mode too —
          // without this, Glass pages showed flat opaque white/zinc-900
          // boxes no matter what accent/mesh was behind them.
          : 'bg-[var(--bg-card)] [.glass_&]:border-white/20 [.glass_&]:bg-white/30 [.glass_&]:backdrop-blur-2xl [.glass_&]:dark:border-white/10 [.glass_&]:dark:bg-zinc-900/30',
        'border border-[var(--border-default)]',
        elevated ? 'shadow-card-hover' : 'shadow-card',
        className,
      )}
    >
      {(title || action) && (
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-default)] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            {title && (
              <h3 className={cn(serifTitle ? 'font-display text-[22px] font-normal leading-tight tracking-[-0.01em]' : 'text-[15px] font-semibold leading-snug', 'text-zinc-900 dark:text-zinc-100')}>
                {title}
              </h3>
            )}
            {subtitle && <p className="mt-0.5 text-[14px] text-zinc-500 dark:text-zinc-400">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={cn(noPadding ? '' : 'p-5 sm:p-6')}>{children}</div>
      {footer && (
        <div className="border-t border-[var(--border-default)] bg-zinc-50/60 px-5 py-3.5 sm:px-6 dark:bg-black/20">
          {footer}
        </div>
      )}
    </div>
  );
}
