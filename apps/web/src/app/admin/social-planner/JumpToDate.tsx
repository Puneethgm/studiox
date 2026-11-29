'use client';

import * as Popover from '@radix-ui/react-popover';
import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { Button } from '@/components/ui/Button';
import { parseDay } from '@/lib/datetime';
import { dayName } from './data';
import { todayIn, ymdIn } from './zone';

/**
 * "Jump to date": a month calendar with a small dot on every day that has a post. Picking a day with posts hands it
 * to `onPick` (the list scrolls to that day's group); a day with none says so and stays open.
 */
export function JumpToDate({ days, tz, onPick }: { days: string[]; tz?: string; onPick: (day: string) => void }) {
  const [open, setOpen] = useState(false);
  const [none, setNone] = useState<Date | null>(null);
  const today = todayIn(tz);
  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setNone(null); }}>
      <Popover.Trigger asChild>
        <Button variant="secondary" size="lg" leftIcon={<CalendarDays className="h-4 w-4" />} className="max-sm:w-full">Jump to date</Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="z-[60] rounded-2xl border border-[var(--border-default)] bg-white p-2 shadow-card-hover outline-none">
          <DayPicker
            mode="single" defaultMonth={today} weekStartsOn={1}
            modifiers={{ hasPosts: days.map(parseDay) }}
            modifiersClassNames={{ hasPosts: "relative after:pointer-events-none after:absolute after:bottom-1 after:left-1/2 after:h-1 after:w-1 after:-translate-x-1/2 after:rounded-full after:bg-site-ink after:content-['']" }}
            onSelect={(d) => {
              if (!d) return;
              const key = ymdIn(d);
              if (days.includes(key)) { setNone(null); setOpen(false); onPick(key); } else setNone(d);
            }}
            style={{ ['--rdp-accent-color' as string]: '#121318', ['--rdp-accent-background-color' as string]: '#EFE7D9' }}
          />
          <p role="status" className="min-h-5 px-3 pb-1.5 text-[13px] text-site-ink/60">{none ? `No posts on ${dayName(none, today)}.` : 'Days with a dot have posts.'}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
