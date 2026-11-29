'use client';

// The Queue view: status tabs with counts (one list, counted here), "Approve all" on Pending, and the messages as a table (a stacked
// list below 1024px). Text is 15px (names 16px) like the Leads table. A decided message leaves Pending at once and the counts follow.
// 1280px+: one line per message (Customer, Birthday, Message, Status, actions). 1024-1279px: the message drops to a second line.

import Link from 'next/link';
import { useMemo } from 'react';
import { Cake } from 'lucide-react';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { InitialsTile } from '@/components/ui/InitialsTile';
import { Pagination } from '@/components/ui/Pagination';
import { Tabs } from '@/components/ui/Tabs';
import { Tooltip } from '@/components/ui/Tooltip';
import { Clip } from '@/app/admin/leads/parts';
import { cn } from '@/lib/cn';
import { PAGE_SIZE, STATUS_LABEL, STATUS_TABS, countByStatus, dateLabel, displayName, lastPage, rowsFor, type BirthdayApproval, type StatusFilter } from './logic';
import { DndChip, StatusPill, Thumb } from './parts';
import type { useApprovals } from './useApprovals';

type Approvals = ReturnType<typeof useApprovals>;

const COLS = 'lg:grid-cols-[minmax(0,1fr)_104px_232px] xl:grid-cols-[minmax(0,1.2fr)_176px_minmax(0,1.5fr)_104px_232px]';
const dash = <span aria-label="None" className="text-site-ink/45">—</span>;

export function BirthdayApprovalsClient({ studioId, A, status, page, today, dnd, linkable, sendTime, onStatus, onEdit }: {
  studioId: string;
  A: Approvals;
  status: StatusFilter;
  page: number;
  today: string;
  dnd: ReadonlySet<string>;
  linkable: boolean;
  sendTime: string | null;
  onStatus: (s: StatusFilter) => void;
  onEdit: (row: BirthdayApproval) => void;
}) {
  const counts = useMemo(() => countByStatus(A.rows), [A.rows]);
  const list = useMemo(() => rowsFor(A.rows, status), [A.rows, status]);
  const pageNo = Math.min(page, lastPage(list.length));
  const shown = list.slice((pageNo - 1) * PAGE_SIZE, pageNo * PAGE_SIZE);
  const pending = status === 'pending' ? list : [];

  async function approveAll() {
    const n = pending.length;
    const skipped = pending.filter((r) => dnd.has(r.leadId)).length;
    const ok = await confirmDialog({
      title: `Approve ${n} birthday ${n === 1 ? 'message' : 'messages'}?`,
      message: <>{sendTime ? `They’ll be sent at ${sendTime}.` : 'They’ll be sent at the time set in Templates.'}{skipped > 0 && ` ${skipped} ${skipped === 1 ? 'customer has' : 'customers have'} Do not disturb on, so ${skipped === 1 ? 'that message' : 'those messages'} won’t be sent.`}</>,
      confirmLabel: `Approve ${n}`,
      cancelLabel: 'Cancel',
    });
    if (ok) void A.approveAll(pending);
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 pb-4">
        <Tabs<StatusFilter> size="lg" label="Message status" value={status} onChange={onStatus} items={STATUS_TABS.map((t) => ({ key: t.key, label: t.label, count: counts[t.key] }))} />
        {status === 'pending' && pending.length > 1 && (
          <Button size="lg" className="sm:ml-auto max-sm:w-full" disabled={A.bulk} loading={A.bulk} onClick={() => void approveAll()}>Approve all {pending.length}</Button>
        )}
      </div>

      <div role="table" aria-label="Birthday messages" aria-rowcount={list.length + 1} className="border-t border-[var(--border-default)]">
        <div role="row" className={cn('hidden items-center gap-x-3 border-b border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60 lg:grid', COLS)}>
          <span role="columnheader">Customer</span>
          <span role="columnheader" className="hidden xl:block">Birthday</span>
          <span role="columnheader" className="hidden xl:block">Message</span>
          <span role="columnheader">Status</span>
          <span role="columnheader" className="sr-only">Actions</span>
        </div>
        <div role="rowgroup">
          {shown.length === 0 ? (
            <EmptyState
              icon={<SiteIcon icon={Cake} className="h-9 w-9 dark:text-zinc-100" />}
              title={status === '' || status === 'pending' ? 'No birthday messages to review.' : `No ${STATUS_LABEL[status].toLowerCase()} birthday messages.`}
              description={status === '' || status === 'pending' ? 'New ones appear the day before each birthday.' : undefined}
            />
          ) : shown.map((r) => <Row key={r.id} r={r} studioId={studioId} A={A} today={today} isDnd={dnd.has(r.leadId)} linkable={linkable} onEdit={onEdit} />)}
        </div>
      </div>

      {shown.length > 0 && <div className="border-t border-[var(--border-default)] px-4 pb-4"><Pagination large total={list.length} pageSize={PAGE_SIZE} page={pageNo} /></div>}
    </>
  );
}

