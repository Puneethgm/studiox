// The business Pipeline (screen 17): every stage's first page of leads for the current search, the unfiltered totals for the
// summary line, and the conversations that went cold. Staff without `pipeline` never get here: the shell shows NoAccess.
import { serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Campaign, ColdLead, Lead, LeadStatus } from '@/lib/types';
import { LeadSelectionProvider } from '../leads/LeadSelectionContext';
import { PipelineBoard } from './PipelineBoard';
import { STAGES, type Board } from './logic';

interface ListResp { leads: Lead[] | null; total: number }
interface LeadStats { total: number; byStatus: Partial<Record<LeadStatus, number>> }

export default async function PipelinePage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<{ search?: string }> }) {
  const { studioId } = await params;
  const search = ((await searchParams).search ?? '').trim();
  // Demo mode shows fewer cards per column, so "+ N more in Leads" can be seen with the sample data.
  const cap = isMockMode() ? 15 : 50;
  const base = `/api/v1/studios/${studioId}`;
  const query = search ? `&search=${encodeURIComponent(search)}` : '';

  const [cold, stats, campaigns, ...lists] = await Promise.all([
    serverFetch<{ leads: ColdLead[] | null }>(`${base}/messaging/leads/cold`),
    serverFetch<LeadStats>(`${base}/leads/stats`),
    // Only feeds Add lead's campaign list: someone with Pipeline but not Campaigns gets a 403 here, like on the Leads page.
    serverFetch<{ campaigns: Campaign[] | null }>(`${base}/campaigns`)
      .then((r) => ({ list: r.campaigns ?? [], forbidden: false }))
      .catch((err: unknown) => {
        if (err instanceof Error && err.message.endsWith(': 403')) return { list: [] as Campaign[], forbidden: true };
        throw err;
      }),
    // `total` is the count for this status and this search, which the column header shows.
    ...STAGES.map((s) => serverFetch<ListResp>(`${base}/leads?status=${s}&limit=${cap}${query}`)),
  ]);

  const per = <T,>(pick: (list: ListResp, s: LeadStatus) => T) => Object.fromEntries(STAGES.map((s, i) => [s, pick(lists[i]!, s)])) as Record<LeadStatus, T>;
  const board: Board = {
    columns: per((l) => l.leads ?? []),
    totals: per((l) => l.total ?? l.leads?.length ?? 0),
    stats: per((_, s) => stats.byStatus[s] ?? 0),
    total: stats.total,
  };

  return (
    <LeadSelectionProvider>
      <PipelineBoard studioId={studioId} server={board} cold={cold.leads ?? []} search={search} campaigns={campaigns.list} campaignsForbidden={campaigns.forbidden} />
    </LeadSelectionProvider>
  );
}
