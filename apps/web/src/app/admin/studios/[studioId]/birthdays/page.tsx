import { Cake } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Campaign } from '@/lib/types';
import { getBirthdayApprovals, getLeadBirthdaysCalendar, type BirthdayApprovalStatus } from './actions';
import { BirthdayApprovalsClient } from './BirthdayApprovalsClient';
import { BirthdayCalendar } from './BirthdayCalendar';
import { ImportLeadsButton } from '../leads/ImportLeadsButton';

export const dynamic = 'force-dynamic';

const TABS: { value: BirthdayApprovalStatus | ''; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'sent', label: 'Sent' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'expired', label: 'Expired' },
  { value: '', label: 'All' },
];

export default async function BirthdaysPage({
  params,
  searchParams,
}: {
  params: Promise<{ studioId: string }>;
  searchParams: Promise<{ status?: string; view?: string }>;
}) {
  const { studioId } = await params;
  await requireSession();
  const sp = await searchParams;
  const activeStatus = (TABS.some((t) => t.value === sp.status) ? sp.status : 'pending') as
    | BirthdayApprovalStatus
    | ''
    | undefined;
  const activeView = sp.view === 'calendar' ? 'calendar' : 'queue';

  const [result, campaignsResp, calendarResult, allApprovalsResult] = await Promise.all([
    getBirthdayApprovals(studioId, activeStatus || undefined),
    serverFetch<{ campaigns: Campaign[] }>(`/api/v1/studios/${studioId}/campaigns`).catch((err: unknown) => {
      if (err instanceof Error && err.message.endsWith(': 403')) return { campaigns: [] as Campaign[] };
      throw err;
    }),
    getLeadBirthdaysCalendar(studioId),
    // Unfiltered (every status) so the calendar can tell, per lead, whether
    // a reviewable approval already exists for an upcoming birthday — this
    // is always a small list (only ever "tomorrow" leads plus whatever's
    // still pending/decided), so one extra round-trip is cheap.
    getBirthdayApprovals(studioId),
  ]);
  const approvals = result.ok ? result.approvals : [];
  const campaigns = campaignsResp.campaigns || [];
  const calendarBirthdays = calendarResult.ok ? calendarResult.birthdays : [];
  const allApprovals = allApprovalsResult.ok ? allApprovalsResult.approvals : [];

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Cake className="h-5 w-5 text-brand-500" />
          <h1 className="text-lg font-black text-zinc-950 dark:text-white">Lead Birthdays</h1>
        </div>
        <ImportLeadsButton studioId={studioId} campaigns={campaigns} />
      </div>
      <p className="max-w-2xl text-sm text-zinc-500 dark:text-zinc-400">
        Every day, leads with a birthday tomorrow land here as a pending approval, using the template from{' '}
        <a href={`/admin/studios/${studioId}/templates`} className="font-bold text-brand-600 underline dark:text-brand-400">
          Templates
        </a>
        . Approve, edit, or reject each one — only approved messages actually send via WhatsApp on the day. Use{' '}
        <span className="font-bold text-zinc-700 dark:text-zinc-300">Import Leads</span> to bulk-add leads with a{' '}
        <span className="font-bold text-zinc-700 dark:text-zinc-300">Date of Birth</span> column — any header containing
        "birth" or "dob" is picked up automatically.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-2 dark:border-zinc-800">
        <div className="flex flex-wrap gap-1.5">
          <a
            href={`?view=queue&status=${activeStatus || ''}`}
            className={`rounded-full px-3 py-1.5 text-xs font-black transition-colors ${
              activeView === 'queue'
                ? 'bg-[var(--brand,#7c3aed)] text-white'
                : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5'
            }`}
          >
            Queue
          </a>
          <a
            href="?view=calendar"
            className={`rounded-full px-3 py-1.5 text-xs font-black transition-colors ${
              activeView === 'calendar'
                ? 'bg-[var(--brand,#7c3aed)] text-white'
                : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5'
            }`}
          >
            Calendar
          </a>
        </div>

        {activeView === 'queue' && (
          <div className="flex flex-wrap gap-1.5">
            {TABS.map((tab) => (
              <a
                key={tab.value || 'all'}
                href={`?view=queue&status=${tab.value}`}
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                  (activeStatus || '') === tab.value
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                    : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/5'
                }`}
              >
                {tab.label}
              </a>
            ))}
          </div>
        )}
      </div>

      {activeView === 'calendar' ? (
        calendarResult.ok ? (
          <BirthdayCalendar studioId={studioId} birthdays={calendarBirthdays} approvals={allApprovals} />
        ) : (
          <EmptyState
            icon={<Cake className="h-5 w-5" />}
            title="Couldn't load the birthday calendar"
            description={calendarResult.error}
          />
        )
      ) : !result.ok ? (
        <EmptyState
          icon={<Cake className="h-5 w-5" />}
          title="Couldn't load birthday approvals"
          description={result.error}
        />
      ) : approvals.length === 0 ? (
        <EmptyState
          icon={<Cake className="h-5 w-5" />}
          title="Nothing here"
          description="No leads in this status. Pending approvals are created automatically the day before a lead's birthday."
        />
      ) : (
        <BirthdayApprovalsClient studioId={studioId} initialApprovals={approvals} />
      )}
    </div>
  );
}
