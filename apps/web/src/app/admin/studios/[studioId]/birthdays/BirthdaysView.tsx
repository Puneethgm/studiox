'use client';

// Birthdays (spec 31): birthday messages wait here for approval the day before they are sent. One card with the views Queue,
// Calendar and Next 30 days (?view=), "Import leads" in the top bar, the send time under the title, and the sheets the views open
// (edit a message, a customer's birthday). The page (page.tsx) loads only what the view needs; the queue is counted and filtered here
// from one list, so changing the status tab (?status=) needs no new request.

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { Cake, Upload } from 'lucide-react';
import { HeaderActions } from '@/components/HeaderActions';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Tabs } from '@/components/ui/Tabs';
import { UndoBar } from '../knowledge-base/UndoBar';
import { BirthdayApprovalsClient } from './BirthdayApprovalsClient';
import { BirthdayCalendar } from './BirthdayCalendar';
import { BirthdayDaySheet } from './BirthdayDaySheet';
import { EditApprovalSheet } from './EditApprovalSheet';
import { RowsSkeleton } from './Skeletons';
import { UpcomingList } from './UpcomingList';
import {
  approvalIndex, messageFor, pad2, parseMonth, parsePage, parseStatus, parseYmd, type BirthdayApproval, type LeadBirthday, type StatusFilter, type View,
} from './logic';
import { useApprovals } from './useApprovals';
import { useImportLeads } from './useImportLeads';

export interface BirthdaysViewProps {
  studioId: string;
  businessName: string;
  /** Today in the business's time zone, "YYYY-MM-DD". */
  today: string;
  view: View;
  /** null when the view needs them and they could not be loaded (then `loadError` says so). */
  approvals: BirthdayApproval[] | null;
  birthdays: LeadBirthday[] | null;
  loadError: string | null;
  /** Leads with Do not disturb on, among the ones in the queue. */
  dndLeadIds: string[];
  /** May this user open a customer's page / Templates? (Staff need those permissions.) */
  linkable: boolean;
  templatesLinkable: boolean;
  /** "9:00" and "Eastern Time (GMT-5)" from the birthday template; null when it could not be read. */
  send: { time: string | null; zone: string | null };
}

const NONE: BirthdayApproval[] = [];
const VIEWS: { key: View; label: string }[] = [{ key: 'queue', label: 'Queue' }, { key: 'calendar', label: 'Calendar' }, { key: 'upcoming', label: 'Next 30 days' }];

/** Put a value in the address without asking the server for the page again. Only for state the data does not depend on (status, month, page). */
function setParams(patch: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(patch)) { if (v !== null) url.searchParams.set(k, v); else url.searchParams.delete(k); }
  window.history.replaceState(null, '', url);
}

