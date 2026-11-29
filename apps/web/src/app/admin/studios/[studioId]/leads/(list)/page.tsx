import { redirect, unstable_rethrow } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Campaign, Lead, LeadStatus } from '@/lib/types';
import { PAGE_SIZE, filterQuery, lastPage, listQuery, parseBizFilters, parsePage, withPage } from '../data';
import { LeadSelectionProvider } from '../LeadSelectionContext';
import { LeadsView } from '../LeadsView';

interface ListResp { leads?: Lead[]; total?: number }
interface StatsResp { total?: number; byStatus?: Partial<Record<LeadStatus, number>> }

const refused = (e: unknown) => e instanceof Error && /\b403\b/.test(e.message);

/** An optional block: if it fails the page still renders without it (a 401 redirect must not be swallowed). */
async function soft<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try { return await run(); } catch (e) { unstable_rethrow(e); return fallback; }
}

// One business's leads, in one filterable table. Every filter lives in the URL, so a link (the dashboard's stat cards, the
// Pipeline's "+N more", a campaign's status chips) lands on exactly that list. It sits in a route group, (list), so its
// loading skeleton covers only the list and not the lead's own page next to it.
export default async function LeadsPage({ params, searchParams }: { params: Promise<{ studioId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { studioId } = await params;
  const me = await requireSession();
  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const here = `/admin/studios/${studioId}/leads`;
  const page = parsePage(sp.page);
  if (page === null) redirect(`${here}${withPage(sp, 1)}`); // an invalid ?page= goes to page 1
  const f = parseBizFilters(sp);
  // Staff without the Campaigns permission get the page without the campaign filter (the campaigns call would be refused).
  const showCampaigns = !(me.role === 'studio_staff' && me.permissions && !me.permissions.includes('campaigns'));

  const base = `/api/v1/studios/${studioId}`;
  const list = listQuery(f);
  list.set('limit', String(PAGE_SIZE));
  list.set('offset', String((page - 1) * PAGE_SIZE));

  const [data, stats, sources, tags, campaigns] = await Promise.all([
    serverFetch<ListResp>(`${base}/leads?${list}`).catch((e: unknown) => {
      unstable_rethrow(e);                 // a 401 redirect to /login must not be swallowed
      if (refused(e)) throw e;             // staff without the Leads permission: the section's "no access" screen (error.tsx)
      return null;                         // anything else: the page's own "couldn't load" state, never an empty list
    }),
    // The tabs count each status for the same filters, minus the status filters themselves.
    soft<StatsResp | null>(() => serverFetch<StatsResp>(`${base}/leads/stats?${filterQuery(f, false)}`), null),
    soft<string[]>(async () => { const r = await serverFetch<string[]>(`${base}/leads/sources`); return Array.isArray(r) ? r : []; }, []),
    soft<string[]>(async () => { const r = await serverFetch<string[]>(`${base}/leads/tags`); return Array.isArray(r) ? r : []; }, []),
    // Feeds the campaign filter and the Add / Import dialogs. A refusal (no Campaigns permission) means "none"; other errors fail the page.
    !showCampaigns ? Promise.resolve<Campaign[]>([]) : serverFetch<{ campaigns?: Campaign[] }>(`${base}/campaigns`).then((r) => r.campaigns ?? []).catch((e: unknown) => {
      unstable_rethrow(e);
      if (refused(e)) return [] as Campaign[];
      throw e;
    }),
  ]);

  const leads = Array.isArray(data?.leads) ? data!.leads! : [];
  const total = typeof data?.total === 'number' ? data.total : leads.length;
  const loadError = data && Array.isArray(data.leads) ? null : 'Could not load the leads.';

  // A page past the end goes to the last real one (page 1 = no ?page=).
  if (!loadError && page > lastPage(total)) redirect(`${here}${withPage(sp, lastPage(total))}`);

  return (
    <LeadSelectionProvider>
      <LeadsView
        studioId={studioId} leads={leads} total={total} page={page} loadError={loadError}
        counts={stats?.byStatus ? { all: stats.total ?? Object.values(stats.byStatus).reduce((n, v) => n + (v ?? 0), 0), ...stats.byStatus } : null}
        sources={sources} tags={tags} campaigns={campaigns} showCampaigns={showCampaigns}
      />
    </LeadSelectionProvider>
  );
}
