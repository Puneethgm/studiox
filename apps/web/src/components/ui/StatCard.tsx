import Link from 'next/link';
import { ArrowUpRight, ArrowUp, ArrowDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type StatCardColor = 'sky' | 'violet' | 'emerald' | 'amber' | 'rose' | 'default';

export interface StatCardProps {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  href?: string;
  hint?: ReactNode;
  color?: StatCardColor;
  className?: string;
  // Only pass this when there's a real period-over-period number behind
  // it — there's no fabricated/placeholder trend here. Most Overview
  // metrics are a current snapshot with no previous-period figure fetched
  // yet, so most callers simply omit this.
  trend?: { value: number; direction: 'up' | 'down' };
}

// One neutral slate treatment regardless of the `color` prop a caller still
// passes — pinned to Attio's own restrained chrome (see SummaryCard in
// admin/studios/page.tsx, flattened the same way): stat tiles stay
// grayscale, color is reserved for primary actions, not chrome.
const NEUTRAL_CARD_COLOR = {
  bg: 'bg-[var(--bg-card)]',
  border: 'border-[var(--border-default)]',
  iconBg: 'bg-slate-100 dark:bg-white/10',
  iconText: 'text-slate-500 dark:text-slate-400',
  glow: 'from-transparent to-transparent',
  valueText: 'text-[var(--text-primary)]',
  hoverBg: 'hover:bg-slate-50 dark:hover:bg-white/5',
  shadow: 'inset 0 0 0 1px rgba(0,0,0,0.02), 0 0 0 1px rgba(28,40,64,0.04), 0 4px 8px -4px rgba(28,40,64,0.08), 0 4px 12px -2px rgba(24,41,75,0.08)',
};

const colorConfig: Record<StatCardColor, typeof NEUTRAL_CARD_COLOR> = {
  sky: NEUTRAL_CARD_COLOR,
  violet: NEUTRAL_CARD_COLOR,
  emerald: NEUTRAL_CARD_COLOR,
  amber: NEUTRAL_CARD_COLOR,
  rose: NEUTRAL_CARD_COLOR,
  default: NEUTRAL_CARD_COLOR,
};

export function StatCard({ label, value, icon, href, hint, color = 'default', className, trend }: StatCardProps) {
  const c = colorConfig[color];

  const inner = (
    <div
      className={cn(
        // A plain white/card-token tile with just a colored icon chip —
        // not a tinted glassy background — matching a clean "ops
        // dashboard" stat-tile look (icon + big number on one line, a
        // plain label and a muted hint below) instead of each tile being
        // washed in its own accent color.
        'group relative rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4 transition-all duration-200',
        href && 'hover:-translate-y-0.5 hover:shadow-md',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          {icon && (
            <span className={cn(
              'grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-transform duration-300 group-hover:scale-110',
              c.iconBg, c.iconText,
            )}>
              {icon}
            </span>
          )}
          <div className={cn('text-2xl font-bold tracking-tight text-[var(--text-primary)]')}>
            {value}
          </div>
        </div>

        {/* Trend badge — only rendered when the caller has a real
            period-over-period number to show. */}
        {trend && (
          <span
            className={cn(
              'flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold',
              trend.direction === 'up'
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                : 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400',
            )}
          >
            {trend.direction === 'up' ? <ArrowUp className="h-2.5 w-2.5" /> : <ArrowDown className="h-2.5 w-2.5" />}
            {Math.abs(trend.value)}%
          </span>
        )}
        {!trend && href && (
          <ArrowUpRight className={cn('h-4 w-4 shrink-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100', c.iconText)} />
        )}
      </div>

      <div className="mt-2 truncate text-sm font-semibold text-[var(--text-primary)]">
        {label}
      </div>
      {hint && (
        <div className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">{hint}</div>
      )}
    </div>
  );

  return href
    ? <Link href={href} className={cn('block outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 rounded-2xl')}>{inner}</Link>
    : inner;
}
