'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import * as Popover from '@radix-ui/react-popover';
import { DayPicker, getDefaultClassNames, type DateRange } from 'react-day-picker';
import 'react-day-picker/style.css';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { ymd, rangeLabel as formatPickedRange, BACKWARDS_MESSAGE } from '@/lib/dateRange';

const panel = 'z-[60] w-[296px] rounded-2xl border border-[var(--border-default)] bg-white p-1.5 shadow-card-hover outline-none';

/**
 * A 6th option alongside the Day/Week/Month/Quarter/Year tabs: pick an
 * explicit start/end date instead of a calendar period. Same DayPicker
 * calendar as the app's existing DateRangePicker, but drives this page's
 * own ?startDate=&endDate= params rather than the today|7|30|90|custom
 * lookback-window model (a different concept — see period.ts's own note).
 */
export function CustomRangePicker({ studioId, active, activeFrom, activeTo }: {
  studioId: string;
  active: boolean;
  activeFrom?: string;
  activeTo?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<DateRange | undefined>(
    activeFrom && activeTo ? { from: new Date(`${activeFrom}T00:00:00`), to: new Date(`${activeTo}T00:00:00`) } : undefined,
  );
  const [error, setError] = useState('');
  const today = new Date();

  function apply() {
    if (!sel?.from || !sel.to) return setError('Pick a start and an end date.');
    if (sel.from > sel.to) return setError(BACKWARDS_MESSAGE);
    if (sel.to > today) return setError('The range can’t end in the future.');
    setOpen(false);
    setError('');
    router.push(`/admin/studios/${studioId}/kpi?startDate=${ymd(sel.from)}&endDate=${ymd(sel.to)}`);
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); setError(''); }}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn(
            'flex items-center gap-1.5 rounded-full border border-zinc-200/70 bg-white px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
            active ? 'text-site-ink2' : 'text-site-ink/55 hover:text-site-ink2',
          )}
        >
          <CalendarDays className="h-3.5 w-3.5" />
          {active && activeFrom && activeTo ? formatPickedRange(new Date(`${activeFrom}T00:00:00`), new Date(`${activeTo}T00:00:00`)) : 'Custom'}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className={panel}>
          <DayPicker
            mode="range" selected={sel} onSelect={(r) => { setSel(r); setError(''); }} disabled={{ after: today }}
            defaultMonth={sel?.from ?? today} weekStartsOn={1} showOutsideDays
            className="mx-auto px-1 pb-1 text-[14px]"
            classNames={{ caption_label: `${getDefaultClassNames().caption_label} !text-[15px] !font-semibold` }}
            style={{ ['--rdp-accent-color' as string]: '#121318', ['--rdp-accent-background-color' as string]: '#EFE7D9', ['--rdp-day-height' as string]: '34px', ['--rdp-day-width' as string]: '36px', ['--rdp-day_button-height' as string]: '32px', ['--rdp-day_button-width' as string]: '32px', ['--rdp-range_middle-color' as string]: '#121318' }}
          />
          <div className="px-1.5 pb-1">
            <div className="mb-1.5 min-h-[18px] text-[13px] text-site-ink/60" aria-live="polite">
              {error ? <span className="text-red-600">{error}</span> : sel?.from && sel.to ? formatPickedRange(sel.from, sel.to) : 'Pick a start and end date.'}
            </div>
            <Button onClick={apply} className="w-full">Apply</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
