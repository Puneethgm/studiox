'use client';

import { ChevronLeft, ChevronRight, Globe, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { readableOn } from '@/lib/brand';
import { cn } from '@/lib/cn';
import { MESSAGES } from './logic';
import { dayLabel, zoneName, type SlotDay } from './slots';

const CHIP = 'rounded-[10px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#030302] focus-visible:ring-offset-1';
const IDLE = 'border-[#030302]/[.12] bg-white hover:border-[#030302]/30';

/** Dates as chips, then that day's times. `onBooked` gets the booked day and time in words. */
export function TimePicker({ days, zone, brand, leadId, onBooked }: {
  days: SlotDay[];
  /** The business's zone, when it has one: named under the times. */
  zone: string | undefined;
  brand: string;
  leadId: string;
  onBooked: (when: string) => void;
}) {
  const [date, setDate] = useState(days[0]!.date);
  const [time, setTime] = useState('');
  const [booking, setBooking] = useState(false);
  const [failed, setFailed] = useState(false);
  const day = days.find((d) => d.date === date) ?? days[0]!;

  // The arrows (wide screens) move the date row and grey out at its ends.
  const row = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ start: true, end: false });
  const read = () => {
    const el = row.current;
    if (el) setEnds({ start: el.scrollLeft <= 1, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 });
  };
  useEffect(() => {
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  const page = (direction: 1 | -1) => row.current?.scrollBy({ left: direction * row.current.clientWidth * 0.8, behavior: 'smooth' });

  const selected = { background: brand, color: readableOn(brand), borderColor: brand };

  async function confirm() {
    if (!time || booking) return;
    setBooking(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/v1/public/leads/${encodeURIComponent(leadId)}/trial-slot`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot: `${day.date} ${time}` }), // the business's own wall-clock time
      });
      if (!res.ok) throw new Error(String(res.status));
      onBooked(`${dayLabel(day)}, ${time}`);
    } catch {
      setFailed(true);
      setBooking(false);
    }
  }

  const arrow = (direction: 1 | -1, off: boolean) => (
    <button
      type="button"
      onClick={() => page(direction)}
      disabled={off}
      aria-label={direction < 0 ? 'Earlier dates' : 'Later dates'}
      className={cn(CHIP, IDLE, 'hidden h-16 w-7 shrink-0 place-items-center disabled:opacity-35 disabled:hover:border-[#030302]/[.12] min-[480px]:grid')}
    >
      {direction < 0 ? <ChevronLeft aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
    </button>
  );

  return (
    <div className="text-left">
      <h2 className="text-[16px] !font-semibold leading-6">Pick a time</h2>
      <div className="mt-3 flex items-center gap-1.5">
        {arrow(-1, ends.start)}
        <div ref={row} onScroll={read} role="group" aria-label="Date" className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto py-0.5">
          {days.map((d, i) => {
            const on = d.date === day.date;
            const showMonth = i === 0 || d.month !== days[i - 1]!.month;
            return (
              <button
                key={d.date}
                type="button"
                aria-pressed={on}
                aria-label={dayLabel(d)}
                disabled={booking}
                onClick={() => { setDate(d.date); setTime(''); setFailed(false); }}
                className={cn(CHIP, !on && IDLE, 'flex h-16 w-14 shrink-0 flex-col items-center justify-center leading-none')}
                style={on ? selected : undefined}
              >
                <span className="text-[12px] opacity-70">{d.weekday}</span>
                <span className="mt-1 text-[17px] font-semibold tabular-nums">{d.day}</span>
                {showMonth && <span className="mt-0.5 text-[10px] opacity-70">{d.month}</span>}
              </button>
            );
          })}
        </div>
        {arrow(1, ends.end)}
      </div>

      <div role="group" aria-label="Time" className="mt-4 grid grid-cols-3 gap-2 min-[480px]:grid-cols-4">
        {day.times.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={t === time}
            disabled={booking}
            onClick={() => { setTime(t); setFailed(false); }}
            className={cn(CHIP, t !== time && IDLE, 'h-10 text-[15px] tabular-nums')}
            style={t === time ? selected : undefined}
          >
            {t}
          </button>
        ))}
      </div>
      {zone && (
        <p className="mt-3 flex items-center gap-2 text-[13px] leading-5 text-[#6B6862]">
          <Globe aria-hidden="true" className="h-4 w-4 shrink-0" />
          Times are in {zoneName(zone, day.date)}
        </p>
      )}

      {failed && <p role="alert" className="mt-4 rounded-[10px] bg-rose-50 px-3.5 py-2.5 text-[13px] leading-5 text-rose-800">{MESSAGES.slot}</p>}
      <button
        type="button"
        onClick={() => void confirm()}
        disabled={!time || booking}
        aria-busy={booking}
        className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-[10px] px-3 text-[15px] font-semibold transition-opacity hover:opacity-[.92] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#030302] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        style={{ background: brand, color: readableOn(brand) }}
      >
        {booking && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
        {booking ? 'Booking…' : time ? `Confirm ${dayLabel(day)}, ${time}` : 'Confirm a time'}
      </button>
    </div>
  );
}
