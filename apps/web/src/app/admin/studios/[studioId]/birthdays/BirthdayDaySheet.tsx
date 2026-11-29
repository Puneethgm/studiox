'use client';

// A customer's birthday, from the calendar or the Next 30 days list: who (linked to their page), the date, this year's message and its
// status. A pending message can be approved or edited here; with no message yet it points to Templates, where the wording is set up.

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Sheet } from '@/components/ui/Sheet';
import { dateLabel, displayName, type BirthdayApproval, type LeadBirthday } from './logic';
import { StatusPill, Thumb } from './parts';

export function BirthdayDaySheet({ studioId, person, ymd, approval, today, linkable, templatesHref, busy, onClose, onApprove, onEdit }: {
  studioId: string;
  person: LeadBirthday;
  ymd: string;
  /** This year's message for this birthday, if there is one. */
  approval?: BirthdayApproval;
  today: string;
  linkable: boolean;
  /** Where "Set up the birthday message" goes; null when this user can't open Templates. */
  templatesHref: string | null;
  busy: boolean;
  onClose: () => void;
  onApprove: (row: BirthdayApproval) => void;
  onEdit: (row: BirthdayApproval) => void;
}) {
  const name = displayName(person.name);
  const pending = approval?.status === 'pending';
  return (
    <Sheet
      open
      onClose={onClose}
      title="Birthday"
      footer={pending && approval ? (
        <>
          <Button variant="secondary" size="lg" disabled={busy} onClick={() => onEdit(approval)}>Edit</Button>
          <Button size="lg" loading={busy} onClick={() => onApprove(approval)}>Approve</Button>
        </>
      ) : undefined}
    >
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <InitialsTile name={name} className="h-10 w-10" />
          <div className="min-w-0">
            {linkable ? (
              <Link href={`/admin/studios/${studioId}/leads/${person.leadId}`} className="inline-flex max-w-full items-center gap-1 rounded text-[16px] font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30">
                <span className="break-words">{name}</span>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-site-ink/60" aria-hidden="true" />
              </Link>
            ) : <p className="break-words text-[16px] font-medium text-site-ink2">{name}</p>}
            {person.phone && <p className="text-[14px] leading-5 text-site-ink/60">{person.phone}</p>}
          </div>
        </div>

        <dl className="space-y-4 text-[15px]">
          <div>
            <dt className="text-[14px] text-site-ink/60">Birthday</dt>
            <dd className="mt-1 text-site-ink2">{dateLabel(ymd, today)}</dd>
          </div>
          <div>
            <dt className="text-[14px] text-site-ink/60">Birthday message</dt>
            <dd className="mt-1"><StatusPill status={approval?.status} /></dd>
          </div>
        </dl>

        {approval ? (
          <div className="rounded-[12px] border border-[var(--border-default)] bg-site-ink/[.03] p-3.5">
            <div className="flex items-start gap-3">
              <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[15px] leading-6 text-site-ink2">{approval.messageBody}</p>
              <Thumb approval={approval} />
            </div>
          </div>
        ) : (
          <div className="space-y-1.5 text-[15px] leading-6 text-site-ink2">
            <p className="text-site-ink/70">A message for this birthday is created the day before, from your birthday template.</p>
            {templatesHref
              ? <Link href={templatesHref} className="inline-block rounded font-medium underline underline-offset-4 outline-none hover:text-site-ink focus-visible:ring-2 focus-visible:ring-site-ink/30">Set up the birthday message in Templates</Link>
              : <p className="text-site-ink/70">Set up the birthday message in Templates (ask your business admin).</p>}
          </div>
        )}
      </div>
    </Sheet>
  );
}