export function BirthdaysView(p: BirthdaysViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [switching, start] = useTransition();
  const [want, setWant] = useState<View>(p.view);
  const A = useApprovals({ studioId: p.studioId, serverRows: p.approvals ?? NONE, sendTime: p.send.time });
  const imp = useImportLeads(p.studioId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [day, setDay] = useState<{ leadId: string; ymd: string } | null>(null);

  const view = switching ? want : p.view;
  const status = parseStatus(sp.get('status'));
  const today = parseYmd(p.today) ?? { y: new Date().getUTCFullYear(), m: 1, d: 1 };
  const shown = parseMonth(sp.get('month')) ?? { y: today.y, m: today.m };
  const dnd = useMemo(() => new Set(p.dndLeadIds), [p.dndLeadIds]);
  const index = useMemo(() => approvalIndex(A.rows), [A.rows]);

  const editing = editingId ? A.rows.find((r) => r.id === editingId) ?? null : null;
  const dayPerson = day ? p.birthdays?.find((b) => b.leadId === day.leadId) : undefined;
  const templatesHref = `/admin/studios/${p.studioId}/templates?m=birthday`;

  function go(next: View) {
    setWant(next);
    const q = new URLSearchParams(sp.toString());
    q.set('view', next);
    q.delete('page'); q.delete('month');
    if (next !== 'queue') q.delete('status');
    start(() => router.push(`${pathname}?${q}`));
  }
  const setStatus = (s: StatusFilter) => setParams({ status: s, page: null });
  const setMonth = (next: { y: number; m: number } | null) => setParams({ month: next && !(next.y === today.y && next.m === today.m) ? `${next.y}-${pad2(next.m)}` : null });
  const openDay = (b: LeadBirthday, ymd: string) => setDay({ leadId: b.leadId, ymd });

  const importButton = <Button variant="secondary" onClick={() => void imp.openDialog()}>Import leads</Button>;
  const noBirthdays = (
    <div className="border-t border-[var(--border-default)]">
      <EmptyState icon={<SiteIcon icon={Cake} className="h-9 w-9 dark:text-zinc-100" />} title="No birthdays yet." description="Import leads with a date of birth to see them here." action={importButton} />
    </div>
  );

  let body: React.ReactNode;
  if (p.loadError) {
    body = <div className="border-t border-[var(--border-default)]"><ErrorState compact title={view === 'queue' ? 'Couldn’t load the birthday messages' : 'Couldn’t load the birthday calendar'} error={new Error(p.loadError)} onRetry={() => router.refresh()} /></div>;
  } else if (switching) {
    body = <RowsSkeleton rows={6} />;
  } else if (view === 'queue') {
    body = (
      <BirthdayApprovalsClient
        studioId={p.studioId} A={A} status={status} page={parsePage(sp.get('page')) ?? 1} today={p.today} dnd={dnd} linkable={p.linkable} sendTime={p.send.time}
        onStatus={setStatus} onEdit={(r) => setEditingId(r.id)}
      />
    );
  } else if (!p.birthdays || p.birthdays.length === 0) {
    body = noBirthdays;
  } else if (view === 'upcoming') {
    body = <UpcomingList birthdays={p.birthdays} rows={A.rows} today={p.today} onOpen={openDay} />;
  } else {
    body = (
      <>
        <div className="hidden sm:block">
          <BirthdayCalendar birthdays={p.birthdays} rows={A.rows} today={p.today} year={shown.y} month={shown.m} onMonth={setMonth} onOpen={openDay} />
        </div>
        <div className="sm:hidden">
          <p className="border-t border-[var(--border-default)] px-4 py-3 text-[14px] text-site-ink/60">Showing the list view on small screens</p>
          <UpcomingList birthdays={p.birthdays} rows={A.rows} today={p.today} onOpen={openDay} />
        </div>
      </>
    );
  }

  return (
    <div className="space-y-4 pb-4">
      <HeaderActions>
        <Button variant="secondary" size="md" loading={imp.loading} leftIcon={<Upload className="h-4 w-4" />} onClick={() => void imp.openDialog()}>Import leads</Button>
      </HeaderActions>

      <div className="space-y-1 px-2 pt-5 text-[14px] leading-5 text-site-ink/70">
        <p>Birthday messages wait here for your approval the day before they’re sent.</p>
        <p>
          {p.send.time && <>Approved messages go out at {p.send.time}{p.send.zone ? ` ${p.send.zone}` : ''}. </>}
          Change the message, image or time in{' '}
          {p.templatesLinkable ? <Link href={templatesHref} className="underline underline-offset-4 hover:text-site-ink">Templates</Link> : 'Templates'}.
        </p>
      </div>

      <Card noPadding>
        <div className="p-4">
          <Tabs<View> size="lg" label="Birthdays view" value={view} onChange={go} items={VIEWS.map((v) => ({ key: v.key, label: v.label }))} />
        </div>
        {body}
      </Card>

      {imp.dialog}

      {editing && (
        <EditApprovalSheet
          key={editing.id} studioId={p.studioId} businessName={p.businessName} row={editing} today={p.today}
          onClose={() => setEditingId(null)} onSave={A.save}
        />
      )}
      {day && dayPerson && (
        <BirthdayDaySheet
          key={`${day.leadId}|${day.ymd}`} studioId={p.studioId} person={dayPerson} ymd={day.ymd} approval={messageFor(index, day.leadId, day.ymd)}
          today={p.today} linkable={p.linkable} templatesHref={p.templatesLinkable ? templatesHref : null}
          busy={A.busy(messageFor(index, day.leadId, day.ymd)?.id ?? '')} onClose={() => setDay(null)}
          onApprove={(r) => { void A.approve(r).then((ok) => { if (ok) setDay(null); }); }}
          onEdit={(r) => { setDay(null); setEditingId(r.id); }}
        />
      )}

      <UndoBar message={A.undoOpen ? 'Rejected' : null} onUndo={A.undoReject} />
    </div>
  );
}
