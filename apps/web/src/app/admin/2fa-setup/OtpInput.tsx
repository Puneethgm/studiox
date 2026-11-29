'use client';

import { forwardRef, useImperativeHandle, useRef } from 'react';
import { cn } from '@/lib/cn';

export interface OtpHandle { focus: (i?: number) => void }

/** Six separate digit boxes: numeric only, paste fills all six, backspace/arrow keys move, calls onComplete at 6 digits. */
export const OtpInput = forwardRef<OtpHandle, {
  value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean; invalid?: boolean; autoFocus?: boolean; label?: string;
}>(function OtpInput({ value, onChange, onComplete, disabled, invalid, autoFocus, label = 'Digit' }, ref) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  useImperativeHandle(ref, () => ({ focus: (i = 0) => boxes.current[Math.max(0, Math.min(5, i))]?.focus() }));
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');

  function commit(next: string, focusAt: number) {
    onChange(next);
    if (next.length === 6) onComplete?.(next);
    else boxes.current[Math.min(focusAt, 5)]?.focus();
  }

  return (
    <div role="group" aria-label="6-digit code" className="grid grid-cols-6 gap-2 sm:gap-2.5">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { boxes.current[i] = el; }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`${label} ${i + 1} of 6`}
          aria-invalid={invalid || undefined}
          autoFocus={autoFocus && i === 0}
          disabled={disabled}
          value={d}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const ch = e.target.value.replace(/\D/g, '').slice(-1);
            if (!ch) return;
            commit((value.slice(0, i).padEnd(i, ' ') + ch + value.slice(i + 1)).replace(/ /g, '').slice(0, 6), i + 1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace') {
              e.preventDefault();
              if (d) onChange(value.slice(0, i) + value.slice(i + 1));
              else if (i > 0) { onChange(value.slice(0, i - 1) + value.slice(i)); boxes.current[i - 1]?.focus(); }
            } else if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); boxes.current[i - 1]?.focus(); }
            else if (e.key === 'ArrowRight' && i < 5) { e.preventDefault(); boxes.current[i + 1]?.focus(); }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
            if (!pasted) return;
            e.preventDefault();
            commit(pasted, pasted.length);
            if (pasted.length < 6) boxes.current[pasted.length]?.focus();
          }}
          className={cn(
            'h-[52px] min-w-0 rounded-[10px] border bg-white text-center font-sans text-[20px] tabular-nums text-site-ink outline-none transition-[border-color,box-shadow] duration-200 disabled:opacity-60',
            invalid ? 'border-red-500 focus:ring-4 focus:ring-red-500/15' : 'border-slate-200 hover:border-slate-300 focus:border-site-ink focus:ring-4 focus:ring-site-ink/[.06]',
          )}
        />
      ))}
    </div>
  );
});
