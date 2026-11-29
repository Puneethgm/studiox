import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { fieldControl, type FieldSize } from './fieldStyles';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  /** 40px (default) or 44px. Not the HTML `size` attribute. */
  fieldSize?: FieldSize;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, fieldSize = 'md', ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(fieldControl(fieldSize, invalid), 'px-3.5', className)}
      suppressHydrationWarning
      {...rest}
    />
  );
});
