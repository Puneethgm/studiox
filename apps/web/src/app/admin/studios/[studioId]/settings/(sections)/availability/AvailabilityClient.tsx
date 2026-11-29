'use client';

import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Combobox, type ComboItem } from '@/components/ui/Combobox';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { FormCard } from '@/components/ui/FormCard';
import { IconButton } from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Select';
import { updateStudioSettings } from '../../actions';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

// Times are stored as "HH:MM" (24 hour) and offered in 15-minute steps.
const pad = (n: number) => String(n).padStart(2, '0');
const STEPS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);

function fmt(time: string) {
  const m = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!m) return time;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** Always seven days, Monday first, each day's times unique and in order (a day the API leaves out is closed). */
function toWeek(raw?: { day: string; times?: string[] }[]): string[][] {
  return DAYS.map((d) => [...new Set(raw?.find((s) => (s.day || '').toLowerCase() === d.toLowerCase())?.times ?? [])].sort());
}

/** Every IANA zone the browser knows, plus UTC (some browsers leave it out) and the zone already saved. */
function zoneItems(saved: string): ComboItem[] {
  const known = typeof Intl !== 'undefined' && 'supportedValuesOf' in Intl ? Intl.supportedValuesOf('timeZone') : [];
  return [...new Set([...known, 'UTC', ...(saved ? [saved] : [])])].sort().map((id) => ({ id, label: id, tile: false }));
}

type Values = { days: string[][]; timezone: string };

export function AvailabilityClient({ studioId, slug, slots, timezone }: {
  studioId: string;
  slug: string;
  slots?: { day: string; times: string[] }[];
  timezone?: string;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const zones = useMemo(() => zoneItems(timezone ?? ''), [timezone]);
  const initial: Values = { days: toWeek(slots), timezone: timezone ?? '' };

  return (
    <FormCard
      title="Weekly hours"
      subtitle="Customers can only book at the times listed here."
      initial={initial}
      // Hours mean nothing without a zone, and there is no default: ask for one rather than guess.
      validate={(v) => (v.timezone || !v.days.some((t) => t.length) ? {} : { timezone: 'Choose the time zone these hours are in.' })}
      successMessage="Opening hours saved"
      onSave={async (v) => {
        let res: Awaited<ReturnType<typeof updateStudioSettings>>;
        try {
          res = await updateStudioSettings(studioId, slug, {
            availabilitySlots: DAYS.map((day, i) => ({ day, times: v.days[i] ?? [] })),
            ...(v.timezone ? { availabilityTimezone: v.timezone } : {}),
          });
        } catch {
          return { ok: false, error: 'Couldn’t save. Check your connection and try again.' };
        }
        if (res.ok) return { ok: true };
        if (res.code === 'unauthorized') {
          window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
          return { ok: false, error: 'Your session has ended. Taking you to sign in…' };
        }
        const [field, message] = Object.entries(res.details ?? {})[0] ?? [];
        return {
          ok: false,
          error: message ? `${field}: ${message}` : res.error,
          fieldErrors: res.details?.availabilityTimezone ? { timezone: res.details.availabilityTimezone } : undefined,
        };
      }}
    >
      {({ values, set, errors }) => {
        const open = values.days.filter((t) => t.length).length;
        const total = values.days.reduce((n, t) => n + t.length, 0);
        return (
          <>
            <Field
              label="Time zone"
              className="sm:max-w-sm"
              error={errors.timezone}
              hint={values.timezone ? undefined : 'Not set yet. Choose the time zone these hours are in.'}
            >
              {(id) => (
                <Combobox
                  id={id}
                  size="toolbar"
                  className="w-full"
                  items={zones}
                  value={values.timezone || null}
                  onChange={(z) => set('timezone', z)}
                  label="Time zone"
                  placeholder="Not set"
                  searchPlaceholder="Search time zones"
                />
              )}
            </Field>

            <ul className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
              {DAYS.map((day, i) => {
                const times = values.days[i] ?? [];
                return (
                  <li key={day} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 sm:flex-nowrap">
                    <span className="w-24 shrink-0 text-[15px] font-medium text-[var(--text-primary)]">{day}</span>
                    <div className="order-3 flex w-full flex-wrap gap-1.5 sm:order-none sm:w-auto sm:flex-1">
                      {times.length ? (
                        times.map((t) => <Badge key={t} tone="sand" size="md" className="tabular-nums">{fmt(t)}</Badge>)
                      ) : (
                        <span className="text-[14px] text-[var(--text-secondary)]">Closed</span>
                      )}
                    </div>
                    <Button variant="secondary" size="sm" className="ml-auto" aria-label={`Edit ${day} hours`} onClick={() => setEditing(i)}>Edit</Button>
                  </li>
                );
              })}
            </ul>

            <p className="text-[14px] text-[var(--text-secondary)]">
              {open} open {open === 1 ? 'day' : 'days'} · {total} bookable {total === 1 ? 'time' : 'times'} a week
            </p>

            {editing !== null && (
              <DayHoursDialog
                day={DAYS[editing]!}
                times={values.days[editing] ?? []}
                onChange={(t) => set('days', values.days.map((x, i) => (i === editing ? t : x)))}
                onClose={() => setEditing(null)}
              />
            )}
          </>
        );
      }}
    </FormCard>
  );
}

/**
 * One day's times. Changes go straight into the card's draft (nothing is saved until the card's Save), so Done, Esc,
 * the X and a click outside all just close this dialog and keep what was added.
 */
function DayHoursDialog({ day, times, onChange, onClose }: { day: string; times: string[]; onChange: (times: string[]) => void; onClose: () => void }) {
  const free = STEPS.filter((t) => !times.includes(t));
  const [pick, setPick] = useState('09:00');
  const value = free.includes(pick) ? pick : free[0] ?? '';

  function add() {
    if (!value) return;
    onChange([...times, value].sort());
    setPick(free.find((t) => t > value) ?? '');
  }

  return (
    <Dialog open onClose={onClose} widthClassName="max-w-md">
      <DialogHeader title={`${day} hours`} onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
        <div>
          <p className="mb-2 text-[14px] font-medium text-[var(--text-primary)]">Times customers can book</p>
          {times.length ? (
            <ul className="flex flex-wrap gap-2">
              {times.map((t) => (
                <li key={t}>
                  <Badge tone="sand" size="md" className="gap-1 pr-1 tabular-nums">
                    {fmt(t)}
                    <IconButton label={`Remove ${fmt(t)}`} className="h-5 w-5" onClick={() => onChange(times.filter((x) => x !== t))}><X /></IconButton>
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[14px] text-[var(--text-secondary)]">Closed. Add a time to open this day.</p>
          )}
        </div>

        <Field label="Add a time">
          {(id) => (
            <div className="flex gap-2">
              <Select id={id} autoFocus fieldSize="dense" value={value} disabled={!value} onChange={(e) => setPick(e.target.value)}>
                {free.map((t) => <option key={t} value={t}>{fmt(t)}</option>)}
              </Select>
              <Button variant="secondary" disabled={!value} onClick={add} leftIcon={<Plus className="h-4 w-4" />}>Add</Button>
            </div>
          )}
        </Field>
      </div>
      <div className="flex shrink-0 justify-end border-t border-site-ink/[0.07] px-6 py-4 dark:border-zinc-800">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  );
}
