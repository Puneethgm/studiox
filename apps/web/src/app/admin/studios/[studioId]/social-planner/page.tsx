import { CalendarClock } from 'lucide-react';
import { redirect, unstable_rethrow } from 'next/navigation';
import { applyFilters, lastPage, parseFilters, parsePage, parsePosts, withPage, type ChannelRow, type Post } from '@/app/admin/social-planner/data';
import { SocialPlannerView } from '@/app/admin/social-planner/SocialPlannerView';
import { zoneOrUndefined } from '@/app/admin/social-planner/zone';
import { SiteIcon } from '@/components/site/SiteIcon';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { requireSession, serverFetch } from '@/lib/auth';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';

// This business's social posts: the platform-wide planner's list and "New post" sheet, scoped to one business (spec 23).
// Staff without the `social-planner` key never get here: the shell shows "no access" (see AppShell's deniedSection).
export default async function StudioSocialPlannerPage({ params, searchParams }: {
  params: Promise<{ studioId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { studioId } = await params;
  const me = await requireSession();
  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));

  // The feature flag. A business user whose business hasn't got it sees why; a super admin still sees the page.
  const isSuper = me.role === 'super_admin';
  if (!isSuper && me.studio?.socialPlannerEnabled !== true) {
    return (
      <Card noPadding>
        <EmptyState
          icon={<SiteIcon icon={CalendarClock} className="h-9 w-9 dark:text-zinc-100" />}
          title="Social planner isn’t turned on for this business."
          description="Ask your platform admin."
        />
      </Card>
    );
  }

  // Super admins read the business from /admin, everyone else from /me. A failure here shows the business error screen.
  // (The API's Studio type has no flag, so a super admin only gets the grey "off" line when the response carries one.)
  const studio = await serverFetch<Studio & { socialPlannerEnabled?: boolean }>(
    isSuper ? `/api/v1/admin/studios/${studioId}` : `/api/v1/me/studios/${studioId}`,
  );

  // Demo only: ?demo=error fails the posts, ?demo=empty has none, ?demo=channels-error fails the accounts lookup.
  const demo = isMockMode() && (sp.demo === 'error' || sp.demo === 'empty') ? sp.demo : '';
  const channelsDemo = isMockMode() && sp.demo === 'channels-error' ? '?demo=channels-error' : '';

  let posts: Post[] = [];
  let loadError: string | null = null;
  let channels: ChannelRow[] | null = null;
  await Promise.all([
    serverFetch<unknown>(`/api/v1/studios/${studioId}/social-posts${demo ? `?demo=${demo}` : ''}`).then(
      (body) => { const parsed = parsePosts(body, studioId); if (parsed) posts = parsed; else loadError = 'Could not load the posts.'; }, // not a list: an error, not "no posts"
      (e) => { unstable_rethrow(e); loadError = 'Could not load the posts.'; },
    ),
    // A failed lookup stays null, so the strip says "Couldn't check accounts" instead of calling everything not connected.
    serverFetch<{ channels?: ChannelRow[] }>(`/api/v1/studios/${studioId}/messaging/channels${channelsDemo}`).then(
      (r) => { if (Array.isArray(r?.channels)) channels = r.channels; },
      (e) => { unstable_rethrow(e); },
    ),
  ]);

  if (!loadError) {
    // Out-of-range or invalid pages go to the nearest real one (page 1 = no ?page=).
    const page = parsePage(sp.page);
    const last = lastPage(applyFilters(posts, { ...parseFilters(sp), business: '' }).length);
    if (page === null || page > last) redirect(`/admin/studios/${studioId}/social-planner${withPage(sp, page === null ? 1 : last)}`);
  }

  return (
    <SocialPlannerView
      initialPosts={posts}
      loadError={loadError}
      demo={demo}
      businesses={[{ id: studioId, name: studio.name }]}
      names={{ [studioId]: studio.name }}
      business={{
        id: studioId, name: studio.name, logoUrl: studio.logoUrl || undefined, tz: zoneOrUndefined(studio.availabilityTimezone),
        hasMetaApp: !!(studio.metaAppId && studio.hasMetaAppSecret), channels,
        off: isSuper && studio.socialPlannerEnabled === false,
      }}
    />
  );
}
