'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import * as Popover from '@radix-ui/react-popover';
import { DayPicker, getDefaultClassNames, type DateRange } from 'react-day-picker';
import 'react-day-picker/style.css';
import { CalendarDays, Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { BACKWARDS_MESSAGE, PRESET_KEYS, presetLabel, rangeHref, rangeLabel, ymd, type Range } from '@/lib/dateRange';

// Icon-only below `sm` (the label and chevron hide), so the gap only applies from `sm` up.
const trigger = 'max-w-[46vw] gap-0 px-3 sm:max-w-none sm:gap-2 sm:px-3.5';
const panel = 'z-[60] rounded-2xl border border-[var(--border-default)] bg-white p-1.5 shadow-card-hover outline-none';
const row = 'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[15px] text-site-ink outline-none hover:bg-site-paper focus-visible:bg-site-paper';

/**
 * Presets (Today / 7 / 30 / 90 days) and a custom range calendar; one range drives the whole page.
 * Lives in the URL (`?range=` or `?from=&to=`); `basePath`/`keep` say which page and which other params to keep.
 * Esc closes it; an invalid range shows an inline message.
 */
export function DateRangePicker({ range, basePath, keep, daySuffix }: { range: Range; basePath: string; keep?: Record<string, string | undefined>; daySuffix?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<DateRange | undefined>(range.key === 'custom' ? { from: new Date(`${range.from}T00:00:00`), to: new Date(`${range.to}T00:00:00`) } : undefined);
  const [error, setError] = useState('');
  const today = new Date();

  const apply = (r: Range) => { setOpen(false); setError(''); router.push(rangeHref(r, basePath, keep, daySuffix)); };
  function applyCustom() {
    if (!sel?.from || !sel.to) return setError('Pick a start and an end date.');
    if (sel.from > sel.to) return setError(BACKWARDS_MESSAGE);
    if (sel.to > today) return setError('The range can’t end in the future.');
    apply({ key: 'custom', from: ymd(sel.from), to: ymd(sel.to), label: rangeLabel(sel.from, sel.to), days: 0 });
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); setError(''); }}>
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          className={trigger}
          aria-label={`Date range: ${range.label}`}
          leftIcon={<CalendarDays className="h-4 w-4 shrink-0" />}
          rightIcon={<ChevronDown className="hidden h-4 w-4 shrink-0 opacity-60 sm:block" />}
        >
          <span className="hidden sm:inline">{range.label}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className={cn(panel, 'w-[296px]')}>
          {PRESET_KEYS.map((k) => (
            <button key={k} type="button" className={row} onClick={() => apply({ key: k, from: '', to: '', label: presetLabel(k), days: 0 })}>
              <span className="flex-1">{presetLabel(k)}</span>
              {range.key === k && <Check className="h-4 w-4" />}
            </button>
          ))}
          <div className="mx-1 my-1.5 h-px bg-[var(--border-default)]" />
          <div className="px-2.5 pt-1 text-[13px] text-site-ink/55">Custom range</div>
          <DayPicker
            mode="range" selected={sel} onSelect={(r) => { setSel(r); setError(''); }} disabled={{ after: today }}
            defaultMonth={sel?.from ?? today} weekStartsOn={1} showOutsideDays
            className="mx-auto px-1 pb-1 text-[14px]"
            classNames={{ caption_label: `${getDefaultClassNames().caption_label} !text-[15px] !font-semibold` }}
            style={{ ['--rdp-accent-color' as string]: '#121318', ['--rdp-accent-background-color' as string]: '#EFE7D9', ['--rdp-day-height' as string]: '34px', ['--rdp-day-width' as string]: '36px', ['--rdp-day_button-height' as string]: '32px', ['--rdp-day_button-width' as string]: '32px', ['--rdp-range_middle-color' as string]: '#121318' }}
          />
          <div className="px-1.5 pb-1">
            <div className="mb-1.5 min-h-[18px] text-[13px] text-site-ink/60" aria-live="polite">
              {error ? <span className="text-red-600">{error}</span> : sel?.from && sel.to ? rangeLabel(sel.from, sel.to) : 'Pick a start and end date.'}
            </div>
            <Button onClick={applyCustom} className="w-full">Apply</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
