import Link from 'next/link';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Required: icon-only buttons have no visible text. Also used as the tooltip. */
  label: string;
  /** The glyph: a plain lucide icon (14-18px), no tile, no colour. */
  children: ReactNode;
  size?: 'sm' | 'md';
  tone?: 'default' | 'danger' | 'success';
  /** Renders a link instead of a button (e.g. "open in new tab"). */
  href?: string;
  target?: string;
}

/** Icon-only round button: a 32px (sm) or 36px (md) hit area that gains a soft background on hover. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, children, size = 'sm', tone = 'default', href, target, className, type = 'button', ...rest },
  ref,
) {
  const cls = cn(
    'inline-grid shrink-0 place-items-center rounded-full text-site-ink2/70 transition-colors duration-150',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink2/25 active:scale-[.96] disabled:pointer-events-none disabled:opacity-50',
    'dark:text-zinc-300 [&>svg]:h-4 [&>svg]:w-4',
    tone === 'danger' && 'hover:bg-red-500/10 hover:text-red-600',
    tone === 'success' && 'text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400',
    tone === 'default' && 'hover:bg-site-ink2/[.06] hover:text-site-ink2 dark:hover:bg-white/10 dark:hover:text-white',
    size === 'sm' ? 'h-8 w-8' : 'h-9 w-9',
    className,
  );
  if (href) {
    return (
      <Link href={href} target={target} rel={target === '_blank' ? 'noopener noreferrer' : undefined} aria-label={label} title={label} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <button ref={ref} type={type} aria-label={label} title={label} className={cls} suppressHydrationWarning {...rest}>
      {children}
    </button>
  );
});
