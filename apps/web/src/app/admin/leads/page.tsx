import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect, unstable_rethrow } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import { TZ_COOKIE, inZone } from '@/lib/datetime';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Campaign, Lead, LeadStatus } from '@/lib/types';
import { getStudios } from '../analytics/data';
import { LeadsView } from './LeadsView';
import type { OverviewData } from './LeadsOverview';
import {
  ATTENTION, PAGE_SIZE, attentionBaseQuery, attentionQuery, attentionSupported, globalQuery, lastPage, parseGlobalFilters,
  parsePage, sourceRange, statsMatchList, withPage, type AttentionKey, type SourceCount, type StatusCounts,
} from './data';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Leads · ${PRODUCT.name} admin` };

interface ListResp { leads?: Lead[]; total?: number }
interface StatsResp { total?: number; byStatus?: Partial<Record<LeadStatus, number>> }
interface SummaryResp { byPlatform?: { platform?: string; totalLeads?: number }[] }
/** Business ids go into an API path, so nothing but an id's characters is let through. */
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/** An optional block: if it fails the page still renders without it (a 401 redirect must not be swallowed). */
async function soft<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try { return await run(); } catch (e) { unstable_rethrow(e); return fallback; }
}

// Every lead on the platform: an overview that filters, then one table. All filters live in the URL, so a link (the Analytics cards, the
// dashboard's ?statuses=…&maxAttempts=…) lands on exactly that list; every change reloads this page's data from the API.
export default async function GlobalLeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireSession();
  // Super admin only (the API enforces it too). A business user goes to their own leads.
  if (me.role !== 'super_admin') redirect(me.studioId ? `/admin/studios/${me.studioId}/leads` : '/admin');

  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const page = parsePage(sp.page);
  if (page === null) redirect(`/admin/leads${withPage(sp, 1)}`); // an invalid ?page= goes to page 1
  const f = parseGlobalFilters(sp);
  // Demo only: ?demo=nocounts fails the status counts; ?demo=slow holds the page back so the loading state can be seen.
  const demo = isMockMode() ? sp.demo : undefined;
  if (demo === 'slow') await new Promise((done) => setTimeout(done, 8000));

  const list = globalQuery(f);
  list.set('limit', String(PAGE_SIZE));
  list.set('offset', String((page - 1) * PAGE_SIZE));
  // The river counts each status under the same filters, minus the status filters themselves.
  const statsQuery = globalQuery(f, false);
  if (demo === 'nocounts') statsQuery.set('demo', 'nocounts');

  // "Needs attention": one limit=1 call per row, the way Analytics counts reminders.
  const countWith = async (query: URLSearchParams) => {
    query.set('limit', '1'); query.set('offset', '0');
    const r = await serverFetch<ListResp>(`/api/v1/admin/leads?${query}`);
    return { count: r.total ?? 0, sample: r.leads?.[0] };
  };
  // "Where leads come from": Analytics' own call, which counts per source for a business (or all) and a date range.
  const { from, to } = sourceRange(f, inZone((await cookies()).get(TZ_COOKIE)?.value, new Date()));
  const oneBusiness = SAFE_ID.test(f.studioId);
  const summaryUrl = `${oneBusiness ? `/api/v1/studios/${f.studioId}` : '/api/v1/admin'}/analytics?startDate=${from}&endDate=${to}${oneBusiness && isMockMode() ? '&mockView=platform' : ''}`;

  const [data, stats, sourceNames, campaigns, studios, attentionCalls, baseCount, sources] = await Promise.all([
    soft<ListResp | null>(() => serverFetch<ListResp>(`/api/v1/admin/leads?${list}`), null),
    soft<StatsResp | null>(() => serverFetch<StatsResp>(`/api/v1/admin/leads/stats?${statsQuery}`), null),
    soft<string[]>(async () => { const r = await serverFetch<string[]>('/api/v1/admin/leads/sources'); return Array.isArray(r) ? r : []; }, []),
    soft<Campaign[]>(async () => (await serverFetch<{ campaigns?: Campaign[] }>('/api/v1/admin/campaigns?limit=500&offset=0')).campaigns ?? [], []),
    soft(() => getStudios(), []),
    Promise.all(ATTENTION.map((a) => soft<{ key: AttentionKey; count: number; sample?: Lead } | null>(async () => ({ key: a.key, ...(await countWith(attentionQuery(f, a.param))) }), null))),
    // With an attention filter on, the list's total no longer says how many there are without it.
    f.hot || f.needs || f.due ? soft<number | null>(async () => (await countWith(attentionBaseQuery(f))).count, null) : Promise.resolve(undefined),
    soft<SourceCount[] | null>(async () => {
      const r = await serverFetch<SummaryResp>(summaryUrl);
      return Array.isArray(r.byPlatform) ? r.byPlatform.map((row) => ({ source: row.platform ?? '', count: row.totalLeads ?? 0 })) : null;
    }, null),
  ]);

  const leads = Array.isArray(data?.leads) ? data!.leads! : [];
  const total = typeof data?.total === 'number' ? data.total : leads.length;
  const loadError = data && Array.isArray(data.leads) ? null : 'Could not load the leads.';

  // A page past the end goes to the last real one (page 1 = no ?page=).
  if (!loadError && page > lastPage(total)) redirect(`/admin/leads${withPage(sp, lastPage(total))}`);

  const counts: StatusCounts | null = stats?.byStatus ? { all: stats.total ?? Object.values(stats.byStatus).reduce((n, v) => n + (v ?? 0), 0), ...stats.byStatus } : null;
  const base = baseCount === undefined ? (loadError ? null : total) : baseCount;
  const answered = attentionCalls.filter((r) => r !== null);
  const overview: OverviewData = {
    counts,
    countsMatch: !counts || !!loadError || statsMatchList(counts, f, total),
    attention: answered.length === 0 || base === null ? null : answered.filter((r) => attentionSupported(r.key, r.count, base, r.sample)).map(({ key, count }) => ({ key, count })),
    sources,
    sourceNames,
  };

  const withLeads = studios.filter((s) => (s.leadCount ?? 0) > 0).length;
  return (
    <LeadsView
      leads={leads} total={total} page={page} loadError={loadError}
      overview={overview}
      campaigns={campaigns.map((c) => ({ id: c.id, name: c.name, studioId: c.studioId }))}
      businesses={studios.map((s) => ({ id: s.id, name: s.name, logoUrl: s.logoUrl || undefined }))}
      businessCount={withLeads || studios.length}
    />
  );
}
