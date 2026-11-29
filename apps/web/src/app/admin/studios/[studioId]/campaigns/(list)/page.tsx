import { Plus } from 'lucide-react';
import Link from 'next/link';
import { redirect, unstable_rethrow } from 'next/navigation';
import { MAX_CLIENT, PAGE_SIZE, applyFilters, lastPage, parseFilters, parsePage, withPage } from '@/app/admin/campaigns/data';
import { HeaderActions } from '@/components/HeaderActions';
import { buttonClass } from '@/components/ui/Button';
import { NoAccess } from '@/components/ui/NoAccess';
import { serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Campaign } from '@/lib/types';
import { BusinessCampaignsView } from './BusinessCampaignsView';
import { socialByCampaign } from './data';

// The browser tab ("Campaigns · {Business}") is set for every business page by ../layout.tsx.

interface ListResp { campaigns?: Campaign[]; total?: number }
const asList = (r: ListResp) => (Array.isArray(r.campaigns) ? r.campaigns : []);

/**
 * All of the business's campaigns (up to `max`), or `mode: 'paged'` with just the first `max` when there are more.
 * ponytail: the campaigns API is only known to take limit/offset (no status, sort or search), so while there are ≤ 500
 * campaigns we fetch them all once and filter, search and sort in the browser. Above 500 we fall back to plain server
 * paging with the filters switched off. Upgrade: pass status/q/sort to the API once it supports them (backend need).
 */
async function loadAll(url: (limit: number, offset: number) => string, max: number) {
  const first = await serverFetch<ListResp>(url(max, 0));
  let campaigns = asList(first);
  const total = typeof first.total === 'number' ? first.total : campaigns.length;
  if (total > max) return { campaigns, total, mode: 'paged' as const };
  // The API may cap `limit`: keep asking until we have them all (or it stops giving us more).
  while (campaigns.length < total) {
    const more = asList(await serverFetch<ListResp>(url(max, campaigns.length)));
    if (more.length === 0) break;
    campaigns = campaigns.concat(more);
  }
  return { campaigns, total, mode: 'all' as const };
}

/** The business's social posts for the Social column. null = couldn't load (shown as a note; the list itself still works). */
async function loadPosts(studioId: string): Promise<unknown[] | null> {
  try {
    const r = await serverFetch<unknown>(`/api/v1/studios/${studioId}/social-posts`);
    return Array.isArray(r) ? r : [];
  } catch (e) {
    unstable_rethrow(e); // a 401 redirect to /login must not be swallowed
    return null;
  }
}

export default async function CampaignsPage({ params, searchParams }: {
  params: Promise<{ studioId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { studioId } = await params;
  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  // Demo only (see lib/mock/businessCampaigns.ts): ?demo=many adds 30 campaigns (two pages); ?demo=paged adds them AND pretends the
  // browser may hold only 5, so the "too many to filter" fallback shows; ?demo=error fails the load.
  const demo = isMockMode() ? sp.demo : undefined;
  const max = demo === 'paged' ? 5 : MAX_CLIENT;
  const flag = demo === 'many' || demo === 'paged' ? '&demo=many' : demo === 'error' ? '&demo=error' : '';
  const url = (limit: number, offset: number) => `/api/v1/studios/${studioId}/campaigns?limit=${limit}&offset=${offset}${flag}`;
  const page = parsePage(sp.page);

  let data: Awaited<ReturnType<typeof loadAll>> = { campaigns: [], total: 0, mode: 'all' };
  let posts: unknown[] | null = [];
  let loadError: string | null = null;
  try {
    [data, posts] = await Promise.all([loadAll(url, max), loadPosts(studioId)]);
  } catch (e) {
    unstable_rethrow(e);
    // A refused call (staff without the Campaigns permission): say so in plain words, not "didn't load".
    if (e instanceof Error && /\b403\b/.test(e.message)) return <NoAccess section="Campaigns" homeHref="/admin" />;
    loadError = 'Could not load the campaigns.';
  }

  if (!loadError) {
    // Out-of-range or invalid pages go to the nearest real one (page 1 = no ?page=).
    const filters = { ...parseFilters(sp), business: '' };
    const last = lastPage(data.mode === 'all' ? applyFilters(data.campaigns, filters).length : data.total);
    if (page === null || page > last) redirect(`/admin/studios/${studioId}/campaigns${withPage(sp, page === null ? 1 : last)}`);
    if (data.mode === 'paged') {
      try {
        data = { ...data, campaigns: asList(await serverFetch<ListResp>(url(PAGE_SIZE, ((page ?? 1) - 1) * PAGE_SIZE))) };
      } catch (e) {
        unstable_rethrow(e);
        loadError = 'Could not load the campaigns.';
      }
    }
  }

  return (
    <>
      <HeaderActions>
        <Link href={`/admin/studios/${studioId}/campaigns/new`} className={buttonClass('primary', 'md')}>
          <Plus className="h-4 w-4" />
          New campaign
        </Link>
      </HeaderActions>
      <BusinessCampaignsView
        studioId={studioId} campaigns={data.campaigns} total={data.total} mode={data.mode} loadError={loadError}
        social={socialByCampaign(data.campaigns, posts ?? [])} postsFailed={posts === null}
      />
    </>
  );
}
