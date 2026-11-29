import { forwardRef, type SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { fieldControl, type FieldSize } from './fieldStyles';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
  fieldSize?: FieldSize;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, invalid, fieldSize = 'md', children, ...rest },
  ref,
) {
  return (
    <select
      ref={ref}
      className={cn(
        fieldControl(fieldSize, invalid),
        'appearance-none bg-no-repeat pl-3.5 pr-9',
        'bg-[url("data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%2024%2024%22%20fill=%22none%22%20stroke=%22%2364748b%22%20stroke-width=%222%22%20stroke-linecap=%22round%22%20stroke-linejoin=%22round%22%3E%3Cpolyline%20points=%226%209%2012%2015%2018%209%22%3E%3C/polyline%3E%3C/svg%3E")] bg-[length:1rem_1rem] bg-[position:right_0.625rem_center]',
        className,
      )}
      suppressHydrationWarning
      {...rest}
    >
      {children}
    </select>
  );
});
