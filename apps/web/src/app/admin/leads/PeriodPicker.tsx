'use client';

import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { DayPicker, getDefaultClassNames, type DateRange } from 'react-day-picker';
import 'react-day-picker/style.css';
import { CalendarDays, Check, ChevronDown } from 'lucide-react';
import { fieldControl, type FieldSize } from '@/components/ui/fieldStyles';
import { cn } from '@/lib/cn';
import { DURATIONS, type Filters } from './data';

const row = 'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[14px] text-site-ink outline-none hover:bg-site-paper';

/** YYYY-MM-DD in the local timezone (not UTC, which `toISOString` would give a wrong day for near midnight). */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** "24 Nov" or "24 Nov – 2 Dec" (year added only when it isn't the current one). */
function customLabel(from: Date, to: Date): string {
  const now = new Date();
  const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return ymd(from) === ymd(to) ? fmt(from) : `${fmt(from)} – ${fmt(to)}`;
}

/** All time / Today / 7 / 15 / 30 days, or a custom range on a calendar (start ≤ end, not in the future). Writes duration (+ startDate, endDate). */
export function PeriodPicker({ value, onChange, size = 'sm', className }: { value: Pick<Filters, 'duration' | 'startDate' | 'endDate'>; onChange: (patch: Record<string, string | null>) => void; size?: FieldSize; className?: string }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<DateRange | undefined>(value.duration === 'custom' ? { from: new Date(`${value.startDate}T00:00:00`), to: new Date(`${value.endDate}T00:00:00`) } : undefined);
  const [error, setError] = useState('');
  const today = new Date();
  const label = value.duration === 'custom' ? customLabel(new Date(`${value.startDate}T00:00:00`), new Date(`${value.endDate}T00:00:00`)) : DURATIONS.find((d) => d.key === value.duration)?.label ?? 'All time';

  const pick = (patch: Record<string, string | null>) => { setOpen(false); setError(''); onChange(patch); };
  function applyCustom() {
    if (!sel?.from || !sel.to) return setError('Pick a start and an end date.');
    if (sel.from > sel.to) return setError('The start date must be before the end date.');
    if (sel.to > today) return setError('The range can’t end in the future.');
    pick({ duration: 'custom', startDate: ymd(sel.from), endDate: ymd(sel.to) });
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); setError(''); }}>
      <Popover.Trigger aria-label={`Period: ${label}`} className={cn(fieldControl(size), 'flex w-auto min-w-[128px] items-center gap-2 px-3 text-left font-medium', className)}>
        <CalendarDays className="h-4 w-4 shrink-0 text-site-ink/60" aria-hidden="true" />
        <span className="flex-1 truncate">{label}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-site-ink/50" aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="z-[60] w-[296px] rounded-2xl border border-[var(--border-default)] bg-white p-1.5 shadow-card-hover outline-none">
          <button type="button" className={row} onClick={() => pick({ duration: null, startDate: null, endDate: null })}><span className="flex-1">All time</span>{!value.duration && <Check className="h-4 w-4" />}</button>
          {DURATIONS.map((d) => (
            <button key={d.key} type="button" className={row} onClick={() => pick({ duration: d.key, startDate: null, endDate: null })}><span className="flex-1">{d.label}</span>{value.duration === d.key && <Check className="h-4 w-4" />}</button>
          ))}
          <div className="mx-1 my-1.5 h-px bg-[var(--border-default)]" />
          <div className="px-2.5 pt-1 text-[12px] text-site-ink/55">Custom…</div>
          <DayPicker
            mode="range" selected={sel} onSelect={(r) => { setSel(r); setError(''); }} disabled={{ after: today }}
            defaultMonth={sel?.from ?? today} weekStartsOn={1} showOutsideDays
            className="mx-auto px-1 pb-1 text-[13px]"
            classNames={{ caption_label: `${getDefaultClassNames().caption_label} !text-[15px] !font-semibold` }}
            style={{ ['--rdp-accent-color' as string]: '#121318', ['--rdp-accent-background-color' as string]: '#EFE7D9', ['--rdp-day-height' as string]: '34px', ['--rdp-day-width' as string]: '36px', ['--rdp-day_button-height' as string]: '32px', ['--rdp-day_button-width' as string]: '32px', ['--rdp-range_middle-color' as string]: '#121318' }}
          />
          <div className="px-1.5 pb-1">
            <div className="mb-1.5 min-h-[18px] text-[12px] text-site-ink/60" aria-live="polite">
              {error ? <span className="text-red-600">{error}</span> : sel?.from && sel.to ? customLabel(sel.from, sel.to) : 'Pick a start and end date.'}
            </div>
            <button type="button" onClick={applyCustom} className="h-9 w-full rounded-full bg-site-ink text-[14px] font-medium text-white transition-transform hover:-translate-y-px">Apply</button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
