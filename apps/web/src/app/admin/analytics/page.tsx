import { requireSession, serverFetch } from '@/lib/auth';
import type { Campaign, Lead, Studio, LeadStatus } from '@/lib/types';
import DashboardClient from '../studios/[studioId]/DashboardClient';
import { StudioSelector } from './StudioSelector';
import { HeaderActions } from '@/components/HeaderActions';

interface TrendPoint {
  current: number;
  previous: number;
  pctChange: number;
}

interface LeadStats {
  total: number;
  byStatus: Record<LeadStatus, number>;
  trend?: {
    totalLeads: TrendPoint;
    newLeads: TrendPoint;
    trialBookings: TrendPoint;
    activeMembers: TrendPoint;
  };
}

export default async function GlobalAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ studioId?: string }>;
}) {
  const { studioId } = await searchParams;
  const me = await requireSession();

  const [{ studios }, campResp, leadsResp, stats, studio, remindersResp] = await Promise.all([
    serverFetch<{ studios: Studio[] }>(`/api/v1/admin/studios`),
    studioId
      ? serverFetch<{ campaigns: Campaign[] }>(`/api/v1/studios/${studioId}/campaigns`)
      : serverFetch<{ campaigns: Campaign[] }>(`/api/v1/admin/campaigns`),
    studioId
      ? serverFetch<{ leads: Lead[]; total: number }>(`/api/v1/studios/${studioId}/leads?limit=5`)
      : serverFetch<{ leads: Lead[]; total: number }>(`/api/v1/admin/leads?limit=5`),
    studioId
      ? serverFetch<LeadStats>(`/api/v1/studios/${studioId}/leads/stats`)
      : serverFetch<LeadStats>(`/api/v1/admin/leads/stats`),
    studioId ? serverFetch<Studio>(`/api/v1/admin/studios/${studioId}`) : Promise.resolve(null),
    studioId
      ? serverFetch<{ total: number }>(`/api/v1/studios/${studioId}/leads?reminderDue=true&limit=1`).catch(() => ({ total: 0 }))
      : serverFetch<{ total: number }>(`/api/v1/admin/leads?reminderDue=true&limit=1`).catch(() => ({ total: 0 })),
  ]);

  const mockGlobalStudio: Studio = {
    id: 'global',
    name: 'All Locations (Global)',
    slug: 'global',
    brandColor: '#6366f1', // sleek Indigo primary
    contactEmail: 'admin@studiox.com',
    active: true,
    logoUrl: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const mappedStats = {
    total: stats.total,
    byStatus: {
      new: stats.byStatus?.new ?? 0,
      contacted: stats.byStatus?.contacted ?? 0,
      trial_booked: stats.byStatus?.trial_booked ?? 0,
      member: stats.byStatus?.member ?? 0,
      dropped: stats.byStatus?.dropped ?? 0,
      paused: stats.byStatus?.paused ?? 0,
    },
    trend: stats.trend,
  };

  return (
    <div className="space-y-6">
      {/* The title already shows in the top bar's own row — see Topbar in
          AppShell.tsx, which now maps /admin/analytics to the TrendingUp
          icon + "Analytics" label. This selector portals into that row's
          actions slot instead of a second, duplicate header block here. */}
      <HeaderActions>
        <StudioSelector studios={studios} selectedId={studioId ?? ''} />
      </HeaderActions>
      <DashboardClient
        studio={studio ?? mockGlobalStudio}
        campaigns={campResp.campaigns}
        initialLeads={leadsResp.leads}
        initialLeadsTotal={leadsResp.total}
        initialStats={mappedStats}
        remindersDueCount={remindersResp.total}
        adminName={me.username || me.email.split('@')[0] || ''}
      />
    </div>
  );
}
