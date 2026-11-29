import type { InputHTMLAttributes, ReactNode } from 'react';
import { buttonClass, type ButtonSize, type ButtonVariant } from './Button';

/** A file picker that looks like a Button: a label wrapping a visually hidden `<input type="file">`. */
export function FileButton({
  children,
  variant = 'secondary',
  size = 'md',
  className,
  disabled,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size' | 'className'> & {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  return (
    <label className={buttonClass(variant, size, `cursor-pointer focus-within:ring-2 focus-within:ring-zinc-900/25 ${disabled ? 'pointer-events-none opacity-50' : ''} ${className ?? ''}`)}>
      {children}
      <input type="file" className="sr-only" disabled={disabled} {...input} />
    </label>
  );
}
