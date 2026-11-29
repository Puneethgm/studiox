'use client';

import * as Popover from '@radix-ui/react-popover';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { fieldControl } from '@/components/ui/fieldStyles';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';
import { parseDay } from '@/lib/datetime';
import { dayName } from './data';
import { todayIn, zoneLabel } from './zone';

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const pad = (n: number) => String(n).padStart(2, '0');
const TIMES = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);

/** The local zone's short name ("IST", "GMT+5:30"), for "Posts at 09:00 IST". */
const zone = () => new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? '';

/** Next 15-minute slot at least 30 minutes from now. */
export function nextSlot(now = new Date()): { date: string; time: string } {
  const t = new Date(now.getTime() + 30 * 60000);
  t.setMinutes(Math.ceil(t.getMinutes() / 15) * 15, 0, 0);
  return { date: ymd(t), time: `${pad(t.getHours())}:${pad(t.getMinutes())}` };
}

/**
 * A date (calendar popover, from today) and a time (15-minute steps). In the admin's own time zone, or in `timeZone` (a
 * business's) when given: today and the hint then follow that zone, and the zone is always named.
 */
export function DateTimeField({ labelId, date, time, onChange, error, timeZone, verb = 'Posts at', hideLegend, hint, compact }: {
  labelId: string; date: string; time: string; onChange: (v: { date: string; time: string }) => void; error?: string; timeZone?: string;
  /** The hint's verb: "Posts at 09:00" (the default) or "Sends at 09:00" (Broadcasts). */
  verb?: string;
  /** The "When" label is read by screen readers only (the caller shows its own heading). */
  hideLegend?: boolean;
  /** The line under the fields, instead of the usual one. */
  hint?: string;
  /** 36px fields with 13px text (the Inbox), not 44px. */
  compact?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const today = timeZone ? todayIn(timeZone) : new Date();
  today.setHours(0, 0, 0, 0);
  const selected = date ? parseDay(date) : undefined;
  const times = time && !TIMES.includes(time) ? [...TIMES, time].sort() : TIMES; // keep an old post's odd time (09:07) selectable

  return (
    <fieldset aria-labelledby={labelId}>
      <legend id={labelId} className={cn(hideLegend ? 'sr-only' : 'mb-1.5 text-[14px] font-medium text-slate-700')}>When</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-2">
        <div>
          <label htmlFor={`${id}-date`} className="sr-only">Date</label>
          <Popover.Root open={open} onOpenChange={setOpen}>
            <Popover.Trigger asChild>
              <button
                id={`${id}-date`} type="button" aria-haspopup="dialog"
                className={cn(fieldControl(compact ? 'dense' : 'lg', !!error), 'flex items-center gap-2 px-3.5 text-left', compact ? 'text-[13px]' : 'text-[15px]', !selected && 'text-zinc-400')}
              >
                <CalendarDays className="h-4 w-4 shrink-0 text-site-ink/55" aria-hidden="true" />
                <span className="truncate">{selected ? dayName(selected, timeZone ? today : new Date()) : 'Pick a date'}</span>
                {compact && <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-site-ink/55" aria-hidden="true" />}
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              {/* z-[140]: above the sheet (the shared Dialog is z-[100]). */}
              <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="z-[140] rounded-2xl border border-[var(--border-default)] bg-white p-2 shadow-card-hover outline-none">
                <DayPicker
                  mode="single" selected={selected} defaultMonth={selected ?? today} disabled={{ before: today }} weekStartsOn={1}
                  onSelect={(d) => { if (d) { onChange({ date: ymd(d), time }); setOpen(false); } }}
                  style={{ ['--rdp-accent-color' as string]: '#121318', ['--rdp-accent-background-color' as string]: '#EFE7D9' }}
                />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>
        <div>
          <label htmlFor={`${id}-time`} className="sr-only">Time</label>
          <Select id={`${id}-time`} fieldSize={compact ? 'dense' : 'lg'} className={compact ? 'text-[13px]' : 'text-[15px]'} value={time} invalid={!!error} onChange={(e) => onChange({ date, time: e.target.value })}>
            <option value="">Time</option>
            {times.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </div>
      </div>
      {error && <p role="alert" className="mt-1.5 text-[14px] text-red-600">{error}</p>}
      {hint ? <p className="mt-1.5 text-[12px] text-site-ink/60">{hint}</p> : timeZone ? <p className="mt-1.5 text-[13px] text-site-ink/60">{date && time ? `${verb} ${time}` : 'Times are in'} · {zoneLabel(timeZone)}</p>
        : !error && date && time ? <p className="mt-1.5 text-[13px] text-site-ink/60">{verb} {time} {zone()}</p> : null}
    </fieldset>
  );
}