function Row({ r, studioId, A, today, isDnd, linkable, onEdit }: { r: BirthdayApproval; studioId: string; A: Approvals; today: string; isDnd: boolean; linkable: boolean; onEdit: (row: BirthdayApproval) => void }) {
  const name = displayName(r.leadName);
  const phone = r.leadPhone?.trim() ?? '';
  const busy = A.busy(r.id);
  const error = A.errors[r.id];
  const when = dateLabel(r.scheduledDate, today);
  const message = r.messageBody?.trim() ?? '';
  const href = `/admin/studios/${studioId}/leads/${r.leadId}`;

  const nameNode = (cls: string, clip: boolean) => linkable ? (
    <Link href={href} className={cn('block rounded font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/30', cls)}>
      {clip ? <Tooltip label={name}><span className="block truncate">{name}</span></Tooltip> : <span className="line-clamp-2 break-words">{name}</span>}
    </Link>
  ) : clip ? <Clip text={name} className={cn('font-medium text-site-ink2', cls)} /> : <span className={cn('line-clamp-2 break-words font-medium text-site-ink2', cls)}>{name}</span>;

  const actions = r.status === 'pending' ? (
    <div className="flex items-center justify-end gap-1.5 max-lg:justify-start">
      <Button size="sm" loading={busy && !A.bulk} disabled={busy} aria-label={`Approve the message for ${name}`} onClick={() => void A.approve(r)}>Approve</Button>
      <Button size="sm" variant="secondary" disabled={busy} aria-label={`Edit the message for ${name}`} onClick={() => onEdit(r)}>Edit</Button>
      <Button size="sm" variant="ghost" disabled={busy} aria-label={`Reject the message for ${name}`} onClick={() => A.reject(r)}>Reject</Button>
    </div>
  ) : null;

  const messageNode = message ? (
    <div className="flex min-w-0 items-center gap-2">
      <Clip text={message} className="min-w-0 flex-1 text-site-ink2" />
      <Thumb approval={r} />
    </div>
  ) : dash;

  return (
    <div role="row" className="border-b border-[var(--border-default)] text-[15px] last:border-b-0">
      {/* Below 1024px: a stacked item */}
      <div role="cell" className="space-y-2 px-4 py-3 lg:hidden">
        <div className="flex items-start gap-3">
          <InitialsTile name={name} className="h-7 w-7 rounded-[8px] text-[12px]" />
          <div className="min-w-0 flex-1">
            {nameNode('text-[16px] leading-6', false)}
            <p className="text-[14px] leading-5 text-site-ink/60">{[phone, when].filter(Boolean).join(' · ')}</p>
          </div>
          <StatusPill status={r.status} />
        </div>
        {isDnd && <DndChip />}
        {message && (
          <div className="flex items-start gap-2">
            <p className="line-clamp-3 min-w-0 flex-1 break-words text-site-ink2">{message}</p>
            <Thumb approval={r} />
          </div>
        )}
        {actions}
      </div>

      {/* 1024px and up: the table row */}
      <div className={cn('hidden min-h-[60px] items-center gap-x-3 gap-y-1 px-4 py-2 lg:grid', COLS)}>
        <div role="cell" className="flex min-w-0 items-center gap-3">
          <InitialsTile name={name} className="h-7 w-7 rounded-[8px] text-[12px]" />
          <div className="min-w-0">
            {nameNode('text-[16px] leading-6', true)}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] leading-5 text-site-ink/60">
              <span className="min-w-0 truncate">{phone}<span className="xl:hidden">{phone ? ' · ' : ''}{when}</span></span>
              {isDnd && <DndChip />}
            </div>
          </div>
        </div>
        <div role="cell" className="hidden leading-5 text-site-ink2 xl:block">{when}</div>
        <div role="cell" className="min-w-0 lg:col-span-3 lg:row-start-2 xl:col-span-1 xl:row-start-auto">{messageNode}</div>
        <div role="cell"><StatusPill status={r.status} /></div>
        <div role="cell">{actions}</div>
      </div>

      {error && <p role="alert" className="px-4 pb-3 text-[14px] font-medium text-red-600">{error}</p>}
    </div>
  );
}
