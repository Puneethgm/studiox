import { Suspense } from 'react';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { ChartTips } from '@/app/admin/studios/ChartTips';
import { DateRangePicker } from '@/components/DateRangePicker';
import { HeaderActions } from '@/components/HeaderActions';
import { TimeZoneSync } from '@/components/TimeZoneSync';
import { buttonClass } from '@/components/ui/Button';
import { requireSession, serverFetch } from '@/lib/auth';
import { deniedSection } from '@/lib/businessNav';
import { BACKWARDS_MESSAGE, isBackwards, parseRange, type RangeParams } from '@/lib/dateRange';
import { TZ_COOKIE, inZone, todayYmd } from '@/lib/datetime';
import { isMockMode } from '@/lib/mock/mockFetch';
import type { Studio } from '@/lib/types';
import { Daily, Hero, Journey, LeadSources, Recent, TopCampaigns, type BlockProps } from './blocks';
import { dashboardSources } from './data';
import { personName } from './logic';
import { BOTTOM_ROW, ChartSkeleton, HeroSkeleton, JourneySkeleton, ListSkeleton } from './Skeletons';

// A business's dashboard, "Today at your business": what needs you now, the lead journey, daily leads, recent leads, then
// sources and top campaigns. One date range, in the address (?range=today|7d|30d|90d or ?from=&to=), drives every period
// number. It sits in a route group, (dashboard), so its loading skeleton doesn't flash over the business's other pages.
export default async function BusinessDashboard({ params, searchParams }: {
  params: Promise<{ studioId: string }>;
  searchParams: Promise<RangeParams & { demo?: string }>;
}) {
  const { studioId } = await params;
  const sp = await searchParams;
  const me = await requireSession();
  // The business record is the one thing that may not fail: its error goes to the business error screen (spec 37).
  const studio = await serverFetch<Studio>(me.role === 'super_admin' ? `/api/v1/admin/studios/${studioId}` : `/api/v1/me/studios/${studioId}`);

  const saved = (await cookies()).get(TZ_COOKIE)?.value;
  const zone = saved ? decodeURIComponent(saved) : undefined;
  const now = inZone(zone); // the visitor's wall clock: "today" is theirs, not the server's or UTC's
  const range = parseRange(sp, now);
  const can: BlockProps['can'] = (section) => !deniedSection(me, `/admin/studios/${studioId}/${section}`);
  const data = dashboardSources(studioId, range, now, { leads: can('leads'), inbox: can('inbox') }, isMockMode() && sp.demo === 'error');
  const block: BlockProps = { studioId, range, data, can };
  const k = `${studioId}-${range.from}-${range.to}`; // a new range shows the skeletons again

  return (
    <ChartTips className="space-y-5 pb-2">
      <TimeZoneSync serverDay={todayYmd(now)} />
      <HeaderActions>
        <DateRangePicker range={range} basePath={`/admin/studios/${studioId}`} daySuffix />
        {can('campaigns') && (
          <Link href={`/admin/studios/${studioId}/campaigns/new`} className={buttonClass('primary', 'md', 'px-2.5 sm:px-4')} aria-label="New campaign">
            <Plus className="h-[18px] w-[18px]" /><span className="hidden md:inline">New campaign</span>
          </Link>
        )}
      </HeaderActions>

      {isBackwards(sp) && <p role="alert" className="px-1 text-[14px] text-red-600">{BACKWARDS_MESSAGE}. Showing {range.key === 'today' ? 'today' : `the ${range.label.toLowerCase()}`}.</p>}

      <Suspense key={`hero-${k}`} fallback={<HeroSkeleton />}>
        <Hero {...block} now={now} name={personName(me.username || me.email.split('@')[0] || '')} />
      </Suspense>
      <Suspense key={`journey-${k}`} fallback={<JourneySkeleton />}><Journey {...block} business={studio.name} /></Suspense>
      <div className={BOTTOM_ROW}>
        <Suspense key={`daily-${k}`} fallback={<ChartSkeleton />}><Daily {...block} /></Suspense>
        <Suspense key={`recent-${k}`} fallback={<ListSkeleton />}><Recent {...block} zone={zone} /></Suspense>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Suspense key={`sources-${k}`} fallback={<ListSkeleton rows={4} />}><LeadSources {...block} /></Suspense>
        <Suspense key={`campaigns-${k}`} fallback={<ListSkeleton rows={4} />}><TopCampaigns {...block} /></Suspense>
      </div>
    </ChartTips>
  );
}
