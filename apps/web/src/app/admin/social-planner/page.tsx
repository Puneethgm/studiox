import type { Metadata } from 'next';
import { redirect, unstable_rethrow } from 'next/navigation';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';
import { applyFilters, lastPage, parseFilters, parsePage, parsePosts, withPage, type Post } from './data';
import { SocialPlannerView } from './SocialPlannerView';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Social planner · ${PRODUCT.name} admin` };

export default async function SocialPlannerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireSession();
  // Super admin only (the API enforces it too). A business user goes to their own social planner.
  if (me.role !== 'super_admin') redirect(me.studioId ? `/admin/studios/${me.studioId}/social-planner` : '/admin');

  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  // Demo only: ?demo=error fails the list, ?demo=empty has no posts.
  const demo = isMockMode() && (sp.demo === 'error' || sp.demo === 'empty') ? sp.demo : '';

  // ponytail: the global posts endpoint is only known to return every post (no status/business/platform/q/limit/offset), so
  // we filter, search and page in the browser: fine up to ~500 posts. Upgrade: pass the filters + limit/offset to the API.
  let posts: Post[] = [];
  let loadError: string | null = null;
  try {
    const body = await serverFetch<unknown>(`/api/v1/studios/global/social-posts${demo ? `?demo=${demo}` : ''}`);
    const parsed = parsePosts(body);
    if (parsed) posts = parsed; else loadError = 'Could not load the posts.'; // a non-list body is an error, not "no posts"
  } catch (e) {
    unstable_rethrow(e); // a 401 redirect to /login must not be swallowed
    loadError = 'Could not load the posts.';
  }

  // Business names and the list for the sheet's picker. If this fails the page still works: names read "Unknown business".
  let studios: Studio[] = [];
  try {
    const r = await serverFetch<{ studios?: Studio[] }>('/api/v1/admin/studios');
    studios = Array.isArray(r.studios) ? r.studios : [];
  } catch (e) {
    unstable_rethrow(e);
  }

  if (!loadError) {
    // Out-of-range or invalid pages go to the nearest real one (page 1 = no ?page=).
    const page = parsePage(sp.page);
    const last = lastPage(applyFilters(posts, parseFilters(sp)).length);
    if (page === null || page > last) redirect(`/admin/social-planner${withPage(sp, page === null ? 1 : last)}`);
  }

  return (
    <SocialPlannerView
      initialPosts={posts}
      loadError={loadError}
      demo={demo}
      businesses={studios.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }))}
      names={Object.fromEntries(studios.map((s) => [s.id, s.name]))}
    />
  );
}
