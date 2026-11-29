import type { Metadata } from 'next';
import { notFound, unstable_rethrow } from 'next/navigation';
import { cache } from 'react';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Campaign, Lead, Studio } from '@/lib/types';
import { CampaignDetail } from './CampaignDetail';
import { STAGES, type CampaignLeads, type StageCounts } from './data';

// Whether PATCH …/campaigns/{id} takes name, slug and description. The real Go handler
// (apps/api/internal/leads/http.go patchCampaign) only reads `fitnessPlans` and `active` from the
// request body — name/slug/description have no effect yet — so "Edit details" stays hidden. Turn
// this on once the backend adds support (see web-developer-handoff/BACKEND-NEEDS.md, 2.3).
const PATCH_EDITS_DETAILS = false;

/** null: no such campaign. */
const getCampaign = cache(async (studioId: string, id: string): Promise<Campaign | null> => {
  try {
    return await serverFetch<Campaign>(`/api/v1/studios/${studioId}/campaigns/${id}`);
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof Error && /: 404$/.test(e.message)) return null;
    throw e;
  }
});

/** The business's name and slug: from the person's own session, else read. */
const getBusiness = cache(async (studioId: string): Promise<{ name: string; slug: string }> => {
  const me = await requireSession();
  if (me.studioId === studioId && me.studio) return { name: me.studio.name, slug: me.studio.slug };
  try {
    const s = await serverFetch<Studio>(`/api/v1/me/studios/${studioId}`);
    return { name: s.name ?? '', slug: s.slug ?? '' };
  } catch (e) {
    unstable_rethrow(e);
    return { name: '', slug: '' };
  }
});

/** Stage counts over all the campaign's leads, and the ten newest. */
async function loadLeads(studioId: string, campaignId: string): Promise<CampaignLeads> {
  const url = `/api/v1/studios/${studioId}/leads?campaignId=${encodeURIComponent(campaignId)}`;
  // Six one-row reads for the stage counts: GET /leads/stats doesn't take campaignId, so counting from
  // it would silently include the whole studio's leads instead of just this campaign's.
  const [newest, byStage] = await Promise.all([
    serverFetch<{ leads?: Lead[]; total?: number }>(`${url}&limit=10`),
    Promise.all(STAGES.map((s) => serverFetch<{ total?: number }>(`${url}&status=${s}&limit=1`))),
  ]);
  const recent = Array.isArray(newest.leads) ? newest.leads : [];
  const counts = Object.fromEntries(STAGES.map((s, i) => [s, byStage[i]?.total ?? 0])) as StageCounts;
  return { total: newest.total ?? recent.length, counts, recent };
}

type Params = { params: Promise<{ studioId: string; id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { studioId, id } = await params;
  const [campaign, business] = await Promise.all([getCampaign(studioId, id), getBusiness(studioId)]);
  return { title: [campaign?.name ?? 'Campaign not found', business.name].filter(Boolean).join(' · ') };
}

export default async function CampaignDetailPage({ params }: Params) {
  const { studioId, id } = await params;
  const [campaign, business, leads] = await Promise.all([
    getCampaign(studioId, id),
    getBusiness(studioId),
    loadLeads(studioId, id),
  ]);
  if (!campaign) notFound();
  return (
    <CampaignDetail
      key={campaign.id}
      studioId={studioId} studioSlug={campaign.studioSlug || business.slug} campaign={campaign} leads={leads}
      canEditDetails={PATCH_EDITS_DETAILS}
    />
  );
}
