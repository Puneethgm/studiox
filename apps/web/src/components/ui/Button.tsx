import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { glassWhite } from './glass';

// `glass` = the website's white glass CTA, for buttons that sit on a sky / photo / hero surface (see glass.tsx).
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger' | 'glass';
export type ButtonSize = 'sm' | 'md' | 'lg';

// 1herosocial design system: pill buttons. Primary = the account accent (ink by default, like
// the website's black "Get started"); secondary = white with a hairline border; all share one soft shadow.
const SOFT_SHADOW = 'shadow-[0_1px_2px_rgba(0,0,0,0.06),0_1px_1px_rgba(0,0,0,0.04)] dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.09)]';

const variantClasses: Record<ButtonVariant, string> = {
  primary: cn(
    'bg-[var(--accent,#121318)] text-[var(--accent-ink,#fff)]',
    SOFT_SHADOW,
    'hover:opacity-90',
    'active:scale-[0.98]',
  ),
  secondary: cn(
    'bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800',
    SOFT_SHADOW,
    'hover:bg-zinc-50 hover:border-zinc-300 dark:hover:bg-zinc-800/50',
    'active:scale-[0.98]',
  ),
  ghost: cn(
    'bg-transparent text-zinc-600 dark:text-zinc-400',
    'hover:bg-zinc-100 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white',
    'active:scale-[0.98]',
  ),
  outline: cn(
    'bg-transparent text-zinc-800 dark:text-zinc-200',
    'border border-zinc-200 dark:border-zinc-800',
    'hover:bg-zinc-50 dark:hover:bg-zinc-900/50 hover:border-zinc-300 dark:hover:border-zinc-700',
    'active:scale-[0.98]',
  ),
  glass: glassWhite,
  danger: cn(
    'bg-red-600 text-white',
    SOFT_SHADOW,
    'hover:bg-red-700',
    'active:scale-[0.98]',
  ),
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3.5 text-[14px] gap-1.5 rounded-full',
  md: 'h-9 px-4 text-sm gap-2 rounded-full',
  lg: 'h-11 px-6 text-[15px] gap-2 rounded-full',
};

const BASE_CLASS = cn(
  'inline-flex items-center justify-center font-medium whitespace-nowrap select-none',
  'transition-all duration-150',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/25 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-white/30 dark:focus-visible:ring-offset-slate-950',
  'disabled:pointer-events-none disabled:opacity-50',
);

/** The button look as a class string, for `<Link>` / `<a>` that must look exactly like a Button. */
export const buttonClass = (variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) =>
  cn(BASE_CLASS, variantClasses[variant], sizeClasses[size], className);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    leftIcon,
    rightIcon,
    children,
    className,
    type = 'button',
    disabled,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={buttonClass(variant, size, className)}
      suppressHydrationWarning
      {...rest}
    >
      {loading ? <Spinner className="h-4 w-4" /> : leftIcon ? <span className="flex shrink-0 items-center">{leftIcon}</span> : null}
      {children && <span>{children}</span>}
      {!loading && rightIcon && <span className="flex shrink-0 items-center">{rightIcon}</span>}
    </button>
  );
});

function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn('animate-spin', className)} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
      <path d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="opacity-75" />
    </svg>
  );
}
