import type { ReactNode } from 'react';
import { Field, TextField } from '@/components/ui/Field';

/** Fields in a card sit side by side while each gets at least 240px, then stack (so 390px phones get one column). */
export const FIELD_GRID = 'grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-6 gap-y-4';

/** A plain number field with its unit inside the field ("seconds", "days"); the value itself stays unit-free. */
export function NumberField({ label, unit, value, onChange, error, hint }: {
  label: string; unit: string; value: string; onChange: (value: string) => void; error?: string; hint?: ReactNode;
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(id, describedBy) => (
        <TextField
          id={id} aria-describedby={describedBy} fieldSize="dense" inputMode="numeric" autoComplete="off"
          value={value} onChange={(e) => onChange(e.target.value)} invalid={!!error}
          suffix={<span className="shrink-0 pr-3.5 text-[14px] text-[var(--text-secondary)]">{unit}</span>}
        />
      )}
    </Field>
  );
}

/** The inline message for a whole number outside `min`..`max` (no `max` = no upper limit), or undefined when it's fine. */
export function checkWhole(value: string, min: number, max?: number): string | undefined {
  const n = Number(value.trim());
  if (/^\d+$/.test(value.trim()) && n >= min && (max === undefined || n <= max)) return undefined;
  return max === undefined ? `Enter a whole number, ${min} or more.` : `Enter a whole number from ${min} to ${max}.`;
}
