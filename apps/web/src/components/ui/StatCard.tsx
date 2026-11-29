import Link from 'next/link';
import { ArrowDown, ArrowUp, ArrowUpRight } from 'lucide-react';
import type { ElementType, ReactNode } from 'react';
import { SiteIcon } from '@/components/site/SiteIcon';
import { cn } from '@/lib/cn';

export interface StatCardProps {
  /** lucide icon, drawn as the website's bare SiteIcon (28px, ink, stroke 1.6, rough edge). No tile. */
  icon?: ElementType;
  title: ReactNode;
  /** The headline number (or short text). Serif 34px, like the website's display figures. */
  value?: ReactNode;
  /** Shown after the value as "/ of" (e.g. 7 / 10). */
  of?: ReactNode;
  /** One short grey line under the value. */
  hint?: ReactNode;
  /** Only pass a real period-over-period change; never a placeholder. */
  trend?: { value: number; direction: 'up' | 'down' };
  /** Makes the whole card a link (hover lift + corner arrow). */
  href?: string;
  /** Makes the whole card a button instead (a card that filters the page). `actionLabel` is its accessible name. */
  onClick?: () => void;
  actionLabel?: string;
  /** With `onClick`: this card's filter is on (ink outline, aria-pressed). */
  pressed?: boolean;
  /** The number in the data face (Geist semibold, tabular) with `of` read as "11 of 16"; the admin overviews' tiles. */
  plainValue?: boolean;
  /** Panel pastel class for the card background, e.g. `bg-site-blush`. Default: white card. */
  tint?: string;
  /** Right-hand slot, e.g. a progress ring. */
  side?: ReactNode;
  /** Extra content under the value (chips, bars). */
  children?: ReactNode;
  /** Full-width content at the bottom. */
  foot?: ReactNode;
  className?: string;
}

/**
 * The one stat card used across the admin app (Businesses, business dashboard, analytics, payments, LLM monitor,
 * attendance, campaigns, eval report). Layout from the Businesses overview: bare icon on the left, 15px title,
 * serif value, optional hint / slots. Tint is optional; colour never encodes the metric.
 */
export function StatCard({ icon, title, value, of, hint, trend, href, onClick, actionLabel, pressed, plainValue, tint, side, children, foot, className }: StatCardProps) {
  const inner = (
    <div
      className={cn(
        'site-shadow-block group relative h-full rounded-[22px] px-4 py-3.5 transition-transform duration-200',
        tint ?? 'bg-[var(--bg-card)] ring-1 ring-[var(--border-default)]',
        (href || onClick) && 'hover:-translate-y-0.5',
        pressed && '!ring-2 !ring-site-ink2',
        className,
      )}
    >
      <div className="flex items-start gap-3.5">
        {/* Bare 28px SiteIcon, centred on the 20px title line. */}
        {icon && <SiteIcon icon={icon} className="-mt-1 h-7 w-7 dark:text-zinc-100" />}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="truncate text-[15px] font-medium leading-5 text-site-ink2 dark:text-zinc-100">{title}</div>
            {trend && Number.isFinite(trend.value) ? (
              <span className={cn('inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[12px] font-medium tabular-nums',
                trend.direction === 'up' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400' : 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400')}>
                {trend.direction === 'up' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                {Math.abs(trend.value)}%
              </span>
            ) : href ? (
              <ArrowUpRight className="h-4 w-4 shrink-0 text-site-ink2/50 opacity-0 transition-opacity group-hover:opacity-100" />
            ) : null}
          </div>
          {value !== undefined && (
            <div className={cn('mt-1 truncate text-site-ink2 tabular-nums dark:text-white', plainValue ? 'text-[26px] font-semibold leading-8 min-[1440px]:text-[30px]' : 'font-display text-[30px] leading-none tracking-[-0.02em]')}>
              {value}{of !== undefined && (plainValue
                ? <span className="ml-2 text-[15px] font-normal text-site-ink/60">of {of}</span>
                : <span className="text-[20px] text-site-ink/50 dark:text-zinc-400"> / {of}</span>)}
            </div>
          )}
          {hint && <div className="mt-1.5 truncate text-[14px] text-[var(--text-secondary)]">{hint}</div>}
          {children}
        </div>
        {side}
      </div>
      {foot}
    </div>
  );

  if (onClick) return (
    // The button lies over the card, so the card's own markup stays valid inside it.
    <div className="relative h-full">
      {inner}
      <button type="button" onClick={onClick} aria-label={actionLabel} aria-pressed={pressed} className="absolute inset-0 rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/30 focus-visible:ring-offset-2" />
    </div>
  );

  return href ? (
    <Link href={href} className="block h-full rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/30 focus-visible:ring-offset-2">
      {inner}
    </Link>
  ) : inner;
}
