'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, Check, Clock3 } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { formatDate } from '@/lib/datetime';
import { updateBirthdayApproval, type BirthdayApproval, type BirthdayApprovalStatus, type LeadBirthday } from './actions';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // Feb kept at 29 — birthdays recur yearly, so Feb 29 leads must stay visible every year.

// Dot color per lead status — small enough to fit inline in a cramped day
// cell, unlike the full Badge pill used elsewhere in the app.
const STATUS_DOT: Record<string, string> = {
  new: 'bg-sky-500',
  contacted: 'bg-[var(--brand,#7c3aed)]',
  trial_booked: 'bg-amber-500',
  member: 'bg-emerald-500',
  dropped: 'bg-zinc-400',
  paused: 'bg-zinc-400',
};

const STATUS_TONE: Record<BirthdayApprovalStatus, BadgeTone> = {
  pending: 'warning',
  approved: 'info',
  sent: 'success',
  rejected: 'danger',
  expired: 'neutral',
};

interface BirthdayCalendarProps {
  studioId: string;
  birthdays: LeadBirthday[];
  approvals: BirthdayApproval[];
}

export function BirthdayCalendar({ studioId, birthdays, approvals: initialApprovals }: BirthdayCalendarProps) {
  const now = new Date();
  const [monthIndex, setMonthIndex] = useState(now.getMonth()); // 0-11
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();
  const [approvals, setApprovals] = useState(initialApprovals);
  const [mounted, setMounted] = useState(false);
  const [selected, setSelected] = useState<LeadBirthday | null>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => setApprovals(initialApprovals), [initialApprovals]);

  // For each lead, the approval row (if any) whose scheduled_date's
  // month/day matches that lead's birthday — a lead only ever has a live
  // approval once BirthdayApprovalWorker creates it the day before, so most
  // leads have none yet.
  const approvalByLeadId = useMemo(() => {
    const map = new Map<string, BirthdayApproval>();
    for (const a of approvals) {
      const d = new Date(a.scheduledDate);
      const existing = map.get(a.leadId);
      // Prefer the most recently scheduled row if a lead somehow has more
      // than one (e.g. straddling a year boundary).
      if (!existing || new Date(existing.scheduledDate) < d) {
        map.set(a.leadId, a);
      }
    }
    return map;
  }, [approvals]);

  const byDay = useMemo(() => {
    const map = new Map<number, LeadBirthday[]>();
    for (const b of birthdays) {
      if (b.month !== monthIndex + 1) continue;
      const list = map.get(b.day) ?? [];
      list.push(b);
      map.set(b.day, list);
    }
    return map;
  }, [birthdays, monthIndex]);

  const daysInThisMonth = DAYS_IN_MONTH[monthIndex] ?? 31;
  // First weekday of the 1st of this month, using the CURRENT year purely
  // for grid layout (birthdays themselves are year-agnostic) — this only
  // affects which column day 1 starts in, never which birthdays show.
  const firstWeekday = new Date(now.getFullYear(), monthIndex, 1).getDay();
  const leadingBlanks = Array.from({ length: firstWeekday }, (_, i) => i);
  const dayCells = Array.from({ length: daysInThisMonth }, (_, i) => i + 1);

  function prevMonth() {
    setMonthIndex((m) => (m === 0 ? 11 : m - 1));
  }
  function nextMonth() {
    setMonthIndex((m) => (m === 11 ? 0 : m + 1));
  }
  function goToday() {
    setMonthIndex(now.getMonth());
  }

  function handleDecided(updated: BirthdayApproval) {
    setApprovals((prev) => {
      const exists = prev.some((a) => a.id === updated.id);
      return exists ? prev.map((a) => (a.id === updated.id ? updated : a)) : [...prev, updated];
    });
  }

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h2 className="text-sm font-black text-zinc-900 dark:text-white">{MONTH_NAMES[monthIndex]}</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={goToday}
            className="mr-1 rounded-full px-2.5 py-1 text-[11px] font-bold text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5"
          >
            Today
          </button>
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Previous month"
            className="rounded-full p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={nextMonth}
            aria-label="Next month"
            className="rounded-full p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[560px] p-3">
          <div className="grid grid-cols-7 gap-1.5">
            {WEEKDAY_LABELS.map((d) => (
              <div key={d} className="px-1 pb-1 text-center text-[10px] font-black uppercase tracking-wider text-zinc-400">
                {d}
              </div>
            ))}

            {leadingBlanks.map((i) => (
              <div key={`blank-${i}`} className="min-h-[92px] rounded-xl bg-transparent" />
            ))}

            {dayCells.map((day) => {
              const entries = byDay.get(day) ?? [];
              const isToday = monthIndex + 1 === todayMonth && day === todayDay;
              const visible = entries.slice(0, 3);
              const overflow = entries.length - visible.length;

              return (
                <div
                  key={day}
                  className={`min-h-[92px] rounded-xl border p-1.5 transition-colors ${
                    isToday
                      ? 'border-[var(--brand,#7c3aed)] bg-[var(--brand-soft,rgba(124,58,237,0.06))] ring-1 ring-[var(--brand,#7c3aed)]'
                      : entries.length > 0
                      ? 'border-zinc-200 bg-zinc-50/60 dark:border-zinc-800 dark:bg-white/[0.02]'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div
                    className={`text-[11px] font-bold ${
                      isToday ? 'text-[color:var(--brand,#7c3aed)]' : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    {day}
                  </div>
                  <div className="mt-1 space-y-1">
                    {visible.map((b) => {
                      const approval = approvalByLeadId.get(b.leadId);
                      return (
                        <button
                          key={b.leadId}
                          type="button"
                          onClick={() => setSelected(b)}
                          title={`${b.name || 'Unnamed lead'} — ${b.status.replace('_', ' ')}`}
                          className="flex w-full items-center gap-1 truncate rounded-md bg-zinc-100 px-1.5 py-0.5 text-left text-[10px] font-semibold text-zinc-700 transition-colors hover:bg-[var(--brand-soft,rgba(124,58,237,0.12))] hover:text-[color:var(--brand,#7c3aed)] dark:bg-white/5 dark:text-zinc-300 dark:hover:bg-white/10"
                        >
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[b.status] ?? 'bg-zinc-400'}`} />
                          <span className="truncate">{b.name || 'Unnamed lead'}</span>
                          {approval && <span className="ml-auto h-1 w-1 shrink-0 rounded-full bg-[var(--brand,#7c3aed)]" />}
                        </button>
                      );
                    })}
                    {overflow > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelected(entries[visible.length] ?? null)}
                        className="px-1.5 text-[10px] font-bold text-zinc-400 hover:text-[color:var(--brand,#7c3aed)]"
                      >
                        +{overflow} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {birthdays.length === 0 && (
        <p className="border-t border-zinc-200 px-4 py-6 text-center text-xs text-zinc-400 dark:border-zinc-800">
          No leads have a date of birth on file yet. Import leads with a Date of Birth column, or add one from Glofox's export.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
        {Object.entries(STATUS_DOT).map(([status, dotClass]) => (
          <div key={status} className="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
            <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
            {status.replace('_', ' ')}
          </div>
        ))}
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
          <span className="h-1 w-1 rounded-full bg-[var(--brand,#7c3aed)]" />
          has a reviewable message
        </div>
      </div>

      {selected && mounted &&
        createPortal(
          <BirthdayDetailModal
            studioId={studioId}
            birthday={selected}
            approval={approvalByLeadId.get(selected.leadId) ?? null}
            onClose={() => setSelected(null)}
            onDecided={handleDecided}
          />,
          document.body,
        )}
    </div>
  );
}

function nextOccurrence(month: number, day: number): Date {
  const now = new Date();
  const thisYear = new Date(now.getFullYear(), month - 1, day);
  thisYear.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (thisYear < today) {
    return new Date(now.getFullYear() + 1, month - 1, day);
  }
  return thisYear;
}

function BirthdayDetailModal({
  studioId,
  birthday,
  approval,
  onClose,
  onDecided,
}: {
  studioId: string;
  birthday: LeadBirthday;
  approval: BirthdayApproval | null;
  onClose: () => void;
  onDecided: (updated: BirthdayApproval) => void;
}) {
  const [draftBody, setDraftBody] = useState(approval?.messageBody ?? '');
  const [draftImageUrl, setDraftImageUrl] = useState(approval?.imageUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canDecide = approval?.status === 'pending';

  async function save(status?: 'approved' | 'rejected') {
    if (!approval) return;
    setBusy(true);
    setError(null);
    const payload = status ? { messageBody: draftBody, imageUrl: draftImageUrl, status } : { messageBody: draftBody, imageUrl: draftImageUrl };
    const result = await updateBirthdayApproval(studioId, approval.id, payload);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onDecided(result.approval);
    if (status) onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-lg overflow-hidden rounded-[28px] border border-white/30 bg-white/95 p-6 shadow-2xl backdrop-blur-2xl dark:border-white/5 dark:bg-zinc-900/95"
        style={{ boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200/50 pb-4 dark:border-zinc-800/50">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-black tracking-tight text-zinc-900 dark:text-white">
              {birthday.name || 'Unnamed lead'}
            </h2>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400">
              {birthday.phone && <span>{birthday.phone}</span>}
              {approval && <Badge tone={STATUS_TONE[approval.status]}>{approval.status}</Badge>}
            </div>
          </div>
          <button onClick={onClose} className="rounded-full p-1 text-zinc-400 hover:bg-zinc-200/50 dark:hover:bg-zinc-800/50">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
              {error}
            </div>
          )}

          {approval ? (
            <div className="space-y-3">
              <div className="text-xs text-zinc-400">Scheduled {formatDate(approval.scheduledDate)}</div>
              <textarea
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                rows={5}
                disabled={!canDecide}
                className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2.5 text-sm font-medium text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none disabled:opacity-60 dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100 font-mono whitespace-pre-wrap"
              />
              <input
                value={draftImageUrl}
                onChange={(e) => setDraftImageUrl(e.target.value)}
                placeholder="Image URL (optional)"
                disabled={!canDecide}
                className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2 text-xs font-mono text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none disabled:opacity-60 dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100"
              />
              {canDecide ? (
                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-zinc-200/50 pt-4 dark:border-zinc-800/50">
                  <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
                    Close
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => save('rejected')} disabled={busy} leftIcon={<X className="h-3.5 w-3.5" />}>
                    Reject
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => save()} loading={busy}>
                    Save
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => save('approved')} loading={busy} leftIcon={<Check className="h-3.5 w-3.5" />}>
                    Save &amp; Approve
                  </Button>
                </div>
              ) : (
                <div className="flex items-center justify-end border-t border-zinc-200/50 pt-4 dark:border-zinc-800/50">
                  <Button variant="secondary" size="sm" onClick={onClose}>
                    Close
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-2xl border border-zinc-200/50 bg-zinc-100/50 p-4 dark:border-zinc-800/50 dark:bg-zinc-800/30">
                <Clock3 className="h-4 w-4 shrink-0 text-zinc-400" />
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                  No reviewable message yet. One will be created automatically the day before{' '}
                  <span className="font-bold">{formatDate(nextOccurrence(birthday.month, birthday.day).toISOString())}</span>, using
                  the current{' '}
                  <a href={`/admin/studios/${studioId}/templates`} className="font-bold text-brand-600 underline dark:text-brand-400">
                    birthday template
                  </a>
                  . Come back here then to review, edit, or approve it.
                </p>
              </div>
              <div className="flex items-center justify-end">
                <Button variant="secondary" size="sm" onClick={onClose}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
