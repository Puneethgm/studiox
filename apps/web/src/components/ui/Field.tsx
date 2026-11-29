import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { fieldShell, type FieldSize } from './fieldStyles';
import { Switch } from './Switch';

export { fieldShell };

/** Label + control + hint + error. `children` receives the generated id. */
export function Field({
  label,
  optional,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 flex items-baseline gap-1.5 text-[14px] font-medium text-[var(--text-primary)]">
        {label}
        {optional && <span className="text-[12px] font-normal text-[var(--text-secondary)]">Optional</span>}
      </label>
      {children(id, describedBy)}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[13px] font-medium text-red-600 dark:text-red-400">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-[var(--text-secondary)]">{hint}</p>
      ) : null}
    </div>
  );
}

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  invalid?: boolean;
  /** Fixed text or node inside the field, before the input (e.g. the `1herosocial.ai/l/` chip). */
  prefix?: ReactNode;
  /** Node inside the field, after the input (e.g. an availability badge). */
  suffix?: ReactNode;
  shellClassName?: string;
  /** 44px (default for TextField) or 40px. */
  fieldSize?: FieldSize;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { invalid, prefix, suffix, shellClassName, fieldSize = 'lg', className, ...rest },
  ref,
) {
  return (
    <div className={cn(fieldShell(fieldSize, invalid), shellClassName)}>
      {prefix}
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn('h-full min-w-0 flex-1 bg-transparent px-3.5 outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-600', prefix ? 'pl-1' : '', className)}
        suppressHydrationWarning
        {...rest}
      />
      {suffix}
    </div>
  );
});

/** A settings-style switch row: 14px title, 13px grey line, switch on the right. */
export function SwitchRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-[14px] font-medium text-[var(--text-primary)]">{title}</span>
        <span className="mt-0.5 block text-[14px] leading-snug text-[var(--text-secondary)]">{description}</span>
      </label>
      <Switch id={id} checked={checked} onChange={onChange} />
    </div>
  );
}
