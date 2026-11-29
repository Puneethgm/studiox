'use client';

// The Calendar view: one month as a grid, Monday first. A name carries a dot for the birthday message of THAT year's birthday
// (matched by customer and by the date in the month shown), so last year's message never counts. Up to three names a day, then
// "+N more", which opens a popover listing every one. Clicking a name opens the customer's small sheet (page: BirthdaysView).
// Below 640px the calendar is replaced by the Next 30 days list (BirthdaysView).

import * as Popover from '@radix-ui/react-popover';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { cn } from '@/lib/cn';
import {
  DOT_LABEL, WEEKDAYS, approvalIndex, birthdaysByDay, dayText, displayName, dotOf, messageFor, messageStatusLabel, monthCells, monthTitle, parseYmd, shiftMonth,
  type BirthdayApproval, type Dot as DotKind, type LeadBirthday,
} from './logic';
import { Dot } from './parts';

const LEGEND: DotKind[] = ['none', 'pending', 'approved', 'sent', 'closed'];
const SHOWN = 3;

export function BirthdayCalendar({ birthdays, rows, today, year, month, onMonth, onOpen }: {
  birthdays: LeadBirthday[];
  rows: BirthdayApproval[];
  /** Today in the business's time zone, "YYYY-MM-DD". */
  today: string;
  year: number;
  month: number;
  /** null = back to the current month. */
  onMonth: (next: { y: number; m: number } | null) => void;
  onOpen: (b: LeadBirthday, ymd: string) => void;
}) {
  const index = useMemo(() => approvalIndex(rows), [rows]);
  const byDay = useMemo(() => birthdaysByDay(birthdays, year, month), [birthdays, year, month]);
  const cells = useMemo(() => monthCells(year, month), [year, month]);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const title = monthTitle(year, month);
  const step = (by: number) => onMonth(shiftMonth(year, month, by));

  return (
    <div className="border-t border-[var(--border-default)]">
      <div className="flex items-center gap-2 px-4 py-3">
        <h2 aria-live="polite" className="mr-auto font-display text-[22px] font-normal leading-tight tracking-[-0.01em] text-site-ink2">{title}</h2>
        <Button variant="secondary" size="md" onClick={() => onMonth(null)}>Today</Button>
        <IconButton size="md" label="Previous month" onClick={() => step(-1)} className="border border-[var(--border-default)] bg-white hover:bg-site-paper [&>svg]:h-[18px] [&>svg]:w-[18px]"><ChevronLeft /></IconButton>
        <IconButton size="md" label="Next month" onClick={() => step(1)} className="border border-[var(--border-default)] bg-white hover:bg-site-paper [&>svg]:h-[18px] [&>svg]:w-[18px]"><ChevronRight /></IconButton>
      </div>

      <div role="grid" aria-label={title} className="border-t border-[var(--border-default)]">
        <div role="row" className="grid grid-cols-7 border-b border-[var(--border-default)]">
          {WEEKDAYS.map((w) => <div key={w} role="columnheader" className="px-3 py-2 text-[14px] text-site-ink/60">{w}</div>)}
        </div>
        {weeks.map((week, wi) => (
          <div key={wi} role="row" className="grid grid-cols-7">
            {week.map((ymd, ci) => ymd
              ? <DayCell key={ymd} ymd={ymd} people={byDay.get(ymd) ?? []} index={index} isToday={ymd === today} onOpen={onOpen} />
              : <div key={`b${ci}`} role="gridcell" aria-hidden="true" className="min-h-[132px] border-b border-r border-[var(--border-default)] bg-site-ink/[.025] last:border-r-0 [&:nth-child(7)]:border-r-0" />)}
          </div>
        ))}
      </div>

      <ul aria-label="What the dot beside a name means" className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/70">
        {LEGEND.map((k) => <li key={k} className="flex items-center gap-2"><Dot kind={k} />{DOT_LABEL[k]}</li>)}
      </ul>
    </div>
  );
}

/** A name with its dot, as a button. The label says the status in words (the dot is decoration). */
function NameButton({ person, ymd, index, onOpen, className }: { person: LeadBirthday; ymd: string; index: Map<string, BirthdayApproval>; onOpen: (b: LeadBirthday, ymd: string) => void; className?: string }) {
  const msg = messageFor(index, person.leadId, ymd);
  const name = displayName(person.name);
  return (
    <button
      type="button"
      title={`${name}: ${messageStatusLabel(msg)}`}
      aria-label={`${name}, birthday message: ${messageStatusLabel(msg).toLowerCase()}`}
      onClick={() => onOpen(person, ymd)}
      className={cn('flex w-full items-center gap-2 rounded-[8px] px-1.5 py-1 text-left text-[14px] leading-5 text-site-ink2 outline-none transition-colors hover:bg-site-ink/[.06] focus-visible:ring-2 focus-visible:ring-site-ink/30', className)}
    >
      <Dot kind={dotOf(msg)} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
    </button>
  );
}

function DayCell({ ymd, people, index, isToday, onOpen }: { ymd: string; people: LeadBirthday[]; index: Map<string, BirthdayApproval>; isToday: boolean; onOpen: (b: LeadBirthday, ymd: string) => void }) {
  const [more, setMore] = useState(false);
  const day = parseYmd(ymd)?.d ?? 0;
  const rest = people.length - SHOWN;
  return (
    <div role="gridcell" className="min-h-[132px] min-w-0 border-b border-r border-[var(--border-default)] p-1.5 [&:nth-child(7)]:border-r-0">
      <div className="px-1.5 pb-1">
        <span className={cn('inline-grid h-6 min-w-6 place-items-center rounded-full text-[14px] tabular-nums', isToday ? 'bg-[var(--accent,#121318)] px-1 font-medium text-[var(--accent-ink,#fff)]' : 'text-site-ink/70')} aria-label={isToday ? `${day}, today` : undefined}>{day}</span>
      </div>
      <div className="space-y-0.5">
        {people.slice(0, SHOWN).map((p) => <NameButton key={p.leadId} person={p} ymd={ymd} index={index} onOpen={onOpen} />)}
        {rest > 0 && (
          <Popover.Root open={more} onOpenChange={setMore}>
            <Popover.Trigger asChild>
              <button type="button" aria-label={`Show all ${people.length} birthdays on ${dayText(ymd)}`} className="w-full rounded-[8px] px-1.5 py-1 text-left text-[13px] leading-5 text-site-ink/70 outline-none transition-colors hover:bg-site-ink/[.06] hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30">
                +{rest} more
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="z-[140] w-[min(300px,calc(100vw-24px))] rounded-[16px] border border-site-ink/[0.07] bg-white p-2 shadow-card-hover outline-none">
                <p className="px-2 pb-1.5 pt-1 text-[14px] font-medium text-site-ink2">{dayText(ymd)} · {people.length} birthdays</p>
                <ul className="max-h-[320px] space-y-0.5 overflow-y-auto">
                  {people.map((p) => (
                    <li key={p.leadId}><NameButton person={p} ymd={ymd} index={index} onOpen={(b, d) => { setMore(false); onOpen(b, d); }} /></li>
                  ))}
                </ul>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
      </div>
    </div>
  );
}
