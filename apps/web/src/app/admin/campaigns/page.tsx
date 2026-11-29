import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect, unstable_rethrow } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import { TZ_COOKIE } from '@/lib/datetime';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Campaign } from '@/lib/types';
import { getStudios } from '../analytics/data';
import { CampaignsView } from './CampaignsView';
import { MAX_CLIENT, PAGE_SIZE, applyFilters, lastPage, overviewRows, parseOverviewFilters, parsePage, parseView, withPage, type Clock } from './data';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Campaigns · ${PRODUCT.name} admin` };

interface ListResp { campaigns?: Campaign[]; total?: number }
const asList = (r: ListResp) => (Array.isArray(r.campaigns) ? r.campaigns : []);

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireSession();
  // Super admin only (the API enforces it too). A business user goes to their own campaigns.
  if (me.role !== 'super_admin') redirect(me.studioId ? `/admin/studios/${me.studioId}/campaigns` : '/admin');

  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  // Demo only: ?demo=paged pretends there are more campaigns than the browser may hold (see MAX_CLIENT); ?demo=error fails
  // the load; ?demo=slow holds the page back so the loading state can be seen.
  const max = isMockMode() && sp.demo === 'paged' ? 5 : MAX_CLIENT;
  const failing = isMockMode() && sp.demo === 'error' ? '&demo=error' : '';
  const page = parsePage(sp.page);
  if (isMockMode() && sp.demo === 'slow') await new Promise((done) => setTimeout(done, 8000));
  // "This month" and "a week old" are the viewer's calendar; fixed here so the server and the browser agree.
  const clock: Clock = { now: Date.now(), timeZone: (await cookies()).get(TZ_COOKIE)?.value };

  // ponytail: the campaigns API is only known to take limit/offset, so while there are ≤ 500 campaigns we fetch
  // them all once and filter, search and sort in the browser. Above 500 we fall back to plain server paging with the
  // filters switched off. Upgrade: pass status/business/q/sort to the API once it supports them (backend need).
  let campaigns: Campaign[] = [];
  let total = 0;
  let mode: 'all' | 'paged' = 'all';
  let loadError: string | null = null;
  try {
    const first = await serverFetch<ListResp>(`/api/v1/admin/campaigns?limit=${max}&offset=0${failing}`);
    campaigns = asList(first);
    total = typeof first.total === 'number' ? first.total : campaigns.length;
    if (total <= max) {
      // The API may cap `limit`: keep asking until we have them all (or it stops giving us more).
      while (campaigns.length < total) {
        const more = asList(await serverFetch<ListResp>(`/api/v1/admin/campaigns?limit=${max}&offset=${campaigns.length}`));
        if (more.length === 0) break;
        campaigns = campaigns.concat(more);
      }
    } else {
      mode = 'paged';
    }
  } catch (e) {
    unstable_rethrow(e); // a 401 redirect to /login must not be swallowed
    loadError = 'Could not load the campaigns.';
  }

  if (!loadError) {
    // Out-of-range or invalid pages go to the nearest real one (page 1 = no ?page=).
    const f = parseOverviewFilters(sp);
    const last = lastPage(mode === 'all' ? applyFilters(overviewRows(campaigns, f, clock), f).length : total);
    // The By business view has no pages.
    if (page === null || (page > last && parseView(sp.view) === 'list')) redirect(`/admin/campaigns${withPage(sp, page === null ? 1 : last)}`);
    if (mode === 'paged') {
      campaigns = asList(await serverFetch<ListResp>(`/api/v1/admin/campaigns?limit=${PAGE_SIZE}&offset=${((page ?? 1) - 1) * PAGE_SIZE}`));
    }
  }

  // Only the businesses' logos: the page works without them (initials stand in).
  let logos: Record<string, string> = {};
  try { logos = Object.fromEntries((await getStudios()).filter((s) => s.logoUrl).map((s) => [s.id, s.logoUrl])); } catch (e) { unstable_rethrow(e); }

  return <CampaignsView campaigns={campaigns} total={total} mode={mode} loadError={loadError} clock={clock} logos={logos} />;
}
