'use client';

// The Next 30 days view: the people with a birthday in the next 30 days, grouped by day ("Tomorrow · Thu 26 Nov"), each with this
// year's message status. Built from the calendar data, no extra request. It is also what the calendar shows below 640px.

import { useMemo } from 'react';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { UPCOMING_DAYS, approvalIndex, dateLabel, displayName, messageFor, upcoming, type BirthdayApproval, type LeadBirthday } from './logic';
import { StatusPill } from './parts';

export function UpcomingList({ birthdays, rows, today, onOpen }: { birthdays: LeadBirthday[]; rows: BirthdayApproval[]; today: string; onOpen: (b: LeadBirthday, ymd: string) => void }) {
  const index = useMemo(() => approvalIndex(rows), [rows]);
  const groups = useMemo(() => upcoming(birthdays, today), [birthdays, today]);

  if (groups.length === 0) {
    return (
      <div className="border-t border-[var(--border-default)] px-6 py-16 text-center">
        <h3 className="text-[15px] font-semibold text-site-ink2">No birthdays in the next {UPCOMING_DAYS} days.</h3>
        <p className="mx-auto mt-1.5 max-w-sm text-[14px] text-site-ink/60">Customers with a birthday coming up will be listed here.</p>
      </div>
    );
  }
  return (
    <div className="border-t border-[var(--border-default)]">
      {groups.map((g) => (
        <section key={g.ymd} aria-label={dateLabel(g.ymd, today)}>
          <h3 className="border-b border-[var(--border-default)] bg-site-ink/[.03] px-4 py-2 text-[14px] font-medium text-site-ink/70">{dateLabel(g.ymd, today)}</h3>
          <ul>
            {g.people.map((p) => {
              const msg = messageFor(index, p.leadId, g.ymd);
              const name = displayName(p.name);
              return (
                <li key={p.leadId} className="border-b border-[var(--border-default)] last:border-b-0">
                  <button
                    type="button"
                    onClick={() => onOpen(p, g.ymd)}
                    className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left outline-none transition-colors hover:bg-site-ink/[.03] focus-visible:bg-site-ink/[.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink/30"
                  >
                    <InitialsTile name={name} className="h-7 w-7 rounded-[8px] text-[12px]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] leading-6 text-site-ink2">{name}</span>
                      {p.phone && <span className="block truncate text-[14px] leading-5 text-site-ink/60">{p.phone}</span>}
                    </span>
                    <StatusPill status={msg?.status} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
